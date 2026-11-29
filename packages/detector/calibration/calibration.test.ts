import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILTIN_RULES } from '../src/rules/builtin.js';
import { CORPUS_DIR, HOLDOUT_DIR, loadCorpus, materialize } from './corpus.js';
import {
  collectCandidates,
  computeMetrics,
  evaluateDetector,
  evaluateLines,
  severityAgreement,
} from './evaluate.js';
import { EXPERT_PRIOR } from './prior.js';
import { calibrate, range, searchThresholds, type SearchSpace } from './search.js';

const corpus = loadCorpus();
const holdout = loadCorpus(HOLDOUT_DIR);
const prior = EXPERT_PRIOR;
const around = (x: number, step: number): number[] => [x - step, x, x + step];

describe('materialize', () => {
  it('replaces placeholders and records labeled spans', () => {
    const { content, positives } = materialize(
      'id=<<value:uuid>>\nTOKEN=<<secret:github-pat:critical>>\n',
      1,
    );
    expect(content).not.toContain('<<');
    expect(positives).toHaveLength(1);
    const [positive] = positives;
    expect(positive).toMatchObject({ kind: 'github-pat', severity: 'critical', startLine: 2 });
    expect(content.slice(positive?.start, positive?.end)).toMatch(/^ghp_FAKE[A-Za-z0-9]{32}$/);
  });

  it('tracks lines of multi-line secrets', () => {
    const { positives } = materialize('a\n<<secret:rsa-private-key:high>>\nb', 7);
    expect(positives[0]).toMatchObject({ startLine: 2, endLine: 9 });
  });

  it('is deterministic for a seed', () => {
    const template = '<<secret:password:high>> <<value:sha1>>';
    expect(materialize(template, 3)).toEqual(materialize(template, 3));
    expect(materialize(template, 3).content).not.toBe(materialize(template, 4).content);
  });

  it('rejects unknown generators and missing or misplaced severities', () => {
    expect(() => materialize('<<secret:nope:high>>', 1)).toThrow(/Unknown generator/);
    expect(() => materialize('<<secret:password>>', 1)).toThrow(/needs a severity/);
    expect(() => materialize('<<value:uuid:high>>', 1)).toThrow(/must not have a severity/);
  });
});

describe('corpus', () => {
  it.each([
    ['development', CORPUS_DIR, corpus],
    ['holdout', HOLDOUT_DIR, holdout],
  ] as const)('%s: lists every template in the manifest exactly once', (_, dir, loaded) => {
    const files = readdirSync(join(dir, 'files')).toSorted();
    expect(loaded.map((file) => file.template).toSorted()).toEqual(files);
  });

  it('shares no file content between the holdout and the development corpus', () => {
    const contents = new Set(corpus.map((file) => file.content));
    expect(holdout.filter((file) => contents.has(file.content))).toEqual([]);
  });

  it('has a meaningful size and both classes', () => {
    const positives = corpus.reduce((n, file) => n + file.positives.length, 0);
    expect(corpus.length).toBeGreaterThanOrEqual(80);
    expect(positives).toBeGreaterThanOrEqual(80);
    expect(corpus.filter((file) => file.positives.length === 0).length).toBeGreaterThanOrEqual(20);
  });

  it.each([CORPUS_DIR, HOLDOUT_DIR])('contains no literal token in the templates', (dir) => {
    // Token-shaped values, even all-x placeholders, must be generated (see GENERATORS):
    // a literal one is blocked by GitHub push protection.
    // Connection strings with placeholder passwords (`user:password@`) are fine.
    const tokenRules = BUILTIN_RULES.filter(
      (rule) => rule.category !== 'generic' && rule.category !== 'connection-string',
    );
    for (const name of readdirSync(join(dir, 'files'))) {
      const text = readFileSync(join(dir, 'files', name), 'utf8');
      for (const rule of tokenRules) {
        expect(rule.pattern.test(text), `${name}: literal match of ${rule.id}`).toBe(false);
      }
    }
  });
});

