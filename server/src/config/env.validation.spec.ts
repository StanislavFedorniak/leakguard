import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodePrivateKey, NodeEnv, validateApiEnv, validateWorkerEnv } from './env.validation.js';

const validEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/leakguard',
  REDIS_URL: 'redis://:pass@localhost:6379',
};

/** Generated for this run, so no key is stored in the repository. */
const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs1',
  format: 'pem',
});

const validWorkerEnv = {
  ...validEnv,
  GITHUB_APP_CLIENT_ID: 'fake-client-id',
  GITHUB_APP_PRIVATE_KEY: Buffer.from(pem).toString('base64'),
  FINGERPRINT_PEPPER: 'fake-pepper-'.repeat(3),
};

const validApiEnv = {
  ...validEnv,
  APP_URL: 'http://localhost:5173',
  GITHUB_APP_CLIENT_ID: 'fake-client-id',
  GITHUB_APP_CLIENT_SECRET: 'fake-client-secret',
  GITHUB_APP_SLUG: 'fake-app',
  GITHUB_WEBHOOK_SECRET: 'fake-webhook-secret-'.repeat(2),
  JWT_SECRET: 'fake-jwt-secret-'.repeat(3),
};

const withEnv = (overrides: object) => () => validateWorkerEnv({ ...validWorkerEnv, ...overrides });

describe('validateWorkerEnv', () => {
  it('needs no API secrets, so the worker can run without them', () => {
    expect(validateWorkerEnv(validWorkerEnv).NODE_ENV).toBe(NodeEnv.Development);
  });

  it('rejects a short pepper and impossible scan limits, and has default limits', () => {
    expect(withEnv({ FINGERPRINT_PEPPER: 'short' })).toThrow(/FINGERPRINT_PEPPER/);
    expect(withEnv({ FINGERPRINT_PEPPER: undefined })).toThrow(/FINGERPRINT_PEPPER/);
    expect(withEnv({ SCAN_MAX_FILES: '0' })).toThrow(/SCAN_MAX_FILES/);
    expect(withEnv({ SCAN_MAX_FILES: '7' })().SCAN_MAX_FILES).toBe(7);
    expect(withEnv({})().SCAN_MAX_COMMITS).toBe(100);
    expect(withEnv({})().SCAN_PUSH_DELAY_MS).toBe(5000);
    expect(withEnv({ SCAN_PUSH_DELAY_MS: '-1' })).toThrow(/SCAN_PUSH_DELAY_MS/);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateWorkerEnv({ ...validWorkerEnv, DATABASE_URL: undefined })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejects a non-redis REDIS_URL', () => {
    expect(() => validateWorkerEnv({ ...validWorkerEnv, REDIS_URL: 'http://localhost' })).toThrow(
      /REDIS_URL/,
    );
  });

  it('does not leak variable values in error messages', () => {
    const secretUrl = 'mysql://user:super-secret@localhost/db';

    expect(() => validateWorkerEnv({ ...validWorkerEnv, DATABASE_URL: secretUrl })).toThrow(
      expect.not.stringContaining('super-secret'),
    );
  });
});

const withKey = (key: string | undefined) => () =>
  validateWorkerEnv({ ...validWorkerEnv, GITHUB_APP_PRIVATE_KEY: key });

describe('GITHUB_APP_PRIVATE_KEY', () => {
  it('is decoded to the original PEM', () => {
    expect(decodePrivateKey(validWorkerEnv.GITHUB_APP_PRIVATE_KEY)).toBe(pem);
  });

  it('is required by the worker and not by the API', () => {
    expect(withKey(undefined)).toThrow(/GITHUB_APP_PRIVATE_KEY/);
    expect(validateApiEnv(validApiEnv)).not.toHaveProperty('GITHUB_APP_PRIVATE_KEY');
  });

  it.each(['not-a-key-fake', Buffer.from('-----BEGIN fake').toString('base64')])(
    'is rejected when malformed, without printing it',
    (key) => {
      expect(withKey(key)).toThrow(/RSA private key/);
      expect(withKey(key)).toThrow(expect.not.stringContaining(key));
    },
  );

  it('must be an RSA key', () => {
    const ec = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' });

    expect(withKey(Buffer.from(ec).toString('base64'))).toThrow(/RSA private key/);
  });
});

describe('validateApiEnv', () => {
  it('applies defaults and converts types', () => {
    const env = validateApiEnv({ ...validApiEnv, PORT: '4000', TRUSTED_PROXY_HOPS: '1' });

    expect(env.PORT).toBe(4000);
    expect(env.TRUSTED_PROXY_HOPS).toBe(1);
  });

  it.each([
    'APP_URL',
    'GITHUB_APP_CLIENT_ID',
    'GITHUB_APP_CLIENT_SECRET',
    'GITHUB_APP_SLUG',
    'GITHUB_WEBHOOK_SECRET',
    'JWT_SECRET',
  ])('requires %s', (name) => {
    expect(() => validateApiEnv({ ...validApiEnv, [name]: undefined })).toThrow(name);
  });

  it.each(['JWT_SECRET', 'GITHUB_WEBHOOK_SECRET'])(
    'rejects a short %s without printing it',
    (name) => {
      const validate = () => validateApiEnv({ ...validApiEnv, [name]: 'short-fake' });

      expect(validate).toThrow(name);
      expect(validate).toThrow(expect.not.stringContaining('short-fake'));
    },
  );

  it.each(['http://localhost:5173/', 'https://example.com/app', 'example.com', 'ftp://host'])(
    'rejects APP_URL %s, which is not an origin',
    (url) => {
      expect(() => validateApiEnv({ ...validApiEnv, APP_URL: url })).toThrow(/APP_URL/);
    },
  );

  it.each(['../evil', 'a b', 'https://github.com/apps/x', '-x'])(
    'rejects GITHUB_APP_SLUG %s',
    (slug) => {
      expect(() => validateApiEnv({ ...validApiEnv, GITHUB_APP_SLUG: slug })).toThrow(
        /GITHUB_APP_SLUG/,
      );
    },
  );

  it('requires https in production', () => {
    const production = { ...validApiEnv, NODE_ENV: 'production' };

    expect(() => validateApiEnv(production)).toThrow(/https/);
    expect(validateApiEnv({ ...production, APP_URL: 'https://example.com' }).APP_URL).toBe(
      'https://example.com',
    );
  });
});
