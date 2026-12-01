import { createHash } from 'node:crypto';
import { type CustomRuleInput, ENGINE_VERSION } from '@leakguard/detector';

/** Everything a user can set that changes what a scan finds. */
export interface Ruleset {
  readonly disabledRuleIds: readonly string[];
  readonly customRules: readonly Required<CustomRuleInput>[];
  /** In the order they apply. */
  readonly ignorePatterns: readonly string[];
}

function compare(a: string, b: string): number {
  return a < b ? -1 : Number(a > b);
}

/**
 * Equal for rules that give the same result on the same content. The order of ignore patterns
 * matters, because a later one may negate an earlier one; the order of the rest does not.
 */
export function rulesHash({ disabledRuleIds, customRules, ignorePatterns }: Ruleset): string {
  const canonical = [
    ENGINE_VERSION,
    disabledRuleIds.toSorted(compare),
    customRules
      .toSorted((a, b) => compare(a.id, b.id))
      .map((rule) => [
        rule.id,
        rule.pattern,
        rule.caseInsensitive,
        rule.confidence,
        rule.keywords.toSorted(compare),
        rule.credentialClass,
      ]),
    ignorePatterns,
  ];
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
