import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isSignatureValid } from './webhook-signature.js';

/** The example from the documentation of GitHub. */
const SECRET = "It's a Secret to Everybody";
const BODY = Buffer.from('Hello, World!');
const DIGEST = '757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17';

describe('isSignatureValid', () => {
  it('accepts the example of GitHub', () => {
    expect(isSignatureValid(BODY, `sha256=${DIGEST}`, SECRET)).toBe(true);
  });

  it('covers bytes, not text: an invalid UTF-8 sequence counts as it is', () => {
    const body = Buffer.from([0x22, 0xff, 0xfe, 0x22]);
    const digest = createHmac('sha256', SECRET).update(body).digest('hex');
    const replaced = Buffer.from(body.toString('utf8'));

    expect(isSignatureValid(body, `sha256=${digest}`, SECRET)).toBe(true);
    expect(isSignatureValid(replaced, `sha256=${digest}`, SECRET)).toBe(false);
  });

  it('rejects another secret and a changed body', () => {
    expect(isSignatureValid(BODY, `sha256=${DIGEST}`, `${SECRET}!`)).toBe(false);
    expect(isSignatureValid(Buffer.from('Hello, World?'), `sha256=${DIGEST}`, SECRET)).toBe(false);
  });

  it.each([
    ['a missing header', undefined],
    ['an empty header', ''],
    ['no prefix', DIGEST],
    ['another algorithm', `sha1=${DIGEST}`],
    ['a changed digit', `sha256=0${DIGEST.slice(1)}`],
    ['upper case', `sha256=${DIGEST.toUpperCase()}`],
    ['a short digest', `sha256=${DIGEST.slice(0, -2)}`],
    ['a long digest', `sha256=${DIGEST}00`],
    ['characters that are not hex', `sha256=${'z'.repeat(64)}`],
    ['two signatures', `sha256=${DIGEST}, sha256=${DIGEST}`],
  ])('rejects %s', (_case, header) => {
    expect(isSignatureValid(BODY, header, SECRET)).toBe(false);
  });
});
