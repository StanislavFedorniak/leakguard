import type { ScoringWeights, SeverityThresholds } from '../src/types.js';

/**
 * Expert starting values of the scoring model, chosen before calibration.
 * Kept fixed as the reference point of the search (tie-break by distance) and
 * as the baseline in the report, while `src/scoring.ts` holds the calibrated values.
 */
export const EXPERT_PRIOR: {
  readonly weights: ScoringWeights;
  readonly minScore: number;
  readonly thresholds: SeverityThresholds;
} = {
  weights: {
    ruleConfidence: 0.7,
    entropy: 0.25,
    sensitivePath: 0.15,
    keyword: 0.15,
    testPath: -0.35,
    placeholder: -0.8,
  },
  minScore: 0.3,
  thresholds: { medium: 0.45, high: 0.65, critical: 0.85 },
};
