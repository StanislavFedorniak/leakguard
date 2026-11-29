import { SEVERITIES } from '@leakguard/shared';
import { describe, expect, it } from 'vitest';
import { groupDetections, severityRank } from '../src/findings.js';
import { createLocalFingerprinter } from '../src/fingerprint.js';
import { compileCustomRule } from '../src/rules/custom.js';
import { createDetector, scanText } from '../src/scanner.js';
import {
  credentialClassOfName,
  locationClassOf,
  SEVERITY_MATRIX,
  severityOf,
} from '../src/severity.js';
import { ALNUM, FakeSecrets } from './helpers/fake-secrets.js';

const fake = new FakeSecrets(808);

describe('severity matrix', () => {
  it.each([
    ['broad', 'secrets', 'critical'],
    ['broad', 'code', 'high'],
    ['broad', 'test', 'low'],
    ['limited', 'secrets', 'high'],
    ['limited', 'code', 'medium'],
    ['limited', 'test', 'low'],
    ['test-mode', 'secrets', 'medium'],
    ['test-mode', 'code', 'medium'],
    ['test-mode', 'test', 'low'],
  ] as const)('%s × %s → %s', (credential, location, severity) => {
    expect(severityOf(credential, location)).toBe(severity);
  });

  it('is monotone: a wider credential or a worse place never lowers severity', () => {
    const classes = ['test-mode', 'limited', 'broad'] as const;
    const places = ['test', 'code', 'secrets'] as const;
    for (const [i, c] of classes.entries()) {
      for (const [j, p] of places.entries()) {
        const rank = severityRank(SEVERITY_MATRIX[c][p]);
        expect(SEVERITIES[rank]).toBeDefined();
        for (const c2 of classes.slice(i)) {
          for (const p2 of places.slice(j)) {
            expect(severityRank(SEVERITY_MATRIX[c2][p2])).toBeGreaterThanOrEqual(rank);
          }
        }
      }
    }
  });
});

describe('credentialClassOfName', () => {
  it.each([
    'DB_PASSWORD',
    'clientSecret',
    'SigningKey',
    'AUTH_KEY',
    'private_key',
    'encryption-key',
  ])('%s is broad', (name) => {
    expect(credentialClassOfName(name)).toBe('broad');
  });

  it.each(['MAPS_API_KEY', 'sonarToken', 'WEBHOOK_SECRET', ''])('%j is limited', (name) => {
    expect(credentialClassOfName(name)).toBe('limited');
  });
});

describe('locationClassOf', () => {
  it('prefers the test location', () => {
    expect(locationClassOf({ sensitivePath: 1, testPath: 1 })).toBe('test');
    expect(locationClassOf({ sensitivePath: 1, testPath: 0 })).toBe('secrets');
    expect(locationClassOf({ sensitivePath: 0, testPath: 0 })).toBe('code');
  });
});

/** Severity of a custom-rule match in ordinary source code. */
const severityWith = (credentialClass?: 'broad') => {
  const compiled = compileCustomRule({
    id: 'custom-1',
    pattern: 'acme-([A-Za-z0-9]{20})',
    confidence: 1,
    ...(credentialClass ? { credentialClass } : {}),
  });
  if (!compiled.ok) {
    throw new Error(compiled.error);
  }
  return createDetector({ customRules: [compiled.rule] }).scan({
    path: 'src/a.ts',
    content: `acme-${fake.random(ALNUM, 20)}`,
  }).detections[0]?.severity;
};

describe('severity of detections', () => {
  it('depends on the place, not on the score', () => {
    const content = `key = "${fake.githubToken()}"`;
    const at = (path: string) => scanText({ path, content }).detections[0];
    expect(at('.env')).toMatchObject({
      severity: 'critical',
      credentialClass: 'broad',
      location: 'secrets',
    });
    expect(at('src/a.ts')).toMatchObject({ severity: 'high', location: 'code' });
    expect(at('test/a.ts')).toMatchObject({ severity: 'low', location: 'test' });
    // The scores barely differ, the severities do.
    expect((at('src/a.ts')?.score ?? 0) - (at('test/a.ts')?.score ?? 0)).toBeLessThan(0.1);
  });

  it('uses the variable name for generic assignments', () => {
    const value = fake.random(ALNUM, 24);
    const severity = (name: string) =>
      scanText({ path: 'src/a.ts', content: `${name} = "${value}"` }).detections[0]?.severity;
    expect(severity('DB_PASSWORD')).toBe('high');
    expect(severity('VENDOR_API_KEY')).toBe('medium');
  });

  it('lets custom rules choose a credential class', () => {
    expect(severityWith()).toBe('medium');
    expect(severityWith('broad')).toBe('high');
  });

  it('gives a finding the worst severity of its occurrences, whatever the scores', () => {
    const content = `TOKEN=${fake.githubToken()}`;
    const located = ['src/a.ts', 'test/a.ts', '.env'].flatMap((path) =>
      scanText({ path, content }).detections.map((detection) => ({
        path,
        // The test copy gets the highest score on purpose.
        detection: path === 'test/a.ts' ? { ...detection, score: 1 } : { ...detection, score: 0.6 },
      })),
    );
    const [finding] = groupDetections(located, { fingerprinter: createLocalFingerprinter() });
    expect(finding).toMatchObject({ severity: 'critical', score: 0.6 });
    expect(finding?.occurrences).toHaveLength(3);
  });
});
