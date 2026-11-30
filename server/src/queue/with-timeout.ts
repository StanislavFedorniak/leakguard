import { setTimeout as delay } from 'node:timers/promises';

const ADD_TIMEOUT_MS = 1_000;

/** The BullMQ client waits for Redis forever, so a caller that cannot wait needs a limit. */
export async function withTimeout(adding: Promise<unknown>): Promise<void> {
  const timer = new AbortController();
  try {
    await Promise.race([adding, rejectLater(timer.signal)]);
  } finally {
    timer.abort();
  }
}

async function rejectLater(signal: AbortSignal): Promise<never> {
  await delay(ADD_TIMEOUT_MS, undefined, { ref: false, signal });
  throw new Error('Timeout');
}
