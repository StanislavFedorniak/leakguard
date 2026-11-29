import { describe, expect, it } from 'vitest';
import { BUILTIN_RULES } from '../src/rules/builtin.js';
import { scanText } from '../src/scanner.js';
import { ALNUM, FakeSecrets } from './helpers/fake-secrets.js';

const fake = new FakeSecrets(2026);
const pw = (): string => fake.random(ALNUM, 20);

/** A neutral source path: neither sensitive nor test. */
const PATH = 'src/settings.ts';

const ruleIdsIn = (content: string, path = PATH): string[] =>
  scanText({ path, content }).detections.map((d) => d.ruleId);

interface RuleCases {
  /** Scan path, for rules with a `pathPattern`. */
  readonly path?: string;
  readonly positive: readonly string[];
  readonly negative: readonly string[];
}

const CASES: Record<string, RuleCases> = {
  'github-token': {
    positive: [
      `const token = "${fake.githubToken()}";`,
      `GH=${fake.githubToken('ghs')}`,
      `auth: ${fake.githubFineGrainedToken()}`,
    ],
    negative: [
      'const prefix = "ghp_";',
      `ghp_${'x'.repeat(36)}`,
      `xghp_${fake.random(ALNUM, 36)}`,
      `ghp_${fake.random(ALNUM, 40)}`,
    ],
  },
  'aws-access-key-id': {
    positive: [`aws_access_key_id = ${fake.awsAccessKeyId()}`, `"${fake.awsAccessKeyId()}"`],
    negative: [
      // The key published in the AWS documentation.
      'aws_access_key_id = AKIAIOSFODNN7EXAMPLE',
      `akia${fake.random('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 16)}`,
      'AKIA1234',
    ],
  },
  'aws-secret-access-key': {
    positive: [
      `aws_secret_access_key = ${fake.awsSecretAccessKey()}`,
      `AWS_SECRET_KEY: "${fake.awsSecretAccessKey()}"`,
    ],
    negative: [
      `aws_secret_access_key = ${'a'.repeat(40)}`,
      'aws_secret_access_key = ${AWS_SECRET}',
    ],
  },
  'google-api-key': {
    positive: [`const key = "${fake.googleApiKey()}";`],
    negative: ['AIzaShort', `AIza${'x'.repeat(35)}`],
  },
  'stripe-live-key': {
    positive: [`STRIPE_KEY=${fake.stripeKey('live')}`],
    negative: ['sk_live_123', 'sk_live_************************'],
  },
  'stripe-test-key': {
    positive: [`stripe.setKey("${fake.stripeKey('test')}")`],
    negative: ['sk_test_abc'],
  },
  'slack-token': {
    positive: [`SLACK_BOT=${fake.slackToken()}`],
    negative: ['xoxb-123', 'xoxz-1234567890-abcdefghij'],
  },
  'slack-webhook-url': {
    positive: [`webhook: ${fake.slackWebhookUrl()}`],
    negative: ['https://hooks.slack.com/services/XXX/YYY/ZZZ'],
  },
  jwt: {
    positive: [`Authorization: Bearer ${fake.jwt()}`],
    negative: ['eyJhbGciOiJIUzI1NiJ9', 'eyJabc.eyJdef.ghi'],
  },
  'private-key': {
    positive: [fake.privateKeyBlock(), fake.privateKeyBlock('OPENSSH'), fake.privateKeyBlock('EC')],
    negative: [
      '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA\n-----END PUBLIC KEY-----',
      '-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----',
    ],
  },
  'postgres-uri': {
    positive: [
      `DATABASE_URL=postgres://app:${pw()}@db.internal:5432/app`,
      `url: "postgresql://admin:${pw()}@10.0.0.5/prod"`,
    ],
    negative: [
      'DATABASE_URL=postgres://localhost:5432/app',
      'postgres://user:${DB_PASSWORD}@db/app',
      'postgres://postgres:postgres@localhost/app',
    ],
  },
  'mysql-uri': {
    positive: [`mysql://app:${pw()}@db.internal:3306/shop`],
    negative: ['mysql://root:root@localhost/db', 'mysql://localhost/db'],
  },
  'mongodb-uri': {
    positive: [
      `MONGO=mongodb+srv://app:${pw()}@cluster0.mongodb.net/db`,
      `mongodb://app:${pw()}@mongo:27017`,
    ],
    negative: ['mongodb://localhost:27017', 'mongodb://user:<password>@cluster0.mongodb.net'],
  },
  'sqlserver-connection-string': {
    positive: [`"Default": "Server=db;Database=app;User Id=sa;Password=${pw()};"`],
    negative: [
      '"Default": "Server=db;Database=app;Integrated Security=true;"',
      'Server=db;Password=changeme;',
    ],
  },
  'redis-uri': {
    positive: [
      `REDIS_URL=redis://default:${pw()}@cache.internal:6379/0`,
      `"rediss://:${pw()}@cache.internal:6380"`,
    ],
    negative: ['redis://localhost:6379', 'redis://:${REDIS_PASSWORD}@cache:6379'],
  },
  'authorization-header': {
    positive: [
      `curl -H "Authorization: Bearer ${fake.random(ALNUM, 40)}" https://api.vendor.io`,
      `headers = { 'Authorization': 'Basic ${fake.random(ALNUM, 32)}' }`,
    ],
    negative: [
      'Authorization: Bearer <token>',
      "headers.set('Authorization', `Bearer ${token}`);",
      'Authorization: Bearer $DEPLOY_TOKEN_FROM_ENV',
      `Authorization: Bearer ${'a'.repeat(32)}`,
    ],
  },
  'sql-password': {
    positive: [
      `ALTER ROLE app WITH PASSWORD '${pw()}';`,
      `create role app with encrypted password '${pw()}'`,
    ],
    negative: ["ALTER ROLE app WITH PASSWORD 'changeme';", 'WITH PASSWORD :password'],
  },
  'credential-call': {
    positive: [
      `define('DB_PASSWORD', '${pw()}');`,
      `'password' => env('DB_PASSWORD', '${pw()}'),`,
      `define( "AUTH_KEY", "${pw()}" );`,
    ],
    negative: [
      "define('DB_NAME', 'wordpress');",
      "env('DB_PASSWORD', '')",
      `env('TOKEN_TTL', '${pw()}')`,
      "env('DB_PASSWORD', 'changeme')",
    ],
  },
  'cli-password': {
    positive: [`docker login -u bot -p ${pw()} registry.example.com`],
    negative: [
      'docker login -u bot -p $DOCKER_PASSWORD registry.example.com',
      'docker login -u bot --password-stdin registry.example.com',
      'docker run -p 8080:8080 app',
    ],
  },
  pgpass: {
    path: '.pgpass',
    positive: [`db.internal:5432:shop:app:${pw()}`, `*:*:*:app:${pw()}`],
    negative: [`# db.internal:5432:shop:app:${pw()}`, 'localhost:5432'],
  },
  'docker-auth': {
    path: '.docker/config.json',
    positive: [`{ "auth": "${fake.random(ALNUM, 42)}==" }`],
    negative: ['{ "auth": "" }', '{ "credsStore": "desktop" }'],
  },
  'key-file': {
    path: 'config/master.key',
    positive: [fake.hex(32)],
    negative: [fake.hex(40), `id ${fake.hex(32)}`],
  },
  'generic-secret-assignment': {
    positive: [
      `"api_key = \\"${pw()}\\"\\n",`,
      `"SigningKey": "${pw()}"`,
      `DB_PASSWORD=${pw()}`,
      `"clientSecret": "${pw()}"`,
      `api_key: ${pw()}`,
      `private_key := "${pw()}"`,
    ],
    negative: [
      'password = "changeme"',
      'const token = getToken();',
      'token: this.config.token',
      `password = "${'a'.repeat(12)}"`,
      'PASSWORD=${DB_PASSWORD}',
      'tokenType: "Bearer"',
      'JWT_SECRET: ${JWT_SECRET:?set JWT_SECRET}',
      'export function check(password: string): boolean {',
      'const PASSWORD_REGEX = /^(?=.*[A-Z])(?=.*\\d).{12,}$/;',
      "const TOKEN_LIFETIME = '15minutes';",
      'secretName: tls-certificate',
      "credentialsId: 'github-token'",
      "refreshTokenCookie = 'refresh_token'",
      `existingSecret: ${pw()}`,
      `password: ENC[AES256_GCM,data:${pw()}`,
      '"client = openai.OpenAI(api_key=openai_api_key)\\n"',
    ],
  },
};

