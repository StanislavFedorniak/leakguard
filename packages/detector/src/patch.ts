import type { Detector } from './scanner.js';
import type { StepBudget } from './regex/pike-vm.js';
import type { Detection, SkipReason } from './types.js';

/**
 * Scanning of diffs. Only lines a commit adds are its responsibility, but a secret may need its
 * context: a PEM body follows its header, so unchanged lines around the added ones are kept.
 */

/** The new side of a unified diff. Index `i` of the arrays is line `i + 1` of `content`. */
export interface ParsedPatch {
  readonly content: string;
  /** Line numbers in the new version of the file; 0 for the separator between hunks. */
  readonly lineNumbers: readonly number[];
  readonly added: readonly boolean[];
  /** Compare with the number GitHub reports: a difference means the patch is cut. */
  readonly addedLines: number;
}

export interface PatchScanResult {
  /** Lines and columns refer to the new version of the file, offsets to the parsed content. */
  readonly detections: Detection[];
  readonly skipped: SkipReason | null;
  /** See `ScanResult`. */
  readonly exhausted: boolean;
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Parses the hunks of one file. Anything before the first hunk header is ignored. */
export function parsePatch(patch: string): ParsedPatch {
  const lines: string[] = [];
  const lineNumbers: number[] = [];
  const added: boolean[] = [];
  let addedLines = 0;
  /** Next line number of the new version, or null before the first hunk. */
  let next: number | null = null;

  for (const line of patch.split('\n')) {
    const header = HUNK_HEADER.exec(line);
    if (header) {
      if (next !== null) {
        lines.push('');
        lineNumbers.push(0);
        added.push(false);
      }
      next = Number(header[1]);
      continue;
    }
    const isAdded = line.startsWith('+');
    // Removed lines and the marker "\ No newline at end of file" are not in the new version.
    if (next === null || (!isAdded && !line.startsWith(' '))) {
      continue;
    }
    lines.push(line.slice(1));
    lineNumbers.push(next);
    added.push(isAdded);
    addedLines += isAdded ? 1 : 0;
    next++;
  }
  return { content: lines.join('\n'), lineNumbers, added, addedLines };
}

/**
 * Moves a detection to the line numbers of the file. Returns null when it touches no added line,
 * or when it spans two hunks: the lines between them are unknown, so it is not a real secret.
 */
function relocate(detection: Detection, patch: ParsedPatch): Detection | null {
  const first = detection.line - 1;
  const last = detection.endLine - 1;
  const line = patch.lineNumbers[first] ?? 0;
  const endLine = patch.lineNumbers[last] ?? 0;
  if (line === 0 || endLine - line !== last - first) {
    return null;
  }
  return patch.added.slice(first, last + 1).includes(true) ? { ...detection, line, endLine } : null;
}

/** Scans the added lines of a patch. */
export function scanPatch(
  detector: Detector,
  path: string,
  patch: ParsedPatch,
  sharedSteps?: StepBudget,
): PatchScanResult {
  const { detections, skipped, exhausted } = detector.scan({
    path,
    content: patch.content,
    ...(sharedSteps && { sharedSteps }),
  });
  return {
    detections: detections
      .map((detection) => relocate(detection, patch))
      .filter((detection) => detection !== null),
    skipped,
    exhausted,
  };
}
