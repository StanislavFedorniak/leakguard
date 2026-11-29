/**
 * Evaluation of the detector against the labeled corpus.
 *
 * Unit of evaluation: a labeled secret (positive) or a reported location.
 *   TP — a positive overlapped by at least one detection;
 *   FN — a positive overlapped by none;
 *   FP — a detection that overlaps no positive.
 * Several detections on the same positive count once (one finding for the user).
 *
 *   P = TP / (TP + FP),  R = TP / (TP + FN),
 *   F_β = (1 + β²)·P·R / (β²·P + R) = (1 + β²)·TP / ((1 + β²)·TP + β²·FN + FP).
 * β = 2 weighs recall four times as much as precision: a missed secret costs
 * more than a false alarm the user can dismiss.
 */
import type { Severity } from '@leakguard/shared';
import { BUILTIN_RULES } from '../src/rules/builtin.js';
import { createDetector } from '../src/scanner.js';
import type { Detection, DetectorOptions, SignalVector } from '../src/types.js';
import { type CorpusFile, type LabeledSecret, SEVERITIES } from './corpus.js';

export interface Metrics {
  readonly tp: number;
  readonly fp: number;
  readonly fn: number;
  readonly precision: number;
  readonly recall: number;
  readonly f2: number;
}

export function computeMetrics(tp: number, fp: number, fn: number, beta = 2): Metrics {
  const b2 = beta * beta;
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const denominator = (1 + b2) * tp + b2 * fn + fp;
  return {
    tp,
    fp,
    fn,
    precision,
    recall,
    f2: denominator === 0 ? 1 : ((1 + b2) * tp) / denominator,
  };
}

export const severityRank = (severity: Severity): number => SEVERITIES.indexOf(severity);

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number): boolean =>
  aStart < bEnd && bStart < aEnd;

// ---------------------------------------------------------------------------
// Candidate locations for the grid search
// ---------------------------------------------------------------------------

/**
 * A place where at least one rule matched, with the signals of every matching rule.
 * The detector reports the location iff max(score of its candidates) ≥ minScore,
 * and the reported severity comes from that maximum (greedy overlap resolution).
 */
export interface Location {
  readonly path: string;
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly ruleIds: string[];
  readonly signals: SignalVector[];
  /** Indices into `CandidateSet.positives`. Empty for a negative location. */
  readonly positiveIds: number[];
}

export interface PositiveRef extends LabeledSecret {
  readonly path: string;
}

export interface CandidateSet {
  readonly locations: Location[];
  readonly positives: PositiveRef[];
  /** Positives no rule matches at all: false negatives for any weights. */
  readonly unreachable: PositiveRef[];
}

/**
 * Collects candidates rule by rule (all other rules disabled, minScore 0), so no
 * candidate is lost to overlap resolution under the current weights, then merges
 * overlapping candidates into locations. Signals do not depend on the weights,
 * so the grid search only has to recompute Σ wᵢ·sᵢ.
 */
export function collectCandidates(corpus: readonly CorpusFile[]): CandidateSet {
  const ruleIds = BUILTIN_RULES.map((rule) => rule.id);
  const detectors = ruleIds.map((id) =>
    createDetector({ disabledRuleIds: ruleIds.filter((other) => other !== id), minScore: 0 }),
  );
  const locations: Location[] = [];
  const positives: PositiveRef[] = [];
  const reached = new Set<number>();

  for (const file of corpus) {
    const firstPositive = positives.length;
    for (const positive of file.positives) {
      positives.push({ ...positive, path: file.path });
    }
    const detections = detectors
      .flatMap((detector) => detector.scan({ path: file.path, content: file.content }).detections)
      .toSorted((a, b) => a.startOffset - b.startOffset);

    let current: { start: number; end: number; line: number; members: Detection[] } | null = null;
    const flush = (): void => {
      if (!current) {
        return;
      }
      const { start, end } = current;
      const positiveIds: number[] = [];
      for (let i = firstPositive; i < positives.length; i++) {
        const positive = positives[i];
        if (positive && overlaps(start, end, positive.start, positive.end)) {
          positiveIds.push(i);
          reached.add(i);
        }
      }
      locations.push({
        path: file.path,
        start,
        end,
        line: current.line,
        ruleIds: current.members.map((d) => d.ruleId),
        signals: current.members.map((d) => d.signals),
        positiveIds,
      });
    };
    for (const detection of detections) {
      if (current && detection.startOffset < current.end) {
        current.end = Math.max(current.end, detection.endOffset);
        current.members.push(detection);
      } else {
        flush();
        current = {
          start: detection.startOffset,
          end: detection.endOffset,
          line: detection.line,
          members: [detection],
        };
      }
    }
    flush();
  }
  const unreachable = positives.filter((_, i) => !reached.has(i));
  return { locations, positives, unreachable };
}

