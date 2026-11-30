import { describe, expect, it } from 'vitest';
import { isScannablePath, MAX_PATH_LENGTH, scanPriority, selectFiles } from './file-selection.js';

const limits = { maxFiles: 100, maxFileBytes: 1000, maxTotalBytes: 10_000 };
const file = (path: string, size = 10) => ({ path, blobSha: path, size });

function select(files: ReturnType<typeof file>[], overrides: Partial<typeof limits> = {}) {
  return selectFiles(files, (path) => path.startsWith('ignored/'), { ...limits, ...overrides }).map(
    ({ path }) => path,
  );
}

describe('isScannablePath', () => {
  it.each(['a.ts', 'Makefile', '.env', 'dir.png/readme', '.zip'])('accepts %s', (path) => {
    expect(isScannablePath(path)).toBe(true);
  });

  it.each(['a.png', 'dir/B.JPG', 'app.tar.gz', 'x'.repeat(MAX_PATH_LENGTH + 1)])(
    'rejects %s',
    (path) => {
      expect(isScannablePath(path)).toBe(false);
    },
  );
});

describe('scanPriority', () => {
  it('orders secrets, configuration, code and tests', () => {
    const paths = ['prod/.env', 'config/app.yml', 'src/app.ts', 'test/.env'];

    expect(paths.map(scanPriority)).toEqual([0, 1, 2, 3]);
  });
});

describe('selectFiles', () => {
  it('takes the most sensitive files and keeps the order within a priority', () => {
    const files = [file('a.ts'), file('b.ts'), file('test/c.ts'), file('z.pem')];

    expect(select(files)).toEqual(['z.pem', 'a.ts', 'b.ts', 'test/c.ts']);
    expect(select(files, { maxFiles: 2 })).toEqual(['z.pem', 'a.ts']);
  });

  it('leaves out ignored, binary and too large files', () => {
    const files = [file('ignored/a.ts'), file('a.png'), file('big.ts', 1001), file('ok.ts', 1000)];

    expect(select(files)).toEqual(['ok.ts']);
  });

  it('skips a file that does not fit and goes on with smaller ones', () => {
    const files = [file('a.ts', 60), file('b.ts', 60), file('c.ts', 40)];

    expect(select(files, { maxTotalBytes: 100 })).toEqual(['a.ts', 'c.ts']);
  });
});
