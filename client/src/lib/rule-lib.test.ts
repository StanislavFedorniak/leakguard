import { MAX_IGNORE_PATTERN_LENGTH } from '@leakguard/detector';
import type { IgnorePathItem, SaveCustomRule } from '@leakguard/shared';
import { describe, expect, it } from 'vitest';
import { MAX_PREVIEW_PATHS, patternsOf, previewIgnore } from './ignore-preview';
import { checkRule, EMPTY_DRAFT, parseKeywords, toDraft, toRule } from './rule-draft';
import { previewRule, toSegments } from './rule-preview';

const rule: SaveCustomRule = {
  name: 'Acme',
  pattern: 'acme_([A-Za-z0-9]{24})',
  caseInsensitive: false,
  confidence: 0.6,
  keywords: [],
  credentialClass: 'limited',
  enabled: true,
};
const SECRET = 'Q7wE9rT2yU4iO6pA8sD0fG1h';

describe('rule drafts', () => {
  it('survive the form unchanged', () => {
    const saved = { ...rule, id: 'x', keywords: ['acme_', 'key'] };
    expect(toRule(toDraft(saved))).toEqual({ ...rule, keywords: ['acme_', 'key'] });
  });

  it('normalize keywords', () => {
    expect(parseKeywords(' A b ,,a b, C')).toEqual(['a b', 'c']);
    expect(parseKeywords('')).toEqual([]);
  });

  it('are accepted when complete', () => {
    expect(checkRule(rule)).toEqual({});
    expect(checkRule(toRule(EMPTY_DRAFT))).toEqual({ name: 'required', pattern: 'empty-pattern' });
  });

  it.each<[Partial<SaveCustomRule>, object]>([
    [{ name: 'a\tb' }, { name: 'controlCharacters' }],
    [{ pattern: 'a\0' }, { pattern: 'controlCharacters' }],
    [{ pattern: '(' }, { pattern: 'invalid-syntax' }],
    [{ pattern: 'a*' }, { pattern: 'matches-empty-string' }],
    [{ keywords: ['a'] }, { keywords: 'length' }],
    [{ keywords: ['a'.repeat(65)] }, { keywords: 'length' }],
    [{ keywords: ['ab\u0007'] }, { keywords: 'controlCharacters' }],
    [{ keywords: Array.from({ length: 11 }, (_, i) => `key${i}`) }, { keywords: 'tooMany' }],
  ])('%j is refused', (change, errors) => {
    expect(checkRule({ ...rule, ...change })).toEqual(errors);
  });
});

describe('previewRule', () => {
  it('finds every match with its place', () => {
    const text = `a acme_${SECRET}\nb acme_${SECRET}`;
    const preview = previewRule(rule, 'src/a.ts', text);

    expect(preview?.matches.map(({ line, isReported }) => [line, isReported])).toEqual([
      [1, true],
      [2, true],
    ]);
    for (const { start, end } of preview?.matches ?? []) {
      expect(text.slice(start, end)).toBe(SECRET);
    }
  });

  it('lists what would not be reported', () => {
    const [match] =
      previewRule({ ...rule, confidence: 0 }, 'src/a.ts', `acme_${SECRET}`)?.matches ?? [];
    expect(match).toMatchObject({ isReported: false });
    expect(match?.score).toBeLessThan(0.4);
  });

  it('is not disturbed by built-in rules', () => {
    const token = `ghp_${'aB3dE6gH9jK2'.repeat(3)}`;
    expect(previewRule(rule, 'a.ts', token)?.matches).toEqual([]);
  });

  it('depends on the path', () => {
    const severity = (path: string) =>
      previewRule(rule, path, `acme_${SECRET}`)?.matches[0]?.severity;
    expect(severity('.env')).toBe('high');
    expect(severity('test/a.test.ts')).toBe('low');
    expect(previewRule(rule, 'node_modules/a.js', SECRET)?.isIgnored).toBe(true);
  });

  it('stops a slow rule', () => {
    const slow = { ...rule, pattern: '(?:a|a){120}b' };
    const text = `${'a'.repeat(1000)}\n`.repeat(50);
    expect(previewRule(slow, 'a.ts', text)).toMatchObject({ isIncomplete: true });
  });

  it('is null for an invalid pattern', () => {
    expect(previewRule({ ...rule, pattern: '(' }, 'a.ts', 'x')).toBeNull();
  });
});

const match = (start: number, end: number) => ({
  line: 1,
  start,
  end,
  severity: 'low' as const,
  score: 1,
  isReported: true,
});

describe('toSegments', () => {
  it.each([
    ['nothing', [], ['abcdef']],
    ['the middle', [match(2, 4)], ['ab', '[cd]', 'ef']],
    ['both ends', [match(0, 2), match(4, 6)], ['[ab]', 'cd', '[ef]']],
    ['neighbours', [match(1, 3), match(3, 5)], ['a', '[bc]', '[de]', 'f']],
    ['everything', [match(0, 6)], ['[abcdef]']],
  ])('marks %s', (_, matches, expected) => {
    const segments = toSegments('abcdef', matches);
    expect(segments.map((item) => (item.match ? `[${item.text}]` : item.text))).toEqual(expected);
    expect(segments.map(({ text }) => text).join('')).toBe('abcdef');
  });

  it('has nothing to cut in an empty text', () => {
    expect(toSegments('', [])).toEqual([]);
  });
});

const path = (pattern: string, repositoryId: string | null): IgnorePathItem => ({
  id: pattern,
  pattern,
  repositoryId,
  repositoryFullName: null,
});

describe('ignore preview', () => {
  it('takes the patterns of the scope, the repository last', () => {
    const paths = [path('a', null), path('b', null), path('c', 'r1'), path('d', 'r2')];
    expect(patternsOf(paths, null)).toEqual(['a', 'b']);
    expect(patternsOf(paths, 'r1')).toEqual(['a', 'b', 'c']);
  });

  it.each([
    [[], 'docs/', 'docs/a.md', 'skipped'],
    [[], 'docs/', 'src/a.ts', 'scanned'],
    [['docs/'], '*.md', 'docs/a.md', 'already'],
    [['docs/*'], '!docs/a.md', 'docs/a.md', 'restored'],
    // As in git: nothing inside an ignored directory can be included again.
    [['docs/'], '!docs/a.md', 'docs/a.md', 'already'],
    [[], '!node_modules/', 'node_modules/a.js', 'default'],
    [[], '', 'a.ts', 'scanned'],
  ])('%j and %j: %s is %s', (existing, pattern, sample, outcome) => {
    expect(previewIgnore(existing, pattern, sample)).toEqual([{ path: sample, outcome }]);
  });

  it('reads one path per line', () => {
    expect(previewIgnore([], 'x', ' a \n\nb\r\na\n').map((item) => item.path)).toEqual(['a', 'b']);
    const many = Array.from({ length: 200 }, (_, i) => `f${i}`).join('\n');
    expect(previewIgnore([], 'x', many)).toHaveLength(MAX_PREVIEW_PATHS);
  });

  it('copes with a pattern that is too long', () => {
    const long = 'a'.repeat(MAX_IGNORE_PATTERN_LENGTH + 1);
    expect(previewIgnore([], long, 'a')).toEqual([{ path: 'a', outcome: 'scanned' }]);
  });
});
