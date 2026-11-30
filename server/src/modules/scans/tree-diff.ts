import type { SourceFile } from '../github/content-source.js';

/**
 * The files of `head` that `base` does not have with the same path and content. A renamed file
 * counts as changed, because the path affects the result. O(|base| + |head|).
 */
export function changedFiles(
  base: readonly SourceFile[],
  head: readonly SourceFile[],
): SourceFile[] {
  const known = new Map(base.map(({ path, blobSha }) => [path, blobSha]));
  return head.filter(({ path, blobSha }) => known.get(path) !== blobSha);
}