// ---------------------------------------------------------------------------
// Evaluation of a concrete detector configuration
// ---------------------------------------------------------------------------

export interface ReportedError {
  readonly path: string;
  readonly line: number;
  readonly ruleId: string;
  readonly preview: string;
  readonly score?: number;
}

export interface SeverityPair {
  readonly expected: Severity;
  readonly actual: Severity;
}

export interface DetectorEvaluation {
  readonly metrics: Metrics;
  readonly falsePositives: ReportedError[];
  readonly falseNegatives: ReportedError[];
  /** Expected vs reported severity for every true positive. */
  readonly severities: SeverityPair[];
}

/** Runs the real detector over the corpus: the ground truth for the regression test. */
export function evaluateDetector(
  corpus: readonly CorpusFile[],
  options: DetectorOptions = {},
): DetectorEvaluation {
  const detector = createDetector(options);
  const falsePositives: ReportedError[] = [];
  const falseNegatives: ReportedError[] = [];
  const severities: SeverityPair[] = [];
  let tp = 0;

  for (const file of corpus) {
    const { detections } = detector.scan({ path: file.path, content: file.content });
    for (const detection of detections) {
      const hit = file.positives.some((p) =>
        overlaps(detection.startOffset, detection.endOffset, p.start, p.end),
      );
      if (!hit) {
        falsePositives.push({
          path: file.path,
          line: detection.line,
          ruleId: detection.ruleId,
          preview: detection.maskedPreview,
          score: detection.score,
        });
      }
    }
    for (const positive of file.positives) {
      const matching = detections.filter((d) =>
        overlaps(d.startOffset, d.endOffset, positive.start, positive.end),
      );
      const best = matching.reduce<Detection | null>(
        (top, d) => (top === null || d.score > top.score ? d : top),
        null,
      );
      if (best) {
        tp++;
        severities.push({ expected: positive.severity, actual: best.severity });
      } else {
        falseNegatives.push({
          path: file.path,
          line: positive.startLine,
          ruleId: positive.kind,
          preview: `expected ${positive.severity}`,
        });
      }
    }
  }
  return {
    metrics: computeMetrics(tp, falsePositives.length, falseNegatives.length),
    falsePositives,
    falseNegatives,
    severities,
  };
}

/** Severity agreement: exact-match accuracy and mean absolute error in classes. */
export function severityAgreement(pairs: readonly SeverityPair[]): {
  accuracy: number;
  mae: number;
  matrix: number[][];
} {
  const matrix = SEVERITIES.map(() => SEVERITIES.map(() => 0));
  let exact = 0;
  let error = 0;
  for (const { expected, actual } of pairs) {
    const e = severityRank(expected);
    const a = severityRank(actual);
    const row = matrix[e];
    if (row) {
      row[a] = (row[a] ?? 0) + 1;
    }
    exact += e === a ? 1 : 0;
    error += Math.abs(e - a);
  }
  const n = Math.max(pairs.length, 1);
  return { accuracy: exact / n, mae: error / n, matrix };
}

// ---------------------------------------------------------------------------
// Line-level comparison (for tools that report lines only, e.g. gitleaks)
// ---------------------------------------------------------------------------

export interface LineFinding {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
}

/** Same metrics, but a finding matches a positive when their line ranges intersect. */
export function evaluateLines(
  corpus: readonly CorpusFile[],
  findings: readonly LineFinding[],
): Metrics {
  const byPath = new Map<string, LineFinding[]>();
  for (const finding of findings) {
    byPath.set(finding.path, [...(byPath.get(finding.path) ?? []), finding]);
  }
  let tp = 0;
  let fn = 0;
  let fp = 0;
  for (const file of corpus) {
    const own = byPath.get(file.path) ?? [];
    const hits = (f: LineFinding, p: LabeledSecret): boolean =>
      f.startLine <= p.endLine && p.startLine <= f.endLine;
    for (const positive of file.positives) {
      if (own.some((f) => hits(f, positive))) {
        tp++;
      } else {
        fn++;
      }
    }
    fp += own.filter((f) => !file.positives.some((p) => hits(f, p))).length;
  }
  return computeMetrics(tp, fp, fn);
}

/** Detections of a configured detector as line findings. */
export function detectorLineFindings(
  corpus: readonly CorpusFile[],
  options: DetectorOptions = {},
): LineFinding[] {
  const detector = createDetector(options);
  return corpus.flatMap((file) =>
    detector
      .scan({ path: file.path, content: file.content })
      .detections.map((d) => ({ path: file.path, startLine: d.line, endLine: d.endLine })),
  );
}
