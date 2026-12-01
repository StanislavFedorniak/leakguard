import type { Page, ScanSummary } from '@leakguard/shared';
import { apiGet, apiPost } from './http';

export function fetchScans(
  repositoryId: string,
  { page, limit }: { page: number; limit: number },
  signal?: AbortSignal,
): Promise<Page<ScanSummary>> {
  const id = encodeURIComponent(repositoryId);
  return apiGet(`/repositories/${id}/scans?page=${page}&limit=${limit}`, signal);
}

export function fetchScan(id: string, signal?: AbortSignal): Promise<ScanSummary> {
  return apiGet(`/scans/${encodeURIComponent(id)}`, signal);
}

export function startScan(repositoryId: string): Promise<ScanSummary> {
  return apiPost(`/repositories/${encodeURIComponent(repositoryId)}/scans`);
}
