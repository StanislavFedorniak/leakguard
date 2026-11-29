/**
 * Calibration CLI.
 *
 *   npm run calibrate -w @leakguard/detector                       grid search + report
 *   npm run calibrate -w @leakguard/detector -- --gitleaks r.json  ... + gitleaks comparison
 *   npm run calibrate -w @leakguard/detector -- --materialize DIR  write the corpus to DIR
 *   npm run calibrate -w @leakguard/detector -- --materialize-holdout DIR
 *
 * The report goes to docs/detector-calibration.md. The chosen values are then
 * copied into src/scoring.ts by hand, so every change of the defaults is reviewed.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { format, resolveConfig } from 'prettier';
import {
  DEFAULT_MIN_SCORE,
  DEFAULT_THRESHOLDS,
  DEFAULT_WEIGHTS,
  SIGNAL_NAMES,
} from '../src/scoring.js';
import type { DetectorOptions } from '../src/types.js';
import { type CorpusFile, HOLDOUT_DIR, loadCorpus, PACKAGE_ROOT, SEVERITIES } from './corpus.js';
import {
  collectCandidates,
  detectorLineFindings,
  evaluateDetector,
  evaluateLines,
  type LineFinding,
  type Metrics,
  severityAgreement,
} from './evaluate.js';
import { EXPERT_PRIOR } from './prior.js';
import { calibrate, crossValidate, DEFAULT_SEARCH_SPACE, spaceSize } from './search.js';

const REPORT_PATH = join(PACKAGE_ROOT, '..', '..', 'docs', 'detector-calibration.md');

const pct = (x: number): string => `${(x * 100).toFixed(1)} %`;
const num = (x: number): string => x.toFixed(2);

function materializeTo(corpus: readonly CorpusFile[], dir: string): void {
  for (const file of corpus) {
    const target = join(dir, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
  console.log(`Materialized ${corpus.length} files into ${dir}`);
}

interface GitleaksFinding {
  readonly File: string;
  readonly StartLine: number;
  readonly EndLine: number;
}

function isGitleaksFinding(item: unknown): item is GitleaksFinding {
  return (
    typeof item === 'object' &&
    item !== null &&
    'File' in item &&
    typeof item.File === 'string' &&
    'StartLine' in item &&
    typeof item.StartLine === 'number' &&
    'EndLine' in item &&
    typeof item.EndLine === 'number'
  );
}

/** Reads a gitleaks JSON report (`--report-format json`); paths are made relative to `root`. */
function readGitleaks(reportPath: string, root: string): LineFinding[] {
  const raw: unknown = JSON.parse(readFileSync(reportPath, 'utf8'));
  if (!Array.isArray(raw) || !raw.every(isGitleaksFinding)) {
    throw new Error(`${reportPath} is not a gitleaks JSON report`);
  }
  const prefix = root.replaceAll('\\', '/').replace(/\/?$/, '/');
  return raw.map((finding) => {
    const file = finding.File.replaceAll('\\', '/');
    return {
      path: file.startsWith(prefix) ? file.slice(prefix.length) : file,
      startLine: finding.StartLine,
      endLine: finding.EndLine,
    };
  });
}