describe('metrics', () => {
  it('computes F2 from the confusion counts', () => {
    const m = computeMetrics(8, 2, 2);
    expect(m.precision).toBeCloseTo(0.8);
    expect(m.recall).toBeCloseTo(0.8);
    // (1 + 4)·8 / (5·8 + 4·2 + 2) = 40 / 50
    expect(m.f2).toBeCloseTo(0.8);
    expect(computeMetrics(5, 0, 5).f2).toBeCloseTo(25 / 45);
    expect(computeMetrics(0, 0, 0)).toMatchObject({ precision: 1, recall: 1, f2: 1 });
  });

  it('matches line findings by intersecting line ranges', () => {
    const file = corpus.find((f) => f.path === '.env');
    const positive = file?.positives[0];
    if (!file || !positive) {
      throw new Error('.env must be in the corpus and contain secrets');
    }
    const m = evaluateLines(
      [file],
      [
        { path: '.env', startLine: positive.startLine, endLine: positive.startLine },
        { path: '.env', startLine: 1, endLine: 1 },
      ],
    );
    expect(m).toMatchObject({ tp: 1, fp: 1, fn: file.positives.length - 1 });
  });

  it('measures severity agreement', () => {
    const result = severityAgreement([
      { expected: 'critical', actual: 'critical' },
      { expected: 'critical', actual: 'medium' },
    ]);
    expect(result.accuracy).toBe(0.5);
    expect(result.mae).toBe(1);
    expect(result.matrix[3]).toEqual([0, 1, 0, 1]);
  });
});

describe('search', () => {
  it('builds inclusive ranges without float drift', () => {
    expect(range(0, 0.3, 0.1)).toEqual([0, 0.1, 0.2, 0.3]);
  });

  it('chooses thresholds that separate the expected classes', () => {
    const samples = [
      { score: 0.35, expected: 0 },
      { score: 0.55, expected: 1 },
      { score: 0.75, expected: 2 },
      { score: 0.95, expected: 3 },
    ];
    const result = searchThresholds(samples, prior.thresholds);
    expect(result.mae).toBe(0);
    expect(result.accuracy).toBe(1);
  });

  it('predicts exactly what the real detector reports', () => {
    // A small grid around the prior keeps the test fast.
    const space: SearchSpace = {
      weights: {
        ruleConfidence: around(prior.weights.ruleConfidence, 0.1),
        entropy: around(prior.weights.entropy, 0.1),
        sensitivePath: [prior.weights.sensitivePath],
        keyword: [prior.weights.keyword],
        testPath: around(prior.weights.testPath, 0.1),
        placeholder: [prior.weights.placeholder],
      },
      minScore: around(prior.minScore, 0.05),
      thresholds: range(0.3, 1, 0.1),
    };
    const result = calibrate(collectCandidates(corpus), prior, space);
    const real = evaluateDetector(corpus, {
      weights: result.weights,
      minScore: result.minScore,
      thresholds: result.thresholds,
    });
    expect(real.metrics).toEqual(result.metrics);
    expect(severityAgreement(real.severities).mae).toBeCloseTo(result.severityMae, 10);
  });
});

describe('regression on the corpus', () => {
  // Floors sit just below the calibrated values (docs/detector-calibration.md):
  // a change that makes detection worse on the corpus fails here.
  it('keeps F2 and recall of the default configuration', () => {
    const { metrics, falseNegatives } = evaluateDetector(corpus);
    expect(metrics.f2).toBeGreaterThanOrEqual(0.85);
    expect(metrics.recall).toBeGreaterThanOrEqual(0.85);
    // Every miss must be a known gap (no rule matches it), not a scoring regression.
    const unreachable = collectCandidates(corpus).unreachable.length;
    expect(falseNegatives).toHaveLength(unreachable);
  });

  it('keeps severity agreement of the default configuration', () => {
    const { severities } = evaluateDetector(corpus);
    expect(severityAgreement(severities).mae).toBeLessThanOrEqual(0.7);
  });
});
