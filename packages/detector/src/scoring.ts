import { clamp } from './math.js';
import type { ScoringWeights, SignalName, SignalVector } from './types.js';

export const SIGNAL_NAMES: readonly SignalName[] = [
  'ruleConfidence',
  'entropy',
  'sensitivePath',
  'keyword',
  'testPath',
  'placeholder',
];

/*
 * Weights and the minimum score are calibrated by an exhaustive grid
 * search on the labeled corpus (packages/detector/calibration, report in
 * docs/detector-calibration.md). The expert starting values are kept in
 * calibration/prior.ts. Run `npm run calibrate -w @leakguard/detector` after
 * changing rules or heuristics; it fails when these values are out of date.
 */

/**
 * Weights of the linear model. Positive signals raise the score, negative ones lower it.
 *
 * `testPath` calibrates close to 0: real-format keys in tests are positives, and with
 * recall weighted 4× (F₂) a larger penalty would hide them. Tests lower the severity
 * instead (see severity.ts).
 */
export const DEFAULT_WEIGHTS: ScoringWeights = {
  ruleConfidence: 0.7,
  entropy: 0.3,
  sensitivePath: 0.2,
  // The generic rule already requires a secret-like name, so this signal mostly
  // duplicates the rule match and carries little extra information.
  keyword: 0.05,
  testPath: -0.05,
  placeholder: -0.7,
};

/** Detections below this score are treated as noise and dropped. */
export const DEFAULT_MIN_SCORE = 0.4;

/** score = clamp(Σ wᵢ·sᵢ, 0, 1), rounded to 4 decimals for stable output. */
export function computeScore(signals: SignalVector, weights: ScoringWeights): number {
  let sum = 0;
  for (const name of SIGNAL_NAMES) {
    sum += weights[name] * signals[name];
  }
  return Math.round(clamp(sum) * 10_000) / 10_000;
}
