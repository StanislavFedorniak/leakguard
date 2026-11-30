import { createHmac } from 'node:crypto';
import type { Fingerprinter } from '@leakguard/detector';

/** HMAC-SHA256 in hex. Without the key a short secret cannot be found by trying all of them. */
export function createHmacFingerprinter(pepper: string): Fingerprinter {
  return (value) => createHmac('sha256', pepper).update(value, 'utf8').digest('hex');
}
