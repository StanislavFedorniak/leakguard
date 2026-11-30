import { RISK_EXPOSURE, RISK_IMPACT, RISK_VISIBILITY } from '@leakguard/shared';

/** Needs the alias `finding`. */
export const ON_BRANCH = `EXISTS (
  SELECT 1 FROM finding_occurrence o WHERE o.finding_id = finding.id AND o.source = 'head')`;

/**
 * `findingRisk` of @leakguard/shared; a test compares the two. Needs the aliases `finding` and
 * `repo`, and `RISK_PARAMETERS`.
 */
export const RISK = `
  CAST(CAST(:riskImpact AS jsonb) ->> CAST(finding.severity AS text) AS double precision)
  * CASE WHEN repo.isPrivate THEN CAST(:riskPrivate AS double precision)
    ELSE CAST(:riskPublic AS double precision) END
  * CASE WHEN ${ON_BRANCH} THEN CAST(:riskBranch AS double precision)
    ELSE CAST(:riskHistory AS double precision) END`;

export const RISK_PARAMETERS = {
  riskImpact: JSON.stringify(RISK_IMPACT),
  riskPrivate: RISK_VISIBILITY.private,
  riskPublic: RISK_VISIBILITY.public,
  riskBranch: RISK_EXPOSURE.branch,
  riskHistory: RISK_EXPOSURE.history,
};
