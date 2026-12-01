import { describe, expect, it } from 'vitest';
import { LinearPattern } from '../src/regex/linear-pattern.js';
import { compileCustomRule, MAX_CUSTOM_PROGRAM_SIZE } from '../src/rules/custom.js';
import { createDetector } from '../src/scanner.js';
import type { RuleDefinition } from '../src/types.js';
import { createRng } from './helpers/fake-secrets.js';

const UNLIMITED = Infinity;

function compile(source: string, ignoreCase = false): LinearPattern {
  const result = LinearPattern.compile(source, { ignoreCase, maxSize: 4096 });
  if (!result.ok) {
    throw new Error(`${source}: ${result.error}`);
  }
  return result.pattern;
}

function linearMatches(pattern: LinearPattern, text: string) {
  return [...pattern.matchAll(text, { remaining: UNLIMITED })];
}

/** The same in the built-in engine. */
function referenceMatches(source: string, text: string, ignoreCase = false) {
  const regex = new RegExp(source, ignoreCase ? 'dgi' : 'dg');
  return [...text.matchAll(regex)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    group: match.indices?.[1] ?? null,
  }));
}

function stepsOf(pattern: LinearPattern, text: string): number {
  const budget = { remaining: 1e12 };
  expect([...pattern.matchAll(text, budget)]).toEqual([]);
  return 1e12 - budget.remaining;
}

function rule(id: string, pattern: string): RuleDefinition {
  const compiled = compileCustomRule({ id, pattern, confidence: 1 });
  if (!compiled.ok) {
    throw new Error(compiled.error);
  }
  return compiled.rule;
}

describe('LinearPattern', () => {
  it.each([
    ['acme_([A-Z0-9]{4,8})', 'x acme_AB12 acme_ABCDEFGHIJ acme_A'],
    ['(?:ab|a)(c|bcd)(d*)', 'abcd'],
    ['a+?b??', 'aaabab'],
    ['(a{2,3}?)(a*)', 'aaaaa'],
    ['(?:(a)|b)+', 'abab'],
    ['(?:(a)|b){2}', 'abba'],
    ['\\bkey\\B=?', 'key= keys monkey'],
    ['^a|b$', 'aab ab'],
    ['[\\w.-]+@[^\\s@]+', 'a.b-c@d e@f'],
    ['[]a]', 'a]'],
    ['[^]x', '\nx'],
    ['a{,3}|b{x', 'a{,3} b{x'],
    ['x{0}y|z{0,0}', 'xyz'],
    ['[a\\-z]+[\\]\\\\]', 'a-z] -\\'],
    ['[\\w-.]+[+--]', 'a-.,'],
    ['\\x41\\u0042\\t\\.\\/[\\b]', 'AB\t./\b'],
    ['.+', 'a\nb\r c'],
    ['\\s\\S\\d\\D\\W', ' x1y- ﻿_2__'],
    ['', 'ab'],
    ['a|', 'ba'],
    ['(a?){3}b', 'aab b'],
  ])('finds the same as RegExp: %j in %j', (source, text) => {
    expect(linearMatches(compile(source), text)).toEqual(referenceMatches(source, text));
  });

  it.each([
    ['straße|[à-å]+', 'STRAẞE straße ÀáÅ'],
    // The Kelvin sign and the long s fold to ASCII only with the `u` flag.
    ['[a-z]+', 'KK sſ'],
    ['[^k]+', 'aKbKk'],
    ['\\W', 'k_K-'],
    ['σ', 'Σσς'],
  ])('ignores the case like RegExp: %j in %j', (source, text) => {
    expect(linearMatches(compile(source, true), text)).toEqual(
      referenceMatches(source, text, true),
    );
  });

  it('finds the same as RegExp for random patterns', { timeout: 60_000 }, () => {
    const rng = createRng(30);
    const below = (limit: number): number => Math.floor(rng() * limit);
    const pick = (items: readonly string[]): string => items[below(items.length)] ?? '';
    const atom = (depth: number): string =>
      depth > 0 && rng() < 0.4
        ? `${pick(['(', '(', '(?:'])}${choice(depth - 1)})`
        : pick(['a', 'b', 'c', '.', '[ab]', '[^a]', '\\w', '\\b', '^', '$', 'A']);
    const item = (depth: number): string => {
      const body = atom(depth);
      const isAssertion = ['\\b', '^', '$'].includes(body);
      return isAssertion || rng() < 0.5
        ? body
        : body + pick(['*', '+', '?', '{2}', '{1,3}', '{0,2}', '{2,}']) + pick(['', '', '?']);
    };
    const sequence = (depth: number): string =>
      Array.from({ length: 1 + below(3) }, () => item(depth)).join('');
    const choice = (depth: number): string =>
      Array.from({ length: rng() < 0.3 ? 2 : 1 }, () => sequence(depth)).join('|');

    let compared = 0;
    for (let i = 0; compared < 20_000 && i < 100_000; i++) {
      const source = choice(2);
      const ignoreCase = rng() < 0.3;
      const result = LinearPattern.compile(source, { ignoreCase, maxSize: 2000 });
      if (!result.ok) {
        expect(result.error).toBe('unsupported-syntax');
        continue;
      }
      for (let j = 0; j < 4; j++) {
        const text = Array.from({ length: below(10) }, () => pick(['a', 'b', 'c', 'A', ' '])).join(
          '',
        );
        expect(linearMatches(result.pattern, text), `${source} in ${JSON.stringify(text)}`).toEqual(
          referenceMatches(source, text, ignoreCase),
        );
        compared++;
      }
    }
    expect(compared).toBeGreaterThanOrEqual(20_000);
  });

  it.each([
    ['(', 'invalid-syntax'],
    ['a**', 'invalid-syntax'],
    ['[z-a]', 'invalid-syntax'],
    ['(?=a)', 'unsupported-syntax'],
    ['(?<!a)b', 'unsupported-syntax'],
    ['(?<name>a)', 'unsupported-syntax'],
    ['(a)\\1', 'unsupported-syntax'],
    ['\\k', 'unsupported-syntax'],
    ['\\u12', 'unsupported-syntax'],
    ['\\xg', 'unsupported-syntax'],
    ['\\cA', 'unsupported-syntax'],
    ['(a*)*', 'unsupported-syntax'],
    ['(|a)?', 'unsupported-syntax'],
    ['a{5000}', 'pattern-too-complex'],
    ['(?:){9999}', 'pattern-too-complex'],
    ['(((a{20}){20}){20}){20}', 'pattern-too-complex'],
  ])('rejects %j: %s', (source, error) => {
    expect(LinearPattern.compile(source, { maxSize: 4096 })).toEqual({ ok: false, error });
  });

  it('counts exactly the instructions it emits', () => {
    for (const source of ['abc', 'a|b|c', '(a)+', '(?:(a)b){2,4}', 'a{3,}', '(a)(b)?', '\\ba*?$']) {
      const { size } = compile(source);
      expect(LinearPattern.compile(source, { maxSize: size }).ok, source).toBe(true);
      expect(LinearPattern.compile(source, { maxSize: size - 1 }).ok, source).toBe(false);
    }
  });
});

