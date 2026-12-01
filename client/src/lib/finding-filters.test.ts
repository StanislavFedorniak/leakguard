import { describe, expect, it } from 'vitest';
import {
  changeFindingFilters,
  DEFAULT_FINDING_FILTERS,
  type FindingFilters,
  findingsPath,
  isNarrowed,
  parseFindingFilters,
  toFindingParams,
  toggleSeverity,
} from './finding-filters';

const REPOSITORY_ID = '0b8f7a52-3d1e-4c55-9a53-1f6f2f0c9a11';

const ALL: FindingFilters = {
  page: 3,
  repositoryId: REPOSITORY_ID,
  status: 'ignored',
  severities: ['high', 'critical'],
  kind: 'secret',
  place: 'history',
  sort: 'newest',
};

describe('parseFindingFilters', () => {
  it('shows open findings by risk by default', () => {
    expect(parseFindingFilters(new URLSearchParams())).toEqual(DEFAULT_FINDING_FILTERS);
  });

  it('falls back to defaults for invalid values', () => {
    const params = new URLSearchParams(
      'page=0&repository=r1&status=new&severity=huge&kind=x&place=x&sort=x',
    );

    expect(parseFindingFilters(params)).toEqual(DEFAULT_FINDING_FILTERS);
  });

  it('brings severities to one order without repetitions', () => {
    const params = new URLSearchParams('severity=critical&severity=low&severity=critical');

    expect(parseFindingFilters(params).severities).toEqual(['low', 'critical']);
  });
});

describe('toFindingParams', () => {
  it.each([ALL, DEFAULT_FINDING_FILTERS, { ...ALL, status: 'all' as const }])(
    'is the inverse of parseFindingFilters',
    (filters) => {
      expect(parseFindingFilters(toFindingParams(filters))).toEqual(filters);
    },
  );

  it('leaves defaults out', () => {
    expect(toFindingParams(DEFAULT_FINDING_FILTERS).toString()).toBe('');
  });
});

describe('changeFindingFilters', () => {
  it('returns to the first page when a filter changes', () => {
    expect(changeFindingFilters(ALL, { kind: '' })).toEqual({ ...ALL, page: 1, kind: '' });
  });

  it('changes the page alone', () => {
    expect(changeFindingFilters(ALL, { page: 4 })).toEqual({ ...ALL, page: 4 });
  });
});

describe('toggleSeverity', () => {
  it('adds and removes', () => {
    expect(toggleSeverity(['critical'], 'low')).toEqual(['low', 'critical']);
    expect(toggleSeverity(['low', 'critical'], 'low')).toEqual(['critical']);
  });
});

describe('isNarrowed', () => {
  it('ignores the page and the order', () => {
    expect(isNarrowed({ ...DEFAULT_FINDING_FILTERS, page: 2, sort: 'newest' })).toBe(false);
  });

  it.each([{ status: 'all' }, { severities: ['low'] }, { repositoryId: REPOSITORY_ID }] as const)(
    'notices %j',
    (change) => {
      expect(isNarrowed({ ...DEFAULT_FINDING_FILTERS, ...change })).toBe(true);
    },
  );
});

describe('findingsPath', () => {
  it('builds the address of the list', () => {
    expect(findingsPath({})).toBe('/findings');
    expect(findingsPath({ repositoryId: REPOSITORY_ID, severities: ['high'] })).toBe(
      `/findings?repository=${REPOSITORY_ID}&severity=high`,
    );
  });
});
