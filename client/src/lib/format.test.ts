import { describe, expect, it } from 'vitest';
import { formatDuration, formatRisk } from './format';

describe('formatDuration', () => {
  it.each([
    [-5, '0 sec'],
    [1_840, '1.8 sec'],
    [12_400, '12 sec'],
    [59_900, '1 min'],
    [61_000, '1 min 1 sec'],
    [300_000, '5 min'],
  ])('formats %i ms', (ms, text) => {
    expect(formatDuration(ms, 'en')).toBe(text);
  });

  it('follows the language', () => {
    expect(formatDuration(1_840, 'uk')).toBe('1,8 с');
  });
});

describe('formatRisk', () => {
  it.each([
    [0, '0'],
    [0.04, '4'],
    [0.29, '29'],
    [0.9, '90'],
  ])('puts %d on the scale of 100', (risk, text) => {
    expect(formatRisk(risk, 'en')).toBe(text);
  });
});