const metricsRow = (name: string, m: Metrics): string =>
  `| ${name} | ${m.tp} | ${m.fp} | ${m.fn} | ${pct(m.precision)} | ${pct(m.recall)} | **${num(m.f2)}** |`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      materialize: { type: 'string' },
      'materialize-holdout': { type: 'string' },
      gitleaks: { type: 'string' },
      'gitleaks-root': { type: 'string', default: '/scan' },
      'gitleaks-version': { type: 'string', default: 'unknown version' },
      'no-write': { type: 'boolean', default: false },
      folds: { type: 'string', default: '5' },
    },
  });

  const corpus = loadCorpus();
  if (values.materialize) {
    materializeTo(corpus, values.materialize);
    return;
  }
  if (values['materialize-holdout']) {
    materializeTo(loadCorpus(HOLDOUT_DIR), values['materialize-holdout']);
    return;
  }

  const prior = EXPERT_PRIOR;
  const priorOptions: DetectorOptions = {
    weights: prior.weights,
    minScore: prior.minScore,
    thresholds: prior.thresholds,
  };
  const set = collectCandidates(corpus);

  const started = performance.now();
  const result = calibrate(set, prior);
  const folds = Number(values.folds);
  const cv = folds >= 2 ? crossValidate(corpus, prior, folds) : null;
  const elapsed = (performance.now() - started) / 1000;

  const tunedOptions: DetectorOptions = {
    weights: result.weights,
    minScore: result.minScore,
    thresholds: result.thresholds,
  };
  const before = evaluateDetector(corpus, priorOptions);
  const after = evaluateDetector(corpus, tunedOptions);
  const severityBefore = severityAgreement(before.severities);
  const severityAfter = severityAgreement(after.severities);

  const positives = corpus.reduce((n, f) => n + f.positives.length, 0);
  const negatives = set.locations.filter((l) => l.positiveIds.length === 0).length;
  const kinds = new Map<string, number>();
  for (const file of corpus) {
    for (const p of file.positives) {
      kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1);
    }
  }

  const lines: string[] = [
    '# Detector calibration',
    '',
    '> Generated by `npm run calibrate -w @leakguard/detector`. Do not edit by hand.',
    '',
    '## Corpus',
    '',
    `- Files: **${corpus.length}** (templates in \`packages/detector/test/corpus/\`)`,
    `- Labeled secrets (positives): **${positives}**; candidate locations without a secret (hard negatives): **${negatives}**`,
    `- Positives no rule can match (false negatives for any weights): **${set.unreachable.length}**`,
    '',
    '| Kind | Count |',
    '|---|---:|',
    ...[...kinds.entries()]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([k, n]) => `| ${k} | ${n} |`),
    '',
    '## Search',
    '',
    `Exhaustive grid search over **${spaceSize(DEFAULT_SEARCH_SPACE).toLocaleString('en-US')}** points (w, θ). ` +
      'Objectives in order: max F₂ → min FP → min severity MAE → max severity accuracy → ' +
      'min distance to the prior.',
    `**${result.plateau.toLocaleString('en-US')}** points share the best (F₂, FP); for each of them ` +
      `${result.thresholdTriples} ordered threshold triples (grid ${DEFAULT_SEARCH_SPACE.thresholds[0]} … ` +
      `${DEFAULT_SEARCH_SPACE.thresholds.at(-1)}) were tried.`,
    '',
    '| Parameter | Grid | Expert prior | Calibrated |',
    '|---|---|---:|---:|',
    ...SIGNAL_NAMES.map((name) => {
      const axis = DEFAULT_SEARCH_SPACE.weights[name];
      return `| w(${name}) | ${axis[0]} … ${axis.at(-1)} | ${prior.weights[name]} | **${result.weights[name]}** |`;
    }),
    `| minScore | ${DEFAULT_SEARCH_SPACE.minScore[0]} … ${DEFAULT_SEARCH_SPACE.minScore.at(-1)} | ${prior.minScore} | **${result.minScore}** |`,
    ...(['medium', 'high', 'critical'] as const).map(
      (s) =>
        `| t(${s}) | ${DEFAULT_SEARCH_SPACE.thresholds[0]} … ${DEFAULT_SEARCH_SPACE.thresholds.at(-1)} | ${prior.thresholds[s]} | **${result.thresholds[s]}** |`,
    ),
    '',
    '## Results on the corpus (real detector)',
    '',
    '| Configuration | TP | FP | FN | Precision | Recall | F₂ |',
    '|---|---:|---:|---:|---:|---:|---:|',
    metricsRow('Expert prior', before.metrics),
    metricsRow('Calibrated', after.metrics),
    '',
    ...(cv
      ? [
          '',
          `${cv.folds}-fold cross-validation by files (calibrated on ${cv.folds - 1} folds, ` +
            'evaluated on the held-out one, TP/FP/FN summed over folds):',
          '',
          '| Configuration | TP | FP | FN | Precision | Recall | F₂ |',
          '|---|---:|---:|---:|---:|---:|---:|',
          metricsRow('Expert prior', cv.prior),
          metricsRow('Calibrated (held-out)', cv.calibrated),
          '',
          `Held-out severity MAE: expert prior ${num(cv.priorMae)}, calibrated ${num(cv.calibratedMae)}.`,
        ]
      : []),
    '',
    '| Configuration | Severity accuracy | Severity MAE (classes) |',
    '|---|---:|---:|',
    `| Expert prior | ${pct(severityBefore.accuracy)} | ${num(severityBefore.mae)} |`,
    `| Calibrated | ${pct(severityAfter.accuracy)} | ${num(severityAfter.mae)} |`,
    '',
    'Severity confusion matrix, calibrated (rows: expected, columns: reported):',
    '',
    `| | ${SEVERITIES.join(' | ')} |`,
    `|---|${SEVERITIES.map(() => '---:').join('|')}|`,
    ...SEVERITIES.map((s, i) => `| **${s}** | ${(severityAfter.matrix[i] ?? []).join(' | ')} |`),
    '',
    '### Remaining errors (calibrated)',
    '',
    ...(after.falsePositives.length + after.falseNegatives.length === 0
      ? ['None.']
      : [
          '| Type | File | Line | Rule / kind | Preview | Score |',
          '|---|---|---:|---|---|---:|',
          ...after.falsePositives.map(
            (e) =>
              `| FP | \`${e.path}\` | ${e.line} | ${e.ruleId} | \`${e.preview}\` | ${e.score ?? ''} |`,
          ),
          ...after.falseNegatives.map(
            (e) => `| FN | \`${e.path}\` | ${e.line} | ${e.ruleId} | ${e.preview} | |`,
          ),
        ]),
    '',
  ];

  if (values.gitleaks) {
    const gitleaks = evaluateLines(corpus, readGitleaks(values.gitleaks, values['gitleaks-root']));
    const ours = evaluateLines(corpus, detectorLineFindings(corpus, tunedOptions));
    lines.push(
      '## Comparison with gitleaks',
      '',
      'Line-level matching (a finding matches a secret when their line ranges intersect), ' +
        `gitleaks ${values['gitleaks-version']} (\`gitleaks dir\`, default configuration) on the materialized corpus.`,
      '',
      '| Tool | TP | FP | FN | Precision | Recall | F₂ |',
      '|---|---:|---:|---:|---:|---:|---:|',
      metricsRow('LeakGuard (calibrated)', ours),
      metricsRow('gitleaks', gitleaks),
      '',
    );
  }

  lines.push(
    '## Threats to validity',
    '',
    '- The corpus is synthetic and was written by the authors of the detector, who know its rules; ' +
      'the comparison with gitleaks is therefore biased in favour of LeakGuard.',
    '- Labels follow a fixed rubric (`test/corpus/README.md`) but come from a single annotator.',
    '- Generated tokens start with `FAKE`, which slightly lowers their entropy compared with real keys.',
    '- The corpus is small; the cross-validation above, not the in-sample result, estimates ' +
      'how the calibrated values generalize.',
    '- A linear score both gates detection and ranks severity; the rubric (credential class × ' +
      'location) is only partly expressible with the current signals, which limits severity accuracy.',
    '',
  );

  const inSync =
    SIGNAL_NAMES.every((name) => DEFAULT_WEIGHTS[name] === result.weights[name]) &&
    DEFAULT_MIN_SCORE === result.minScore &&
    (['medium', 'high', 'critical'] as const).every(
      (t) => DEFAULT_THRESHOLDS[t] === result.thresholds[t],
    );
  const report = lines.join('\n');
  console.log(report);
  console.log(
    `\nSearch time: ${elapsed.toFixed(1)} s, ${result.evaluated.toLocaleString('en-US')} points`,
  );
  if (!inSync) {
    console.warn('\nWARNING: src/scoring.ts defaults differ from the calibrated values above.');
    process.exitCode = 1;
  }
  if (!values['no-write']) {
    mkdirSync(dirname(REPORT_PATH), { recursive: true });
    // Same formatting as `npm run format`, so the generated file passes format:check.
    const options = (await resolveConfig(REPORT_PATH)) ?? {};
    writeFileSync(REPORT_PATH, await format(report, { ...options, filepath: REPORT_PATH }));
    console.log(`Report written to ${REPORT_PATH}`);
  }
}

await main();
