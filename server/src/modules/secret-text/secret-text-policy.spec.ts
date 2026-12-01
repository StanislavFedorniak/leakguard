import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SecretTextPolicy } from './secret-text-policy.js';

const policy = new SecretTextPolicy();
/** Generated at run time, so the repository contains no token. */
const random = (length: number) => randomBytes(length).toString('hex').slice(0, length);

describe('SecretTextPolicy', () => {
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

  describe('of patterns', () => {
    it.each([
      String.raw`acme_([A-Za-z0-9]{24,40})`,
      String.raw`api_key\s*[:=]\s*["']([A-Za-z0-9]{32,64})["']`,
      String.raw`password\s*=\s*"([^"]{8,})"`,
      String.raw`postgres:\/\/[^:]+:([^@]+)@db\.internal`,
      'ghp_[A-Za-z0-9]{36}',
    ])('accepts %j', (pattern) => {
      expect(policy.patternContainsSecret(pattern)).toBe(false);
    });

    it.each([
      ['a token', `ghp_FAKE${random(32)}`],
      ['a token in a group', `key=(ghp_FAKE${random(32)}|[a-z]+)`],
      ['an escaped connection string', `postgres:\\/\\/app:${random(20)}@db\\.internal:5432`],
    ])('finds %s', (_, pattern) => {
      expect(policy.patternContainsSecret(pattern)).toBe(true);
    });
  });
});
