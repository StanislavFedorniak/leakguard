import { describe, expect, it } from 'vitest';
import { patternLiterals } from '../src/index.js';

describe('patternLiterals', () => {
  it.each([
    ['plain', 'plain'],
    [String.raw`db\.internal\/x`, 'db.internal/x'],
    ['acme_[A-Z]{24}', 'acme_\n\n'],
    [String.raw`[\]x]tail`, '\ntail'],
    ['a(?:b|c)d', 'a\n?:b\nc\nd'],
    [String.raw`key\s*=\d+`, 'key\n*=\n+'],
    ['x{2,}y{3}z{1,4}', 'x\ny\nz\n'],
    ['{not a count}', '{not a count}'],
    ['a+b.c', 'a+b.c'],
    ['[unclosed', '\n'],
    ['trailing\\', 'trailing'],
  ])('%s', (pattern, expected) => {
    expect(patternLiterals(pattern)).toBe(expected);
  });
});
