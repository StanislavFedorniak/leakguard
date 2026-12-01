import type { ScanSummary } from '@leakguard/shared';
import { describe, expect, it } from 'vitest';
import { activeScanIds, pollDelay, pollInterval } from './poll-delay';

const CREATED = '2026-11-30T10:00:00.000Z';
const at = (seconds: number) => Date.parse(CREATED) + seconds * 1000;
const scan = (status: ScanSummary['status'], createdAt = CREATED) =>
  ({ status, createdAt }) as ScanSummary;
const named = (id: string, status: ScanSummary['status']) => ({ ...scan(status), id });

describe('pollDelay', () => {
  it.each([
    [0, 2],
    [10, 2],
    [20, 4],
    [75, 15],
    [3600, 15],
    // The clock of the browser is behind the server's.
    [-600, 2],
  ])('asks about a scan that is %i s old again after %i s', (age, delay) => {
    expect(pollDelay(CREATED, at(age))).toBe(delay * 1000);
  });

  it('notices the end at most max(2 s, a fifth of the age) late', () => {
    for (let age = 0; age <= 600; age += 7) {
      expect(pollDelay(CREATED, at(age))).toBeLessThanOrEqual(Math.max(2000, age * 200));
    }
  });
});

describe('activeScanIds', () => {
  it('believes the answer that says a scan has ended, whichever comes first', () => {
    const answers = [named('a', 'running'), named('a', 'completed')];
    expect(activeScanIds(answers)).toEqual([]);
    expect(activeScanIds(answers.toReversed())).toEqual([]);
  });

  it('names every active scan once', () => {
    const scans = [named('a', 'running'), null, named('b', 'queued'), named('a', 'running')];
    expect(activeScanIds([...scans, undefined, named('c', 'failed')])).toEqual(['a', 'b']);
  });
});

describe('pollInterval', () => {
  it('stops when nothing is queued or running', () => {
    expect(pollInterval([])).toBe(false);
    expect(pollInterval([null, undefined, scan('completed'), scan('failed')])).toBe(false);
  });

  it('follows the youngest of the active scans', () => {
    const young = scan('queued', new Date(at(60)).toISOString());
    expect(pollInterval([scan('running'), young, scan('completed')], at(80))).toBe(4000);
  });
});
