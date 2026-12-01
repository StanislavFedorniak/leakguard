import {
  FINDING_KINDS,
  FINDING_SORTS,
  FINDING_STATUSES,
  type FindingKind,
  type FindingSort,
  type FindingStatus,
  SEVERITIES,
  type Severity,
} from '@leakguard/shared';
import { parsePage } from './page-param';

export const FINDING_PLACES = ['branch', 'history'] as const;
export const STATUS_FILTERS = ['all', ...FINDING_STATUSES] as const;

/** An empty string or list does not limit the findings. */
export type FindingFilters = {
  page: number;
  repositoryId: string;
  status: FindingStatus | 'all';
  severities: readonly Severity[];
  kind: FindingKind | '';
  place: (typeof FINDING_PLACES)[number] | '';
  sort: FindingSort;
};

export const DEFAULT_FINDING_FILTERS: FindingFilters = {
  page: 1,
  repositoryId: '',
  // What still needs a decision.
  status: 'open',
  severities: [],
  kind: '',
  place: '',
  sort: 'risk',
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The value, if it is one of the allowed ones. */
export function oneOf<T extends string, D>(
  allowed: readonly T[],
  value: string | null,
  fallback: D,
): T | D {
  return allowed.find((item) => item === value) ?? fallback;
}

/** Reads the filters from the URL. Anyone can edit it, so invalid values fall back to defaults. */
export function parseFindingFilters(params: URLSearchParams): FindingFilters {
  const repositoryId = params.get('repository') ?? '';
  const severities = params.getAll('severity');
  return {
    page: parsePage(params),
    repositoryId: UUID.test(repositoryId) ? repositoryId : '',
    status: oneOf(STATUS_FILTERS, params.get('status'), DEFAULT_FINDING_FILTERS.status),
    // In one order and without repetitions, so that equal filters share one cached answer.
    severities: SEVERITIES.filter((severity) => severities.includes(severity)),
    kind: oneOf(FINDING_KINDS, params.get('kind'), ''),
    place: oneOf(FINDING_PLACES, params.get('place'), ''),
    sort: oneOf(FINDING_SORTS, params.get('sort'), DEFAULT_FINDING_FILTERS.sort),
  };
}

/** Defaults are left out, so that the same view always has the same URL. */
export function toFindingParams(filters: FindingFilters): URLSearchParams {
  const params = new URLSearchParams();
  const set = (name: string, value: string, byDefault: string) => {
    if (value !== byDefault) {
      params.set(name, value);
    }
  };
  set('repository', filters.repositoryId, '');
  set('status', filters.status, DEFAULT_FINDING_FILTERS.status);
  for (const severity of filters.severities) {
    params.append('severity', severity);
  }
  set('kind', filters.kind, '');
  set('place', filters.place, '');
  set('sort', filters.sort, DEFAULT_FINDING_FILTERS.sort);
  set('page', String(filters.page), '1');
  return params;
}

/** A change of any filter returns to the first page: the old page number has no meaning there. */
export function changeFindingFilters(
  current: FindingFilters,
  change: Partial<FindingFilters>,
): FindingFilters {
  return { ...current, page: 1, ...change };
}

/** Adds the severity or removes it. */
export function toggleSeverity(severities: readonly Severity[], severity: Severity): Severity[] {
  return SEVERITIES.filter((item) => (item === severity) !== severities.includes(item));
}

/** True when fewer findings are shown than all that need a decision, or other ones. */
export function isNarrowed(filters: FindingFilters): boolean {
  const { page, sort } = DEFAULT_FINDING_FILTERS;
  return toFindingParams({ ...filters, page, sort }).size > 0;
}

/** Address of the list with these filters. */
export function findingsPath(change: Partial<FindingFilters>): string {
  const query = toFindingParams({ ...DEFAULT_FINDING_FILTERS, ...change }).toString();
  return query === '' ? '/findings' : `/findings?${query}`;
}
