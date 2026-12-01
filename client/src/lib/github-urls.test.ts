import { describe, expect, it } from 'vitest';
import { commitUrl, repositoryUrl } from './github-urls';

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
