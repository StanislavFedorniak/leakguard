import { describe, expect, it } from 'vitest';
import { findingRisk, repositoryRisk, riskFactors } from './risk.js';
import { SEVERITIES, type Severity } from './severity.js';

const BOOLEANS = [true, false];
const contexts = BOOLEANS.flatMap((isPrivate) =>
  BOOLEANS.map((onBranch) => ({ isPrivate, onBranch })),
);

function range(severity: Severity) {
  const risks = contexts.map((context) => findingRisk({ severity, ...context }));
  return { min: Math.min(...risks), max: Math.max(...risks) };
}

describe('findingRisk', () => {
  it('is the product of the factors', () => {
    const input = { severity: 'critical', isPrivate: true, onBranch: false } as const;
    expect(riskFactors(input)).toEqual({ impact: 0.9, visibility: 0.5, exposure: 0.8 });
    expect(findingRisk(input)).toBeCloseTo(0.36);
  });

  it('grows with the severity in the same context', () => {
    for (const context of contexts) {
      const risks = SEVERITIES.map((severity) => findingRisk({ severity, ...context }));
      for (let i = 1; i < risks.length; i++) {
        expect(risks[i]).toBeGreaterThan(risks[i - 1] ?? Infinity);
      }
    }
  });

  it('never lets the context skip a severity', () => {
    const pairs: [Severity, Severity][] = [
      ['critical', 'medium'],
      ['high', 'low'],
    ];
    for (const [higher, lower] of pairs) {
      expect(range(higher).min).toBeGreaterThan(range(lower).max);
    }
  });

  it('lets the context outweigh a neighbouring severity', () => {
    expect(range('high').max).toBeGreaterThan(range('critical').min);
  });
});

const groups = (...risks: number[]) => risks.map((risk) => ({ risk, count: 1 }));

describe('repositoryRisk', () => {
  it('is zero without findings and the risk itself for one', () => {
    expect(repositoryRisk([])).toBe(0);
    expect(repositoryRisk(groups(0.36))).toBeCloseTo(0.36);
  });

  it('grows with every finding and stays below 1', () => {
    expect(repositoryRisk(groups(0.9, 0.1))).toBeGreaterThan(repositoryRisk(groups(0.9)));
    expect(repositoryRisk(groups(0.9, 0.9, 0.9))).toBeLessThan(1);
  });

  it('counts every finding of a group', () => {
    expect(repositoryRisk([{ risk: 0.3, count: 3 }])).toBeCloseTo(
      repositoryRisk(groups(0.3, 0.3, 0.3)),
    );
  });

  it('does not depend on the order', () => {
    expect(repositoryRisk(groups(0.1, 0.6, 0.3))).toBeCloseTo(
      repositoryRisk(groups(0.3, 0.1, 0.6)),
    );
  });
});
