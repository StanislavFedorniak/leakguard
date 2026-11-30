import type { BlobRef } from './content-source.js';

/** GitHub gives up on a request after 10 seconds, so a batch is limited in count and in size. */
export const MAX_BATCH_BLOBS = 50;
export const MAX_BATCH_BYTES = 2 * 1024 * 1024;

/**
 * Splits blobs into batches in the given order. A blob is requested once, however many paths have
 * it. A blob of unknown size counts as the largest allowed one.
 */
export function createBlobBatches(blobs: readonly BlobRef[], maxBytes: number): BlobRef[][] {
  const batches: BlobRef[][] = [];
  const seen = new Set<string>();
  let current: BlobRef[] = [];
  let bytes = 0;
  for (const blob of blobs) {
    if (seen.has(blob.sha)) {
      continue;
    }
    seen.add(blob.sha);
    const size = blob.size ?? maxBytes;
    const isFull = current.length >= MAX_BATCH_BLOBS || bytes + size > MAX_BATCH_BYTES;
    if (current.length > 0 && isFull) {
      batches.push(current);
      current = [];
      bytes = 0;
    }
    current.push(blob);
    bytes += size;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}
