import { describe, expect, it } from 'vitest';
import { NodeEnv, validateApiEnv, validateEnv } from './env.validation.js';

const validEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/leakguard',
  REDIS_URL: 'redis://:pass@localhost:6379',
};

const validApiEnv = {
  ...validEnv,
  APP_URL: 'http://localhost:5173',
  GITHUB_APP_CLIENT_ID: 'fake-client-id',
  GITHUB_APP_CLIENT_SECRET: 'fake-client-secret',
  JWT_SECRET: 'fake-jwt-secret-'.repeat(3),
};

function validateShortSecret() {
  return validateApiEnv({ ...validApiEnv, JWT_SECRET: 'short-fake' });
}

describe('validateEnv', () => {
  it('needs no API secrets, so the worker can run without them', () => {
    expect(validateEnv(validEnv).NODE_ENV).toBe(NodeEnv.Development);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({ REDIS_URL: validEnv.REDIS_URL })).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-redis REDIS_URL', () => {
    expect(() => validateEnv({ ...validEnv, REDIS_URL: 'http://localhost' })).toThrow(/REDIS_URL/);
  });

  it('does not leak variable values in error messages', () => {
    const secretUrl = 'mysql://user:super-secret@localhost/db';

    expect(() => validateEnv({ ...validEnv, DATABASE_URL: secretUrl })).toThrow(
      expect.not.stringContaining('super-secret'),
    );
  });
});

describe('validateApiEnv', () => {
  it('applies defaults and converts types', () => {
    const env = validateApiEnv({ ...validApiEnv, PORT: '4000', TRUSTED_PROXY_HOPS: '1' });

    expect(env.PORT).toBe(4000);
    expect(env.TRUSTED_PROXY_HOPS).toBe(1);
  });

  it.each(['APP_URL', 'GITHUB_APP_CLIENT_ID', 'GITHUB_APP_CLIENT_SECRET', 'JWT_SECRET'])(
    'requires %s',
    (name) => {
      expect(() => validateApiEnv({ ...validApiEnv, [name]: undefined })).toThrow(name);
    },
  );

  it('rejects a short JWT_SECRET without printing it', () => {
    expect(validateShortSecret).toThrow(/JWT_SECRET/);
    expect(validateShortSecret).toThrow(expect.not.stringContaining('short-fake'));
  });

  it.each(['http://localhost:5173/', 'https://example.com/app', 'example.com', 'ftp://host'])(
    'rejects APP_URL %s, which is not an origin',
    (url) => {
      expect(() => validateApiEnv({ ...validApiEnv, APP_URL: url })).toThrow(/APP_URL/);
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
