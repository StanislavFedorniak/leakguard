import { describe, expect, it } from 'vitest';
import { canTransition, FINDING_STATUSES } from './finding.js';

describe('canTransition', () => {
  const closed = FINDING_STATUSES.filter((status) => status !== 'open');

  it.each(closed)('allows closing as %s and reopening', (status) => {
    expect(canTransition('open', status)).toBe(true);
    expect(canTransition(status, 'open')).toBe(true);
  });

  it.each(FINDING_STATUSES)('rejects a transition from %s to itself', (status) => {
    expect(canTransition(status, status)).toBe(false);
  });

  it('rejects changing the reason without reopening', () => {
    for (const from of closed) {
      for (const to of closed) {
        expect(canTransition(from, to)).toBe(false);
      }
    }
  });
});
