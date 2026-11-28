/**
 * Calibration of the scoring model: lexicographic optimization over a finite grid.
 *
 * A location is reported iff max over its candidates of score(w) ≥ θ, where
 * score(w) = clamp(Σ wᵢ·sᵢ, 0, 1). The objectives, in order of priority:
 *
 *   1. max F₂(w, θ)                                  — detection quality, recall first;
 *   2. min FP(w, θ)                                  — among equal F₂, fewer false alarms;
 *   3. min MAE(w, t) = (1/N)·Σ |rank(expected) − rank(severity(score, t))|
 *      over the true positives, where t = (t_medium < t_high < t_critical) is
 *      itself chosen from its own grid for every candidate (w, θ) — ranking quality;
 *   4. max severity accuracy;
 *   5. min ‖(w, θ, t) − prior‖₂                      — the least change from the
 *      expert starting values that still reaches the optimum.
 *
 * Priorities 1–2 pick a plateau of equally good detectors; priority 3 picks the one
 * whose scores separate the severity classes best. Optimizing severity only after
 * fixing w (two independent stages) can pick a plateau point that compresses all
 * scores into one class.
 */
import { SIGNAL_NAMES } from '../src/scoring.js';
import type { ScoringWeights, SeverityThresholds, SignalName } from '../src/types.js';
import { type CorpusFile, SEVERITIES, seedFor } from './corpus.js';
import {
  type CandidateSet,
  collectCandidates,
  computeMetrics,
  evaluateDetector,
  type Metrics,
  severityAgreement,
  type SeverityPair,
} from './evaluate.js';

/** Inclusive range `from..to` with a step, rounded to avoid float drift. */
export function range(from: number, to: number, step: number): number[] {
  const values: number[] = [];
  const count = Math.round((to - from) / step);
  for (let i = 0; i <= count; i++) {
    values.push(Math.round((from + i * step) * 1000) / 1000);
  }
  return values;
}

export interface SearchSpace {
  readonly weights: Readonly<Record<SignalName, readonly number[]>>;
  readonly minScore: readonly number[];
  /** Grid for each of the three severity thresholds. */
  readonly thresholds: readonly number[];
}

/**
 * Sign constraints come from the meaning of the signals: context that suggests
 * a real secret may only raise the score, test paths and placeholders only lower it.
 */
export const DEFAULT_SEARCH_SPACE: SearchSpace = {
  weights: {
    ruleConfidence: range(0.4, 1, 0.1),
    entropy: range(0, 0.8, 0.05),
    sensitivePath: range(0, 0.4, 0.05),
    keyword: range(0, 0.4, 0.05),
    testPath: range(-0.6, 0, 0.05),
    placeholder: range(-1, -0.2, 0.1),
  },
  minScore: range(0.2, 0.6, 0.05),
  thresholds: range(0.3, 1, 0.05),
};

export function spaceSize(space: SearchSpace): number {
  return (
    SIGNAL_NAMES.reduce((size, name) => size * space.weights[name].length, 1) *
    space.minScore.length
  );
}

export interface Prior {
  readonly weights: ScoringWeights;
  readonly minScore: number;
  readonly thresholds: SeverityThresholds;
}

export interface CalibrationResult {
  readonly weights: ScoringWeights;
  readonly minScore: number;
  readonly thresholds: SeverityThresholds;
  /** Detection metrics predicted by the model (equal to the real detector's in tests). */
  readonly metrics: Metrics;
  readonly severityMae: number;
  readonly severityAccuracy: number;
  /** Grid points (w, θ) evaluated. */
  readonly evaluated: number;
  /** Grid points with the best (F₂, FP): the plateau searched by objectives 3–5. */
  readonly plateau: number;
  /** Ordered threshold triples tried for every plateau point. */
  readonly thresholdTriples: number;
}

const EPS = 1e-12;

