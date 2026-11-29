import type { InstallationList, Page, RepositorySummary } from '@leakguard/shared';
import { apiGet } from './http';

export type RepositoryQuery = {
  page: number;
  limit: number;
  installationId?: string;
  search?: string;
};

export function fetchInstallations(signal?: AbortSignal): Promise<InstallationList> {
  return apiGet('/installations', signal);
}

export function fetchRepositories(
  { page, limit, installationId, search }: RepositoryQuery,
  signal?: AbortSignal,
): Promise<Page<RepositorySummary>> {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (installationId) {
    params.set('installationId', installationId);
  }
  if (search) {
    params.set('search', search);
  }
  return apiGet(`/repositories?${params.toString()}`, signal);
}
