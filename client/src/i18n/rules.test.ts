import { BUILTIN_RULES, type SensitiveFileKind } from '@leakguard/detector';
import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import uk from './locales/uk.json';

/** A record, so that a new kind fails the type check here. */
const FILE_KINDS: Record<SensitiveFileKind, true> = {
  'env-file': true,
  'private-key-file': true,
  'credentials-file': true,
  'terraform-state': true,
};

describe('names of rules', () => {
  it.each([
    ['uk', uk],
    ['en', en],
  ])('are complete in %s', (_language, { rules }) => {
    const files = Object.keys(FILE_KINDS).flatMap((kind) => [
      `committed-${kind}`,
      `gitignore-missing-${kind}`,
    ]);
    const expected = [...BUILTIN_RULES.map(({ id }) => id), ...files];

    expect(Object.keys(rules).toSorted()).toEqual(expected.toSorted());
  });
});