/** Inverse of the flat `SIGNAL_NAMES`-ordered vector used in the inner loop. */
function toWeights(vector: readonly number[]): ScoringWeights {
  const at = (name: SignalName): number => vector[SIGNAL_NAMES.indexOf(name)] ?? 0;
  return {
    ruleConfidence: at('ruleConfidence'),
    entropy: at('entropy'),
    sensitivePath: at('sensitivePath'),
    keyword: at('keyword'),
    testPath: at('testPath'),
    placeholder: at('placeholder'),
  };
}

/** Same arithmetic as `computeScore`, on flat arrays: clamp to [0, 1], round to 4 decimals. */
function score(signals: Float64Array, offset: number, w: Float64Array): number {
  let sum = 0;
  for (let k = 0; k < w.length; k++) {
    sum += (w[k] ?? 0) * (signals[offset + k] ?? 0);
  }
  const clamped = sum < 0 ? 0 : sum > 1 ? 1 : sum;
  return Math.round(clamped * 10_000) / 10_000;
}

/** Flat, cache-friendly representation of the candidate set. */
interface Model {
  readonly signals: Float64Array;
  /** Location index of every candidate. */
  readonly owner: Int32Array;
  readonly locationCount: number;
  /** Location indices of each reachable positive. */
  readonly positiveLocations: number[][];
  /** Expected severity rank of each reachable positive. */
  readonly positiveSeverity: Int32Array;
  readonly negativeLocations: number[];
  readonly unreachable: number;
}

function buildModel(set: CandidateSet): Model {
  const signals: number[] = [];
  const owner: number[] = [];
  const byPositive: number[][] = set.positives.map(() => []);
  const negativeLocations: number[] = [];
  set.locations.forEach((location, index) => {
    for (const vector of location.signals) {
      for (const name of SIGNAL_NAMES) {
        signals.push(vector[name]);
      }
      owner.push(index);
    }
    if (location.positiveIds.length === 0) {
      negativeLocations.push(index);
    }
    for (const id of location.positiveIds) {
      byPositive[id]?.push(index);
    }
  });
  const reachable = set.positives
    .map((positive, id) => ({ positive, locations: byPositive[id] ?? [] }))
    .filter(({ locations }) => locations.length > 0);
  return {
    signals: Float64Array.from(signals),
    owner: Int32Array.from(owner),
    locationCount: set.locations.length,
    positiveLocations: reachable.map(({ locations }) => locations),
    positiveSeverity: Int32Array.from(
      reachable.map(({ positive }) => SEVERITIES.indexOf(positive.severity)),
    ),
    negativeLocations,
    unreachable: set.unreachable.length,
  };
}

/** Maximum candidate score of every location, then of every positive, under `w`. */
function evaluateScores(
  model: Model,
  w: Float64Array,
  locationScores: Float64Array,
  positiveScores: Float64Array,
): void {
  locationScores.fill(-1);
  const width = SIGNAL_NAMES.length;
  for (let c = 0; c < model.owner.length; c++) {
    const s = score(model.signals, c * width, w);
    const location = model.owner[c] ?? 0;
    if (s > (locationScores[location] ?? -1)) {
      locationScores[location] = s;
    }
  }
  model.positiveLocations.forEach((locations, p) => {
    let max = -1;
    for (const l of locations) {
      max = Math.max(max, locationScores[l] ?? -1);
    }
    positiveScores[p] = max;
  });
}

function distance(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += ((a[i] ?? 0) - (b[i] ?? 0)) ** 2;
  }
  return Math.sqrt(sum);
}

export function severityRankOf(s: number, t: SeverityThresholds): number {
  if (s >= t.critical) {
    return 3;
  }
  if (s >= t.high) {
    return 2;
  }
  return s >= t.medium ? 1 : 0;
}

export interface ThresholdsResult {
  readonly thresholds: SeverityThresholds;
  readonly mae: number;
  readonly accuracy: number;
  readonly distance: number;
  readonly evaluated: number;
}

