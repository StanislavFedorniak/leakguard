import { RISK_EXPOSURE, RISK_IMPACT, RISK_VISIBILITY } from '@leakguard/shared';

/** Needs the alias `finding`. */
export const ON_BRANCH = `EXISTS (
  SELECT 1 FROM finding_occurrence o WHERE o.finding_id = finding.id AND o.source = 'head')`;

/**
 * Needs the aliases `finding` and `repo`. A repository may have moved from another installation,
 * whose rules are none of the user's business.
 */
export const CUSTOM_RULE_NAME = `(
  SELECT rule.name FROM custom_rule rule
  WHERE finding.category = 'custom' AND finding.ruleId = CAST(rule.id AS text)
    AND rule.installation_id = repo.installationId)`;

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
