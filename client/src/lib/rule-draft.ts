import {
  compileCustomRule,
  type CustomRuleError,
  DEFAULT_CUSTOM_CONFIDENCE,
} from '@leakguard/detector';
import {
  CUSTOM_RULE_KEYWORD_MAX_LENGTH,
  CUSTOM_RULE_KEYWORD_MIN_LENGTH,
  type CustomRuleItem,
  MAX_CUSTOM_RULE_KEYWORDS,
  type SaveCustomRule,
} from '@leakguard/shared';

/** What is typed into the form. */
export type RuleDraft = Omit<SaveCustomRule, 'keywords'> & { keywords: string };

export type RuleDraftErrors = {
  name?: 'required' | 'controlCharacters';
  pattern?: CustomRuleError | 'controlCharacters';
  keywords?: 'tooMany' | 'length' | 'controlCharacters';
};

const CONTROL_CHARACTER = /\p{Cc}/u;

export const EMPTY_DRAFT: RuleDraft = {
  name: '',
  pattern: '',
  caseInsensitive: false,
  confidence: DEFAULT_CUSTOM_CONFIDENCE,
  keywords: '',
  credentialClass: 'limited',
  enabled: true,
};

export function toDraft({ id: _id, ...rule }: CustomRuleItem): RuleDraft {
  return { ...rule, keywords: rule.keywords.join(', ') };
}

/** Separated by commas. Lower-case, because the engine compares them with lower-case text. */
export function parseKeywords(text: string): string[] {
  const keywords = text.split(',').map((keyword) => keyword.trim().toLowerCase());
  return [...new Set(keywords)].filter((keyword) => keyword !== '');
}

export function toRule(draft: RuleDraft): SaveCustomRule {
  return { ...draft, name: draft.name.trim(), keywords: parseKeywords(draft.keywords) };
}

function nameError(name: string): RuleDraftErrors['name'] {
  if (name === '') {
    return 'required';
  }
  return CONTROL_CHARACTER.test(name) ? 'controlCharacters' : undefined;
}

function keywordsError(keywords: readonly string[]): RuleDraftErrors['keywords'] {
  if (keywords.length > MAX_CUSTOM_RULE_KEYWORDS) {
    return 'tooMany';
  }
  const hasWrongLength = keywords.some(
    ({ length }) =>
      length < CUSTOM_RULE_KEYWORD_MIN_LENGTH || length > CUSTOM_RULE_KEYWORD_MAX_LENGTH,
  );
  if (hasWrongLength) {
    return 'length';
  }
  return keywords.some((keyword) => CONTROL_CHARACTER.test(keyword))
    ? 'controlCharacters'
    : undefined;
}

function patternError(rule: SaveCustomRule): RuleDraftErrors['pattern'] {
  if (rule.pattern.includes('\0')) {
    return 'controlCharacters';
  }
  const result = compileCustomRule({ ...rule, id: 'draft' });
  return result.ok ? undefined : result.error;
}

/** The same checks as on the server, which also refuses rules with a secret in them. */
export function checkRule(rule: SaveCustomRule): RuleDraftErrors {
  const errors = {
    name: nameError(rule.name),
    pattern: patternError(rule),
    keywords: keywordsError(rule.keywords),
  };
  return Object.fromEntries(Object.entries(errors).filter(([, error]) => error !== undefined));
}