/** Exhaustive search over ordered threshold triples (objectives 3–5 for fixed w). */
export function searchThresholds(
  samples: readonly { score: number; expected: number }[],
  prior: SeverityThresholds,
  grid: readonly number[] = DEFAULT_SEARCH_SPACE.thresholds,
): ThresholdsResult {
  const priorVector = [prior.medium, prior.high, prior.critical];
  let best: ThresholdsResult | null = null;
  let evaluated = 0;
  const n = Math.max(samples.length, 1);
  for (const medium of grid) {
    for (const high of grid) {
      if (high <= medium) {
        continue;
      }
      for (const critical of grid) {
        if (critical <= high) {
          continue;
        }
        evaluated++;
        const t = { medium, high, critical };
        let error = 0;
        let exact = 0;
        for (const { score: s, expected } of samples) {
          const actual = severityRankOf(s, t);
          error += Math.abs(actual - expected);
          exact += actual === expected ? 1 : 0;
        }
        const mae = error / n;
        const accuracy = exact / n;
        const dist = distance([medium, high, critical], priorVector);
        const better =
          best === null ||
          mae < best.mae - EPS ||
          (Math.abs(mae - best.mae) <= EPS &&
            (accuracy > best.accuracy + EPS ||
              (Math.abs(accuracy - best.accuracy) <= EPS && dist < best.distance - EPS)));
        if (better) {
          best = { thresholds: t, mae, accuracy, distance: dist, evaluated: 0 };
        }
      }
    }
  }
  if (!best) {
    throw new Error('Empty threshold grid');
  }
  return { ...best, evaluated };
}

interface PlateauPoint {
  readonly w: number[];
  readonly minScore: number;
  readonly tp: number;
  readonly fp: number;
  readonly fn: number;
}

/** Runs the full lexicographic search. Deterministic for a given candidate set. */
export function calibrate(
  set: CandidateSet,
  prior: Prior,
  space: SearchSpace = DEFAULT_SEARCH_SPACE,
): CalibrationResult {
  const model = buildModel(set);
  const axes = SIGNAL_NAMES.map((name) => space.weights[name]);
  const index = axes.map(() => 0);
  const w = new Float64Array(axes.length);
  const locationScores = new Float64Array(model.locationCount);
  const positiveScores = new Float64Array(model.positiveLocations.length);
  const reachable = model.positiveLocations.length;

  // Objectives 1–2: collect the plateau of grid points with the best (F₂, FP).
  let bestF2 = -1;
  let bestFp = Number.POSITIVE_INFINITY;
  let plateau: PlateauPoint[] = [];
  let evaluated = 0;

  for (;;) {
    axes.forEach((axis, k) => {
      w[k] = axis[index[k] ?? 0] ?? 0;
    });
    evaluateScores(model, w, locationScores, positiveScores);

    for (const minScore of space.minScore) {
      evaluated++;
      let tp = 0;
      for (const s of positiveScores) {
        tp += s >= minScore ? 1 : 0;
      }
      let fp = 0;
      for (const l of model.negativeLocations) {
        fp += (locationScores[l] ?? -1) >= minScore ? 1 : 0;
      }
      const fn = reachable - tp + model.unreachable;
      const f2 = (5 * tp) / Math.max(5 * tp + 4 * fn + fp, 1);
      if (f2 > bestF2 + EPS || (Math.abs(f2 - bestF2) <= EPS && fp < bestFp)) {
        bestF2 = f2;
        bestFp = fp;
        plateau = [];
      }
      if (Math.abs(f2 - bestF2) <= EPS && fp === bestFp) {
        plateau.push({ w: [...w], minScore, tp, fp, fn });
      }
    }

    // Odometer over the axes.
    let k = 0;
    while (k < axes.length) {
      index[k] = (index[k] ?? 0) + 1;
      if ((index[k] ?? 0) < (axes[k]?.length ?? 0)) {
        break;
      }
      index[k] = 0;
      k++;
    }
    if (k === axes.length) {
      break;
    }
  }

  // Objectives 3–5: the plateau point whose scores separate severities best.
  const priorVector = [
    ...SIGNAL_NAMES.map((name) => prior.weights[name]),
    prior.minScore,
    prior.thresholds.medium,
    prior.thresholds.high,
    prior.thresholds.critical,
  ];
  let best: { point: PlateauPoint; t: ThresholdsResult; dist: number } | null = null;
  let thresholdTriples = 0;
  for (const point of plateau) {
    evaluateScores(model, Float64Array.from(point.w), locationScores, positiveScores);
    const samples: { score: number; expected: number }[] = [];
    positiveScores.forEach((s, p) => {
      if (s >= point.minScore) {
        samples.push({ score: s, expected: model.positiveSeverity[p] ?? 0 });
      }
    });
    const t = searchThresholds(samples, prior.thresholds, space.thresholds);
    thresholdTriples = t.evaluated;
    const dist = distance(
      [...point.w, point.minScore, t.thresholds.medium, t.thresholds.high, t.thresholds.critical],
      priorVector,
    );
    const better =
      best === null ||
      t.mae < best.t.mae - EPS ||
      (Math.abs(t.mae - best.t.mae) <= EPS &&
        (t.accuracy > best.t.accuracy + EPS ||
          (Math.abs(t.accuracy - best.t.accuracy) <= EPS && dist < best.dist - EPS)));
    if (better) {
      best = { point, t, dist };
    }
  }
  if (!best) {
    throw new Error('Empty search space');
  }
  const { point, t } = best;
  const weights = toWeights(point.w);
  return {
    weights,
    minScore: point.minScore,
    thresholds: t.thresholds,
    metrics: computeMetrics(point.tp, point.fp, point.fn),
    severityMae: t.mae,
    severityAccuracy: t.accuracy,
    evaluated,
    plateau: plateau.length,
    thresholdTriples,
  };
}

