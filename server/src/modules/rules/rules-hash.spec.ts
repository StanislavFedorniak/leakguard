import { describe, expect, it } from 'vitest';
import { rulesHash, type Ruleset } from './rules-hash.js';

const rule = (id: string) => ({
  id,
  name: 'Acme token',
  pattern: 'acme_([a-z]{24})',
  caseInsensitive: false,
  confidence: 0.6,
  keywords: ['acme', 'token'],
  credentialClass: 'limited' as const,
});

const base: Ruleset = {
  disabledRuleIds: ['jwt', 'pgpass'],
  customRules: [rule('a'), rule('b')],
  ignorePatterns: ['docs/', '!docs/keys.md'],
};

describe('rulesHash', () => {
  it('is a SHA-256', () => {
    expect(rulesHash(base)).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each<[string, Partial<Ruleset>]>([
    ['the order of disabled rules', { disabledRuleIds: ['pgpass', 'jwt'] }],
    ['the order of custom rules', { customRules: [rule('b'), rule('a')] }],
    [
      'the order of keywords',
      { customRules: [{ ...rule('a'), keywords: ['token', 'acme'] }, rule('b')] },
    ],
    [
      'names',
      { customRules: base.customRules.map((item) => Object.assign({}, item, { name: 'Other' })) },
    ],
  ])('does not depend on %s', (_, change) => {
    expect(rulesHash({ ...base, ...change })).toBe(rulesHash(base));
  });

  it.each<[string, Partial<Ruleset>]>([
    ['a disabled rule', { disabledRuleIds: ['jwt'] }],
    ['a custom rule', { customRules: [rule('a')] }],
    ['an id', { customRules: [rule('a'), rule('c')] }],
    ['a pattern', { customRules: [rule('a'), { ...rule('b'), pattern: 'x' }] }],
    ['the case', { customRules: [rule('a'), { ...rule('b'), caseInsensitive: true }] }],
    ['the confidence', { customRules: [rule('a'), { ...rule('b'), confidence: 0.7 }] }],
    ['a keyword', { customRules: [rule('a'), { ...rule('b'), keywords: ['acme'] }] }],
    ['the class', { customRules: [rule('a'), { ...rule('b'), credentialClass: 'broad' }] }],
    ['an ignore pattern', { ignorePatterns: ['docs/'] }],
    ['the order of ignore patterns', { ignorePatterns: ['!docs/keys.md', 'docs/'] }],
    ['where one value ends', { ignorePatterns: ['docs/","!docs/keys.md'] }],
  ])('depends on %s', (_, change) => {
    expect(rulesHash({ ...base, ...change })).not.toBe(rulesHash(base));
  });
});
