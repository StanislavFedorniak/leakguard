/**
 * Labeled corpus for calibrating the scoring model.
 *
 * Corpus files are templates: every secret is written as a placeholder and is
 * generated at load time by a seeded PRNG, so the repository never contains a
 * literal token (GitHub push protection, gitleaks and LeakGuard itself stay quiet).
 *
 *   <<secret:KIND:SEVERITY>>  a labeled positive with its expected severity
 *   <<value:KIND>>            a generated non-secret value (UUID, SHA, ...) or a
 *                             decoy in a secret-like format that must NOT be reported
 *
 * The manifest maps each template to the virtual repository path it is scanned
 * under (`.env`, `src/config.ts`, ...), because path context is part of the model.
 */
import type { Severity } from '@leakguard/shared';
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { ALNUM, FakeSecrets } from '../test/helpers/fake-secrets.js';

export const SEVERITIES: readonly Severity[] = ['low', 'medium', 'high', 'critical'];

export const isSeverity = (value: unknown): value is Severity =>
  SEVERITIES.some((severity) => severity === value);

/** A labeled secret inside a materialized file, `[start, end)` in characters. */
export interface LabeledSecret {
  readonly kind: string;
  readonly severity: Severity;
  readonly start: number;
  readonly end: number;
  /** 1-based lines of the first and the last character. */
  readonly startLine: number;
  readonly endLine: number;
}

export interface CorpusFile {
  /** Template file name relative to `files/`. */
  readonly template: string;
  /** Virtual repository path used for scanning. */
  readonly path: string;
  readonly description: string;
  readonly content: string;
  readonly positives: readonly LabeledSecret[];
}

export interface ManifestEntry {
  readonly template: string;
  readonly path: string;
  readonly description: string;
}

type Generator = (fake: FakeSecrets) => string;

const BASE64 = `${ALNUM}+/`;

/** Generators available to `<<secret:...>>` and `<<value:...>>` placeholders. */
export const GENERATORS: Readonly<Record<string, Generator>> = {
  'github-pat': (f) => f.githubToken('ghp'),
  'github-oauth': (f) => f.githubToken('gho'),
  'github-app': (f) => f.githubToken('ghs'),
  'github-fine-grained': (f) => f.githubFineGrainedToken(),
  'aws-access-key-id': (f) => f.awsAccessKeyId(),
  'aws-secret-access-key': (f) => f.awsSecretAccessKey(),
  'google-api-key': (f) => f.googleApiKey(),
  'stripe-live': (f) => f.stripeKey('live'),
  'stripe-test': (f) => f.stripeKey('test'),
  'slack-token': (f) => f.slackToken(),
  'slack-webhook': (f) => f.slackWebhookUrl(),
  jwt: (f) => f.jwt(),
  'rsa-private-key': (f) => f.privateKeyBlock('RSA'),
  'ec-private-key': (f) => f.privateKeyBlock('EC'),
  'openssh-private-key': (f) => f.privateKeyBlock('OPENSSH'),
  password: (f) => f.password(20),
  'password-short': (f) => f.random(ALNUM, 12),
  alnum32: (f) => f.random(ALNUM, 32),
  alnum40: (f) => f.random(ALNUM, 40),
  hex32: (f) => f.hex(32),
  base64: (f) => `${f.random(BASE64, 42)}==`,
  // Non-secret values that look random.
  uuid: (f) => f.uuid(),
  sha1: (f) => f.hex(40),
  sha256: (f) => f.hex(64),
  integrity: (f) => `sha512-${f.random(BASE64, 86)}==`,
  // Placeholders in token formats. Even an all-x key in a valid format trips GitHub
  // push protection, so these are assembled at load time like every other token.
  'stripe-live-placeholder': () => ['sk', 'live', 'x'.repeat(24)].join('_'),
  'stripe-test-placeholder': () => ['sk', 'test', 'x'.repeat(24)].join('_'),
  'github-pat-placeholder': () => ['ghp', 'x'.repeat(36)].join('_'),
  'aws-secret-placeholder': () => 'x'.repeat(40),
  // The access key id published in the AWS documentation.
  'aws-example-key': () => ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join(''),
};

