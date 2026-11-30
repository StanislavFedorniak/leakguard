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
