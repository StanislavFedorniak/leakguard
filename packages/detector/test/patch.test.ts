import { describe, expect, it } from 'vitest';
import { parsePatch, scanPatch } from '../src/patch.js';
import { createDetector } from '../src/scanner.js';
import { ALNUM, FakeSecrets } from './helpers/fake-secrets.js';

const fake = new FakeSecrets(77);
const detector = createDetector();

function scan(patch: string, path = 'src/app.ts') {
  return scanPatch(detector, path, parsePatch(patch)).detections;
}

describe('parsePatch', () => {
  it('keeps the new side with its line numbers', () => {
    const patch = parsePatch(
      ['@@ -10,3 +20,3 @@ function a() {', ' one', '-two', '+TWO', ' three'].join('\n'),
    );

    expect(patch.content).toBe('one\nTWO\nthree');
    expect(patch.lineNumbers).toEqual([20, 21, 22]);
    expect(patch.added).toEqual([false, true, false]);
    expect(patch.addedLines).toBe(1);
  });

  it('separates hunks', () => {
    const patch = parsePatch('@@ -1 +1 @@\n-a\n+b\n@@ -9,0 +9,1 @@\n+c');

    expect(patch.content).toBe('b\n\nc');
    expect(patch.lineNumbers).toEqual([1, 0, 9]);
  });

  it('does not take content for markers', () => {
    const patch = parsePatch(
      '@@ -0,0 +1,3 @@\n++++ b/file\n+@@ -1 +1 @@\n+\n\\ No newline at end of file',
    );

    expect(patch.content).toBe('+++ b/file\n@@ -1 +1 @@\n');
    expect(patch.lineNumbers).toEqual([1, 2, 3]);
    expect(patch.addedLines).toBe(3);
  });

  it('keeps carriage returns', () => {
    expect(parsePatch('@@ -0,0 +1,2 @@\n+a\r\n+b\r').content).toBe('a\r\nb\r');
  });

  it('returns nothing for a text without hunks', () => {
    expect(parsePatch('').addedLines).toBe(0);
    expect(parsePatch('+added before a hunk').content).toBe('');
  });
});

describe('scanPatch', () => {
  it('finds a secret on an added line at its position in the file', () => {
    const token = fake.githubToken();
    const found = scan(`@@ -40,2 +40,3 @@\n const a = 1;\n+const t = '${token}';\n const b = 2;`);

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ line: 41, column: 12, endLine: 41, endColumn: 52 });
  });

  it('ignores secrets on unchanged and removed lines', () => {
    const patch = [
      '@@ -1,2 +1,2 @@',
      ` const a = '${fake.githubToken()}';`,
      `-const b = '${fake.githubToken()}';`,
      '+const b = 1;',
    ].join('\n');

    expect(scan(patch)).toEqual([]);
  });

  it('uses unchanged lines as context of a multi-line secret', () => {
    const body = [fake.random(ALNUM, 64), fake.random(ALNUM, 64)];
    const kind = 'RSA PRIVATE KEY';
    const patch = [
      '@@ -1,2 +1,4 @@',
      ` -----BEGIN ${kind}-----`,
      ...body.map((line) => `+${line}`),
      ` -----END ${kind}-----`,
    ].join('\n');

    expect(scan(patch, 'deploy.txt')).toMatchObject([{ category: 'private-key', line: 2 }]);
  });

  it('does not join lines of different hunks into one secret', () => {
    const kind = 'RSA PRIVATE KEY';
    const patch = [
      '@@ -0,0 +1,2 @@',
      `+-----BEGIN ${kind}-----`,
      `+${fake.random(ALNUM, 64)}`,
      '@@ -80,0 +90,2 @@',
      `+${fake.random(ALNUM, 64)}`,
      `+-----END ${kind}-----`,
    ].join('\n');

    expect(scan(patch, 'deploy.txt').filter((item) => item.category === 'private-key')).toEqual([]);
  });

  it('reports why a file was skipped', () => {
    const patch = parsePatch(`@@ -0,0 +1 @@\n+${fake.githubToken()}`);

    expect(scanPatch(detector, 'node_modules/a.js', patch)).toEqual({
      detections: [],
      skipped: 'ignored-path',
      exhausted: false,
    });
  });
});
