import { createHmac, timingSafeEqual } from 'node:crypto';

const SIGNATURE = /^sha256=([0-9a-f]{64})$/;

/** Checks `X-Hub-Signature-256` over the exact bytes of the body, in constant time. */
export function isSignatureValid(
  body: Buffer,
  header: string | undefined,
  secret: string,
): boolean {
  const received = SIGNATURE.exec(header ?? '')?.[1];
  if (!received) {
    return false;
  }
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(Buffer.from(received, 'hex'), expected);
}
