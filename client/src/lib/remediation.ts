import { type FindingDetails, RISK_VISIBILITY } from '@leakguard/shared';

/** How to revoke depends on what has leaked. */
export const REVOKE_VARIANTS = [
  'vcs-token',
  'cloud-key',
  'payment-key',
  'chat-token',
  'jwt',
  'private-key',
  'connection-string',
  'file',
  'generic',
] as const;

export type RevokeVariant = (typeof REVOKE_VARIANTS)[number];

export const STEP_CODES = [
  'revoke',
  'check-usage',
  'remove-from-code',
  'use-environment',
  'untrack-file',
  'add-gitignore',
  'history-only',
  'clean-history',
] as const;

export const STEP_PRIORITIES = ['urgent', 'required', 'optional'] as const;

export type StepPriority = (typeof STEP_PRIORITIES)[number];

export type RemediationStep = {
  code: (typeof STEP_CODES)[number];
  /** Of the step `revoke` only. */
  variant?: RevokeVariant;
  priority: StepPriority;
};

export type RemediationInput = Pick<
  FindingDetails,
  'kind' | 'ruleId' | 'category' | 'severity' | 'onBranch' | 'riskFactors'
>;

function revokeVariant({ kind, ruleId, category }: RemediationInput): RevokeVariant {
  if (kind === 'committed_file') {
    return ruleId === 'committed-private-key-file' ? 'private-key' : 'file';
  }
  return REVOKE_VARIANTS.find((variant) => variant === category) ?? 'generic';
}

/**
 * What to do about a finding, in this order. Revoking comes first: whoever has copied the secret
 * keeps it, whatever happens to the repository. Rewriting the history comes last and is optional,
 * because clones and forks still contain the old commits.
 */
export function remediationPlan(finding: RemediationInput): RemediationStep[] {
  const { kind, severity, onBranch, riskFactors } = finding;
  if (kind === 'gitignore') {
    return [{ code: 'add-gitignore', priority: 'required' }];
  }
  const isPublic = riskFactors.visibility === RISK_VISIBILITY.public;
  const isSevere = severity === 'high' || severity === 'critical';

  const steps: RemediationStep[] = [
    {
      code: 'revoke',
      variant: revokeVariant(finding),
      priority: isPublic && isSevere ? 'urgent' : 'required',
    },
    { code: 'check-usage', priority: isPublic ? 'required' : 'optional' },
  ];
  if (!onBranch) {
    steps.push({ code: 'history-only', priority: 'required' });
  } else if (kind === 'secret') {
    steps.push(
      { code: 'remove-from-code', priority: 'required' },
      { code: 'use-environment', priority: 'required' },
    );
  } else {
    steps.push(
      { code: 'untrack-file', priority: 'required' },
      { code: 'add-gitignore', priority: 'required' },
    );
  }
  steps.push({ code: 'clean-history', priority: 'optional' });
  return steps;
}
