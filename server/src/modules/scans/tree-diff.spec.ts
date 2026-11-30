import { describe, expect, it } from 'vitest';
import type { SourceFile } from '../github/content-source.js';
import { changedFiles } from './tree-diff.js';

const tree = (files: Record<string, string>): SourceFile[] =>
  Object.entries(files).map(([path, blobSha]) => ({ path, blobSha, size: 1 }));

const changed = (base: Record<string, string>, head: Record<string, string>) =>
  changedFiles(tree(base), tree(head)).map(({ path }) => path);

describe('changedFiles', () => {
  it.each<[string, Record<string, string>, Record<string, string>, string[]]>([
    ['nothing', { a: '1' }, { a: '1' }, []],
    ['added', { a: '1' }, { a: '1', b: '2' }, ['b']],
    ['modified', { a: '1', b: '2' }, { a: '1', b: '3' }, ['b']],
    ['removed', { a: '1', b: '2' }, { a: '1' }, []],
    ['renamed', { a: '1' }, { b: '1' }, ['b']],
    ['copied', { a: '1' }, { a: '1', b: '1' }, ['b']],
    ['swapped', { a: '1', b: '2' }, { a: '2', b: '1' }, ['a', 'b']],
    ['emptied', { a: '1' }, {}, []],
    ['the first commit', {}, { a: '1' }, ['a']],
    [
      'names of object properties',
      {},
      { constructor: '1', valueOf: '2' },
      ['constructor', 'valueOf'],
    ],
  ])('%s', (_case, base, head, expected) => {
    expect(changed(base, head)).toEqual(expected);
  });
});
