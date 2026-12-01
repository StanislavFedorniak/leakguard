import { LinearPattern, type LinearPatternError } from '../regex/linear-pattern.js';
import type { CredentialClass, RuleDefinition } from '../types.js';

export interface CustomRuleInput {
  /** Identifier assigned by the caller (e.g. the database id of the rule). */
  readonly id: string;
  readonly pattern: string;
  readonly caseInsensitive?: boolean;
  /** Prior confidence in [0, 1]. Defaults to 0.6. */
  readonly confidence?: number;
  readonly keywords?: readonly string[];
  /** Credential class for severity. Defaults to `limited`. */
  readonly credentialClass?: CredentialClass;
}

export type CustomRuleError =
  | 'empty-pattern'
  | 'pattern-too-long'
  | LinearPatternError
  | 'matches-empty-string'
  | 'invalid-confidence';

export type CompileResult =
  | { readonly ok: true; readonly rule: RuleDefinition }
  | { readonly ok: false; readonly error: CustomRuleError };

export const MAX_CUSTOM_PATTERN_LENGTH = 512;
export const DEFAULT_CUSTOM_CONFIDENCE = 0.6;
/** Instructions of the compiled pattern: the factor m in the O(m·n) of a search. */
export const MAX_CUSTOM_PROGRAM_SIZE = 500;

/**
 * Validates and compiles a user-defined rule. Returns an error code instead of
 * throwing, so the API can show a precise validation message.
 * If the pattern has capture groups, group 1 is treated as the secret.
 */
export function compileCustomRule(input: CustomRuleInput): CompileResult {
  const source = input.pattern;
  if (source.trim().length === 0) {
    return { ok: false, error: 'empty-pattern' };
  }
  if (source.length > MAX_CUSTOM_PATTERN_LENGTH) {
    return { ok: false, error: 'pattern-too-long' };
  }
  const confidence = input.confidence ?? DEFAULT_CUSTOM_CONFIDENCE;
  if (!(confidence >= 0 && confidence <= 1)) {
    return { ok: false, error: 'invalid-confidence' };
  }

  const compiled = LinearPattern.compile(source, {
    ignoreCase: input.caseInsensitive ?? false,
    maxSize: MAX_CUSTOM_PROGRAM_SIZE,
  });
  if (!compiled.ok) {
    return compiled;
  }
  const { pattern } = compiled;
  if (pattern.isNullable) {
    return { ok: false, error: 'matches-empty-string' };
  }

  return {
    ok: true,
    rule: {
      id: input.id,
      category: 'custom',
      source: 'custom',
      pattern,
      secretGroup: pattern.groupCount > 0 ? 1 : 0,
      confidence,
      credentialClass: input.credentialClass ?? 'limited',
      ...(input.keywords && input.keywords.length > 0
        ? { keywords: input.keywords.map((keyword) => keyword.toLowerCase()) }
        : {}),
    },
  };
}
