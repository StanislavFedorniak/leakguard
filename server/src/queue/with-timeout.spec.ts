import { describe, expect, it } from 'vitest';
import { withTimeout } from './with-timeout.js';

describe('withTimeout', () => {
  it('waits for the result', async () => {
    await expect(withTimeout(Promise.resolve('added'))).resolves.toBeUndefined();
  });

  it('passes a failure on', async () => {
    await expect(withTimeout(Promise.reject(new Error('refused')))).rejects.toThrow('refused');
  });

  it('gives up when there is no answer', async () => {
    await expect(withTimeout(new Promise(() => {}))).rejects.toThrow('Timeout');
  });
});
