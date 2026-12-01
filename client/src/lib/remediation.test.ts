import { FINDING_KINDS, riskFactors, SEVERITIES } from '@leakguard/shared';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import uk from '@/i18n/locales/uk.json';
import {
  type RemediationInput,
  remediationPlan,
  REVOKE_VARIANTS,
  STEP_CODES,
  STEP_PRIORITIES,
} from './remediation';

const RULES = [
  ['github-token', 'vcs-token'],
  ['private-key', 'private-key'],
  ['custom-rule', 'custom'],
  ['committed-private-key-file', null],
  ['committed-env-file', null],
] as const;

/** Every combination of what the plan depends on. */
const INPUTS: RemediationInput[] = FINDING_KINDS.flatMap((kind) =>
  RULES.flatMap(([ruleId, category]) =>
    SEVERITIES.flatMap((severity) =>
      [true, false].flatMap((isPrivate) =>
        [true, false].map((onBranch) => ({
          kind,
          ruleId,
          category,
          severity,
          onBranch,
          riskFactors: riskFactors({ severity, isPrivate, onBranch }),
        })),
      ),
    ),
  ),
);

function input({
  isPrivate = false,
  severity = 'critical',
  onBranch = true,
  ...rest
}: Partial<RemediationInput> & { isPrivate?: boolean }): RemediationInput {
  return {
    kind: 'secret',
    ruleId: 'github-token',
    category: 'vcs-token',
    severity,
    onBranch,
    ...rest,
    riskFactors: riskFactors({ severity, isPrivate, onBranch }),
  };
}

function codes(finding: RemediationInput) {
  return remediationPlan(finding).map(({ code }) => code);
}

describe('remediationPlan', () => {
  it('is never empty and repeats no step', () => {
    for (const finding of INPUTS) {
      const steps = codes(finding);
      expect(steps.length).toBeGreaterThan(0);
      expect(new Set(steps).size).toBe(steps.length);
    }
  });

  it('starts with revoking and ends with the optional cleaning of the history', () => {
    for (const finding of INPUTS.filter(({ kind }) => kind !== 'gitignore')) {
      const steps = remediationPlan(finding);
      expect(steps[0]?.code).toBe('revoke');
      expect(steps.at(-1)).toEqual({ code: 'clean-history', priority: 'optional' });
    }
  });

  it('only asks to complete .gitignore when nothing has leaked', () => {
    for (const finding of INPUTS.filter(({ kind }) => kind === 'gitignore')) {
      expect(codes(finding)).toEqual(['add-gitignore']);
    }
  });

  it('describes a secret on the branch', () => {
    expect(codes(input({}))).toEqual([
      'revoke',
      'check-usage',
      'remove-from-code',
      'use-environment',
      'clean-history',
    ]);
  });

  it('describes a committed file on the branch', () => {
    const file = input({ kind: 'committed_file', ruleId: 'committed-env-file', category: null });

    expect(codes(file)).toEqual([
      'revoke',
      'check-usage',
      'untrack-file',
      'add-gitignore',
      'clean-history',
    ]);
  });

  it('asks to change nothing on the branch when only the history has it', () => {
    expect(codes(input({ onBranch: false }))).toEqual([
      'revoke',
      'check-usage',
      'history-only',
      'clean-history',
    ]);
  });

  it.each([
    ['critical', false, 'urgent'],
    ['high', false, 'urgent'],
    ['medium', false, 'required'],
    ['low', false, 'required'],
    ['critical', true, 'required'],
  ] as const)('%s, private: %s → revoking is %s', (severity, isPrivate, priority) => {
    expect(remediationPlan(input({ severity, isPrivate }))[0]?.priority).toBe(priority);
  });

  it.each([
    [true, 'optional'],
    [false, 'required'],
  ])('private: %s → checking the usage is %s', (isPrivate, priority) => {
    expect(remediationPlan(input({ isPrivate }))[1]?.priority).toBe(priority);
  });

  it.each([
    ['secret', 'github-token', 'vcs-token', 'vcs-token'],
    ['secret', 'my-rule', 'custom', 'generic'],
    ['secret', 'my-rule', null, 'generic'],
    ['committed_file', 'committed-private-key-file', null, 'private-key'],
    ['committed_file', 'committed-env-file', null, 'file'],
  ] as const)('%s %s (%s) → %s', (kind, ruleId, category, variant) => {
    expect(remediationPlan(input({ kind, ruleId, category }))[0]?.variant).toBe(variant);
  });

  it.each([
    ['uk', uk],
    ['en', en],
  ])('has texts in %s', (_language, { remediation }) => {
    const steps = STEP_CODES.filter((code) => code !== 'revoke');
    expect(Object.keys(remediation.steps)).toEqual(expect.arrayContaining(steps));
    expect(Object.keys(remediation.revoke)).toEqual(expect.arrayContaining([...REVOKE_VARIANTS]));
    expect(Object.keys(remediation.priority)).toEqual(expect.arrayContaining([...STEP_PRIORITIES]));
  });
});