describe('built-in rules', () => {
  it('have unique ids and valid confidence', () => {
    const ids = BUILTIN_RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of BUILTIN_RULES) {
      expect(rule.confidence).toBeGreaterThan(0);
      expect(rule.confidence).toBeLessThanOrEqual(1);
      for (const keyword of rule.keywords ?? []) {
        expect(keyword).toBe(keyword.toLowerCase());
      }
    }
  });

  it('every rule has test cases', () => {
    expect(Object.keys(CASES).toSorted()).toEqual(BUILTIN_RULES.map((rule) => rule.id).toSorted());
  });

  for (const [ruleId, { path, positive, negative }] of Object.entries(CASES)) {
    describe(ruleId, () => {
      it.each(positive.map((content, i) => [i, content]))('detects positive #%d', (_, content) => {
        expect(ruleIdsIn(content, path)).toContain(ruleId);
      });

      it.each(negative.map((content, i) => [i, content]))('ignores negative #%d', (_, content) => {
        expect(ruleIdsIn(content, path)).not.toContain(ruleId);
      });
    });
  }
});

describe('path-bound rules', () => {
  it.each(['pgpass', 'docker-auth', 'key-file'])('%s ignores other files', (ruleId) => {
    for (const content of CASES[ruleId]?.positive ?? []) {
      expect(ruleIdsIn(content, 'src/notes.txt')).not.toContain(ruleId);
    }
  });
});

describe('pathological lines', () => {
  it.each([
    ['name characters', 'secret'.repeat(680)],
    ['spaces', `docker login ${' '.repeat(4000)}`],
    ['backslashes', `password="${'\\'.repeat(4000)}`],
    ['colons', ':'.repeat(4096)],
    ['header', `authorization: bearer ${'a'.repeat(4000)}$`],
  ])('%s are matched in bounded time', (_, content) => {
    const started = performance.now();
    scanText({ path: '.pgpass', content: `${content}\n`.repeat(20) });
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe('typical non-secrets', () => {
  it.each([
    ['UUID', `request_id = "${fake.uuid()}"`],
    ['SHA-1', `commit = "${fake.hex(40)}"`],
    ['SHA-256', `"integrity": "sha256-${fake.hex(64)}"`],
    ['URL without credentials', 'API_URL=https://api.example.com/v1'],
    ['type annotation', 'password: string;'],
    ['env reference', 'const secret = process.env.JWT_SECRET;'],
  ])('%s produces no detections', (_, content) => {
    expect(ruleIdsIn(content)).toEqual([]);
  });
});
