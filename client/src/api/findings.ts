import type {
  ChangeFindingStatus,
  FindingDetails,
  FindingOccurrenceItem,
  FindingStatusChangeItem,
  FindingSummary,
  Page,
} from '@leakguard/shared';
import type { FindingFilters } from '@/lib/finding-filters';
import { apiGet, apiPost } from './http';

type PageQuery = { page: number; limit: number };

export function fetchFindings(
  filters: FindingFilters,
  limit: number,
  signal?: AbortSignal,
): Promise<Page<FindingSummary>> {
  const { page, repositoryId, status, severities, kind, place, sort } = filters;
  const params = new URLSearchParams({ page: String(page), limit: String(limit), sort });
  if (repositoryId) {
    params.set('repositoryId', repositoryId);
  }
  if (status !== 'all') {
    params.set('status', status);
  }
  for (const severity of severities) {
    params.append('severity', severity);
  }
  if (kind) {
    params.set('kind', kind);
  }
  if (place) {
    params.set('onBranch', String(place === 'branch'));
  }
  return apiGet(`/findings?${params.toString()}`, signal);
}

function findingPath(id: string): string {
  return `/findings/${encodeURIComponent(id)}`;
}

export function fetchFinding(id: string, signal?: AbortSignal): Promise<FindingDetails> {
  return apiGet(findingPath(id), signal);
}

export function fetchOccurrences(
  id: string,
  { page, limit }: PageQuery,
  signal?: AbortSignal,
): Promise<Page<FindingOccurrenceItem>> {
  return apiGet(`${findingPath(id)}/occurrences?page=${page}&limit=${limit}`, signal);
}

export function fetchStatusChanges(
  id: string,
  { page, limit }: PageQuery,
  signal?: AbortSignal,
): Promise<Page<FindingStatusChangeItem>> {
  return apiGet(`${findingPath(id)}/status-changes?page=${page}&limit=${limit}`, signal);
}

export function changeFindingStatus(
  id: string,
  change: ChangeFindingStatus,
): Promise<FindingStatusChangeItem> {
  return apiPost(`${findingPath(id)}/status-changes`, change);
}
