import type { FindingLocation } from '@leakguard/shared';
import { describe, expect, it } from 'vitest';
import { commitUrl, findingUrl, repositoryUrl } from './github-urls';

describe('GitHub links', () => {
  it('keeps the slash between the owner and the name', () => {
    expect(repositoryUrl('octo/demo.js')).toBe('https://github.com/octo/demo.js');
  });

  it('encodes what could end the path or leave it', () => {
    expect(repositoryUrl('octo/a?b#c')).toBe('https://github.com/octo/a%3Fb%23c');
    expect(commitUrl('octo/demo', 'abc/../x')).toBe(
      'https://github.com/octo/demo/commit/abc%2F..%2Fx',
    );
  });
});

describe('findingUrl', () => {
  const location: FindingLocation = {
    source: 'head',
    commitSha: 'abc',
    path: 'src/a #1?.ts',
    startLine: 3,
    endLine: 3,
  };
  const file = 'https://github.com/octo/demo/blob/abc/src/a%20%231%3F.ts';

  it('leads to the line of a secret', () => {
    expect(findingUrl('secret', 'octo/demo', location)).toBe(`${file}?plain=1#L3`);
  });

  it('leads to several lines', () => {
    expect(findingUrl('secret', 'octo/demo', { ...location, endLine: 9 })).toBe(
      `${file}?plain=1#L3-L9`,
    );
  });

  it('leads to the whole committed file', () => {
    expect(findingUrl('committed_file', 'octo/demo', location)).toBe(file);
  });

  it('is absent for what .gitignore lacks', () => {
    expect(findingUrl('gitignore', 'octo/demo', location)).toBeNull();
  });
});
