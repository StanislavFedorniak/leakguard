import { expect, it } from 'vitest';
import { createHmacFingerprinter } from './hmac-fingerprinter.js';

it('is HMAC-SHA256 in hex (RFC 4231, test case 2)', () => {
  expect(createHmacFingerprinter('Jefe')('what do ya want for nothing?')).toBe(
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  );
});

it('depends on the pepper', () => {
  expect(createHmacFingerprinter('a')('x')).not.toBe(createHmacFingerprinter('b')('x'));
});