const PLACEHOLDER = /<<(secret|value):([a-z0-9-]+)(?::([a-z]+))?>>/g;

/** 32-bit FNV-1a: a stable per-file seed, so adding a file does not change the others. */
export function seedFor(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function lineAt(content: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
    }
  }
  return line;
}

/** Replaces placeholders with generated values and records the labeled spans. */
export function materialize(
  template: string,
  seed: number,
): { content: string; positives: LabeledSecret[] } {
  const fake = new FakeSecrets(seed);
  const spans: { kind: string; severity: Severity; start: number; end: number }[] = [];
  let content = '';
  let last = 0;
  for (const match of template.matchAll(PLACEHOLDER)) {
    const [whole, role, kind = '', severity] = match;
    const generate = GENERATORS[kind];
    if (!generate) {
      throw new Error(`Unknown generator "${kind}" in ${whole}`);
    }
    content += template.slice(last, match.index);
    const value = generate(fake);
    if (role === 'secret') {
      if (!isSeverity(severity)) {
        throw new Error(`Placeholder ${whole} needs a severity: ${SEVERITIES.join(', ')}`);
      }
      spans.push({
        kind,
        severity,
        start: content.length,
        end: content.length + value.length,
      });
    } else if (severity !== undefined) {
      throw new Error(`Value placeholder ${whole} must not have a severity`);
    }
    content += value;
    last = match.index + whole.length;
  }
  content += template.slice(last);
  const positives = spans.map((span) => ({
    ...span,
    startLine: lineAt(content, span.start),
    endLine: lineAt(content, span.end - 1),
  }));
  return { content, positives };
}

function isManifestEntry(item: unknown): item is ManifestEntry {
  return (
    typeof item === 'object' &&
    item !== null &&
    'template' in item &&
    typeof item.template === 'string' &&
    'path' in item &&
    typeof item.path === 'string' &&
    'description' in item &&
    typeof item.description === 'string'
  );
}

function parseManifest(raw: unknown): ManifestEntry[] {
  if (typeof raw !== 'object' || raw === null || !('files' in raw) || !Array.isArray(raw.files)) {
    throw new Error('manifest.json must be an object with a "files" array');
  }
  const entries: ManifestEntry[] = [];
  const paths = new Set<string>();
  for (const entry of raw.files as unknown[]) {
    if (!isManifestEntry(entry)) {
      throw new Error(`Invalid manifest entry: ${JSON.stringify(entry)}`);
    }
    // Virtual paths must be unique: the corpus is materialized as one directory tree.
    if (paths.has(entry.path)) {
      throw new Error(`Duplicate virtual path in manifest: ${entry.path}`);
    }
    paths.add(entry.path);
    entries.push({ template: entry.template, path: entry.path, description: entry.description });
  }
  return entries;
}

/**
 * Root of the detector package. The calibration code runs from source under Vitest
 * (`calibration/`) and compiled by the CLI (`dist-calibration/calibration/`).
 */
export const PACKAGE_ROOT = ((): string => {
  const parent = dirname(import.meta.dirname);
  return basename(parent) === 'dist-calibration' ? dirname(parent) : parent;
})();

export const CORPUS_DIR = join(PACKAGE_ROOT, 'test', 'corpus');
/** Measured only: never used for rules, heuristics or the grid search. */
export const HOLDOUT_DIR = join(PACKAGE_ROOT, 'test', 'corpus-holdout');

/** Loads and materializes the whole corpus. Deterministic for a given `seed`. */
export function loadCorpus(dir = CORPUS_DIR, seed = 0): CorpusFile[] {
  const manifest = parseManifest(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')));
  return manifest.map((entry) => {
    const template = readFileSync(join(dir, 'files', entry.template), 'utf8').replaceAll(
      '\r\n',
      '\n',
    );
    const { content, positives } = materialize(template, (seedFor(entry.template) ^ seed) >>> 0);
    return { ...entry, content, positives };
  });
}
