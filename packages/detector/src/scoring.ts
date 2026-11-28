import type { Severity } from '@leakguard/shared';
import { clamp } from './math.js';
import type { ScoringWeights, SeverityThresholds, SignalName, SignalVector } from './types.js';

export const SIGNAL_NAMES: readonly SignalName[] = [
  'ruleConfidence',
  'entropy',
  'sensitivePath',
  'keyword',
  'testPath',
  'placeholder',
];

/*
 * Weights, thresholds and the minimum score are calibrated by an exhaustive grid
 * search on the labeled corpus (packages/detector/calibration, report in
 * docs/detector-calibration.md). The expert starting values are kept in
 * calibration/prior.ts. Run `npm run calibrate -w @leakguard/detector` after
 * changing rules or heuristics; it fails when these values are out of date.
 */

/**
 * Weights of the linear model. Positive signals raise the score, negative ones lower it.
 *
 * `testPath` calibrates to 0: real-format keys in tests are positives (low severity),
 * and with recall weighted 4× (F₂) any penalty that hides them costs more than the
 * dummy values it suppresses. Test paths still lower the score indirectly, because
 * sensitive paths (`sensitivePath`) are never test paths.
 */
export const DEFAULT_WEIGHTS: ScoringWeights = {
  ruleConfidence: 0.5,
  entropy: 0.5,
  sensitivePath: 0.1,
  // The generic rule already requires a secret-like name, so this signal mostly
  // duplicates the rule match and carries little extra information.
  keyword: 0.05,
  testPath: 0,
  placeholder: -0.4,
};

export const DEFAULT_THRESHOLDS: SeverityThresholds = {
  medium: 0.55,
  high: 0.65,
  critical: 0.9,
};

/** Detections below this score are treated as noise and dropped. */
export const DEFAULT_MIN_SCORE = 0.5;

/** score = clamp(Σ wᵢ·sᵢ, 0, 1), rounded to 4 decimals for stable output. */
export function computeScore(signals: SignalVector, weights: ScoringWeights): number {
  let sum = 0;
  for (const name of SIGNAL_NAMES) {
    sum += weights[name] * signals[name];
  }
  return Math.round(clamp(sum) * 10_000) / 10_000;
}

export function toSeverity(score: number, thresholds: SeverityThresholds): Severity {
  if (score >= thresholds.critical) {
    return 'critical';
  }
  if (score >= thresholds.high) {
    return 'high';
  }
  if (score >= thresholds.medium) {
    return 'medium';
  }
  return 'low';
}
