import type { Severity } from './severity.js';

/**
 * Risk index of a finding: R = I(severity) · X(visibility) · E(exposure).
 *
 * The factors are expert values chosen so that the context can swap neighbouring severities but
 * never skip one: min X · min E · I(level) > I(level − 2). The server computes the index in SQL
 * with the same constants.
 */
export const RISK_IMPACT: Readonly<Record<Severity, number>> = {
  low: 0.1,
  medium: 0.3,
  high: 0.6,
  critical: 0.9,
};

/** Everybody can read a public repository. */
export const RISK_VISIBILITY = { public: 1, private: 0.5 } as const;

/** A secret removed from the branch is harder to find, but still exposed. */
export const RISK_EXPOSURE = { branch: 1, history: 0.8 } as const;

export interface RiskInput {
  severity: Severity;
  isPrivate: boolean;
  /** The finding is in the current state of the default branch. */
  onBranch: boolean;
}

export interface RiskFactors {
  impact: number;
  visibility: number;
  exposure: number;
}

export function riskFactors({ severity, isPrivate, onBranch }: RiskInput): RiskFactors {
  return {
    impact: RISK_IMPACT[severity],
    visibility: isPrivate ? RISK_VISIBILITY.private : RISK_VISIBILITY.public,
    exposure: onBranch ? RISK_EXPOSURE.branch : RISK_EXPOSURE.history,
  };
}

export function findingRisk(input: RiskInput): number {
  const { impact, visibility, exposure } = riskFactors(input);
  return impact * visibility * exposure;
}

/**
 * 1 − Π(1 − Rᵢ) over the open findings: grows with each of them and stays within [0, 1].
 * Findings of equal risk are passed as one group.
 */
export function repositoryRisk(groups: readonly { risk: number; count: number }[]): number {
  return 1 - groups.reduce((safe, { risk, count }) => safe * (1 - risk) ** count, 1);
}