describe('cost of a search', () => {
  // Patterns the former heuristic accepted, although a backtracking engine never finishes them.
  const ATTACKS: readonly (readonly [string, string])[] = [
    ['((a+))+b', 'a'],
    ['(a|a)*b', 'a'],
    ['(a|aa)+c', 'a'],
    ['a*a*a*a*a*b', 'a'],
    ['(?:a?){30}a{30}b', 'a'],
    ['(.*)(.*)(.*)x', 'a'],
    ['(\\w+\\s?)+!', 'a '],
  ];

  it.each(ATTACKS)('is O(m·n) for %j', (source, unit) => {
    const pattern = compile(source);
    for (const length of [1000, 4000]) {
      const text = unit.repeat(length / unit.length);
      // One visit and one step for each instruction, and one for the position itself.
      expect(stepsOf(pattern, text)).toBeLessThanOrEqual((2 * pattern.size + 1) * (length + 1));
    }
  });

  it('stops all custom rules of a file when the budget is spent', () => {
    const secret = 'Q7wE9rT2yU4iO6pA8sD0fG1h';
    const customRules = [rule('slow', '(a|a)*b'), rule('acme', 'acme_([A-Za-z0-9]{24})')];
    const content = `acme_${secret}\n${`${'a'.repeat(4000)}\n`.repeat(50)}acme_x${secret.slice(1)}`;
    const scan = (maxSteps?: number) =>
      createDetector({ customRules, ...(maxSteps && { maxSteps }) }).scan({
        path: 'src/a.ts',
        content,
      });

    expect(scan()).toMatchObject({ exhausted: false });
    expect(scan().detections.map(({ line }) => line)).toEqual([1, 52]);
    const limited = scan(100_000);
    expect(limited.exhausted).toBe(true);
    expect(limited.detections.map(({ line }) => line)).toEqual([1]);
    // Counted, not timed.
    expect(scan(100_000).detections.length).toBe(limited.detections.length);
  });

  it('shares a budget between inputs', () => {
    const acme = `acme_Q7wE9rT2yU4iO6pA8sD0fG1h`;
    const detector = createDetector({ customRules: [rule('acme', 'acme_([A-Za-z0-9]{24})')] });
    const scan = (sharedSteps: { remaining: number }, content: string) =>
      detector.scan({ path: 'src/a.ts', content, sharedSteps });
    const lines = `${'b'.repeat(100)}\n`.repeat(20);

    const shared = { remaining: 2500 };
    const first = scan(shared, `${acme}\n${lines}`);
    expect(first).toMatchObject({ exhausted: false, detections: [{ line: 1 }] });
    expect(shared.remaining).toBeLessThan(500);
    const second = scan(shared, `${lines}${acme}`);
    expect(second).toMatchObject({ exhausted: true, detections: [] });
    // Nothing is left, and built-in rules do not need any.
    const third = scan(shared, `${acme}\nkey = 'ghp_FAKE${'aB3dE6gH'.repeat(4)}'`);
    expect(third).toMatchObject({ exhausted: true, detections: [{ ruleId: 'github-token' }] });
  });

  it('keeps the worst custom rule within the program size', () => {
    const pattern = `(?:a|a){${Math.floor((MAX_CUSTOM_PROGRAM_SIZE - 1) / 4)}}`;
    expect(compileCustomRule({ id: 'x', pattern }).ok).toBe(true);
    expect(compileCustomRule({ id: 'x', pattern: `${pattern}aaaaaaaa` })).toEqual({
      ok: false,
      error: 'pattern-too-complex',
    });
  });
});
