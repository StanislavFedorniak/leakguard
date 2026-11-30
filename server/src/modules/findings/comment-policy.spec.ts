import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CommentPolicy } from './comment-policy.js';

const policy = new CommentPolicy();
/** Generated at run time, so the repository contains no token. */
const random = (length: number) => randomBytes(length).toString('hex').slice(0, length);

describe('CommentPolicy', () => {
  it.each([
    ['a token', `Revoked ghp_FAKE${random(32)} today`],
    ['an assignment', `it was DB_PASSWORD=${random(24)}`],
    ['a connection string', `see postgres://app:${random(20)}@db.internal:5432/app`],
    ['a secret on another line', `Rotated.\n\nOld key: ghp_FAKE${random(32)}\n`],
  ])('finds %s', (_, comment) => {
    expect(policy.containsSecret(comment)).toBe(true);
  });

  it.each([
    'Rotated the token and removed it from the history.',
    'Це тестовий ключ, його не використовують у production.',
    'Fixed in 3f2a9c1b7d4e5f60718293a4b5c6d7e8f9012345, see https://github.com/octo/demo/pull/7',
    'password: changeme is the documented default',
  ])('accepts %j', (comment) => {
    expect(policy.containsSecret(comment)).toBe(false);
  });

  it('refuses what cannot be scanned', () => {
    expect(policy.containsSecret('binary\0text')).toBe(true);
  });
});