export interface CrossValidationResult {
  readonly folds: number;
  /** Micro-averaged metrics on the held-out files, calibrated on the rest. */
  readonly calibrated: Metrics;
  /** The prior on the same held-out files (equal to the prior on the whole corpus). */
  readonly prior: Metrics;
  /** Severity MAE on the held-out true positives, calibrated and prior. */
  readonly calibratedMae: number;
  readonly priorMae: number;
}

/**
 * k-fold cross-validation by files: calibrate on k−1 folds, evaluate the real
 * detector on the held-out fold, sum TP/FP/FN over folds. Estimates how the
 * calibrated values generalize beyond the files they were fitted on.
 */
export function crossValidate(
  corpus: readonly CorpusFile[],
  prior: Prior,
  folds: number,
  space: SearchSpace = DEFAULT_SEARCH_SPACE,
): CrossValidationResult {
  const fold = (file: CorpusFile): number => seedFor(`fold:${file.template}`) % folds;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const severities: SeverityPair[] = [];
  for (let k = 0; k < folds; k++) {
    const train = corpus.filter((file) => fold(file) !== k);
    const test = corpus.filter((file) => fold(file) === k);
    const result = calibrate(collectCandidates(train), prior, space);
    const { metrics, severities: pairs } = evaluateDetector(test, {
      weights: result.weights,
      minScore: result.minScore,
      thresholds: result.thresholds,
    });
    tp += metrics.tp;
    fp += metrics.fp;
    fn += metrics.fn;
    severities.push(...pairs);
  }
  const baseline = evaluateDetector(corpus, {
    weights: prior.weights,
    minScore: prior.minScore,
    thresholds: prior.thresholds,
  });
  return {
    folds,
    calibrated: computeMetrics(tp, fp, fn),
    prior: baseline.metrics,
    calibratedMae: severityAgreement(severities).mae,
    priorMae: severityAgreement(baseline.severities).mae,
  };
}
