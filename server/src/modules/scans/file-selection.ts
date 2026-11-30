import { classifySensitiveFile, pathSignals } from '@leakguard/detector';
import type { SourceFile } from '../github/content-source.js';

/** Longer paths do not fit into the database, see `FindingOccurrence`. */
export const MAX_PATH_LENGTH = 1024;

export interface SelectionLimits {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
}

const BINARY_EXTENSIONS = new Set(
  (
    'png jpg jpeg gif bmp ico webp avif tif tiff psd svgz mp3 mp4 m4a wav ogg flac avi mov mkv webm ' +
    'zip gz tgz bz2 xz 7z rar tar jar war ear class pyc pyo a so dll exe dylib lib pdb wasm bin ' +
    'iso dmg deb rpm apk nupkg pdf doc docx xls xlsx ppt pptx odt ods woff woff2 ttf otf eot ' +
    'db sqlite sqlite3 mdb parquet onnx pt pth h5 pkl npy npz'
  ).split(' '),
);

/** Whether a file can be scanned at all, judging by its path. */
export function isScannablePath(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1) : '';
  return path.length <= MAX_PATH_LENGTH && !BINARY_EXTENSIONS.has(extension);
}

/** 0 is scanned first: secret files, then configuration, other code, and finally tests. */
export function scanPriority(path: string): number {
  const { sensitivePath, testPath } = pathSignals(path);
  if (testPath === 1) {
    return 3;
  }
  if (classifySensitiveFile(path) !== null) {
    return 0;
  }
  return sensitivePath === 1 ? 1 : 2;
}

/**
 * Chooses the files to scan. Within the limits it takes the files greedily in the order of their
 * priority, so in a repository that is too large the likely places of secrets are still covered.
 */
export function selectFiles(
  files: readonly SourceFile[],
  isIgnored: (path: string) => boolean,
  limits: SelectionLimits,
): SourceFile[] {
  const candidates = files
    .filter(
      ({ path, size }) => size <= limits.maxFileBytes && isScannablePath(path) && !isIgnored(path),
    )
    .map((file) => ({ file, priority: scanPriority(file.path) }))
    // The sort is stable and GitHub orders trees by path, so the choice is reproducible.
    .toSorted((a, b) => a.priority - b.priority);

  const selected: SourceFile[] = [];
  let bytes = 0;
  for (const { file } of candidates) {
    if (selected.length >= limits.maxFiles) {
      break;
    }
    if (bytes + file.size <= limits.maxTotalBytes) {
      selected.push(file);
      bytes += file.size;
    }
  }
  return selected;
}
