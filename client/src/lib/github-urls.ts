import type { FindingKind, FindingLocation } from '@leakguard/shared';

const GITHUB = 'https://github.com';

/** Encodes every segment, so `#` or `?` in a file name cannot end the path. */
function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function repositoryUrl(fullName: string): string {
  return `${GITHUB}/${encodePath(fullName)}`;
}

export function commitUrl(fullName: string, sha: string): string {
  return `${repositoryUrl(fullName)}/commit/${encodeURIComponent(sha)}`;
}

/**
 * The file as it was in the commit, at the lines of the secret. Null for a `.gitignore` problem:
 * what is missing has no place, and the file itself may not exist.
 */
export function findingUrl(
  kind: FindingKind,
  fullName: string,
  { commitSha, path, startLine, endLine }: FindingLocation,
): string | null {
  if (kind === 'gitignore') {
    return null;
  }
  const file = `${repositoryUrl(fullName)}/blob/${encodeURIComponent(commitSha)}/${encodePath(path)}`;
  if (kind === 'committed_file') {
    return file;
  }
  const lines = endLine > startLine ? `L${startLine}-L${endLine}` : `L${startLine}`;
  // Without `plain` GitHub renders Markdown and ignores the lines.
  return `${file}?plain=1#${lines}`;
}
