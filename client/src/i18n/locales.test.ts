import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import uk from './locales/uk.json';

function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) {
    return [prefix];
  }
  return Object.entries(value).flatMap(([key, nested]) => keysOf(nested, `${prefix}.${key}`));
}

describe('locales', () => {
  it('have the same keys', () => {
    expect(keysOf(uk).toSorted()).toEqual(keysOf(en).toSorted());
  });
});
