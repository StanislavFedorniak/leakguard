import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchInstallations, fetchRepositories } from '@/api/repositories';
import type { RepositoryFilters } from '@/lib/repository-filters';

const PAGE_SIZE = 20;
/** The limit of the API. */
const MAX_OPTIONS = 100;
const SYNC_POLL_MS = 3_000;
/** Afterwards the page stops asking: the worker is probably not running. */
const MAX_POLLS = 10;

export function useInstallations() {
  return useQuery({
    queryKey: ['installations'],
    queryFn: ({ signal }) => fetchInstallations(signal),
    // The worker determines the role shortly after the sign-in.
    refetchInterval: ({ state }) =>
      state.dataUpdateCount < MAX_POLLS && state.data?.items.some(({ syncing }) => syncing)
        ? SYNC_POLL_MS
        : false,
  });
}

export function useRepositories({ page, installationId, search }: RepositoryFilters) {
  const query = { page, limit: PAGE_SIZE, installationId, search };
  return useQuery({
    queryKey: ['repositories', query],
    queryFn: ({ signal }) => fetchRepositories(query, signal),
    // The list does not blink while the next page is loaded.
    placeholderData: keepPreviousData,
  });
}

/** The first repositories of an installation by name, to choose from. */
export function useRepositoryOptions(installationId: string) {
  const query = { page: 1, limit: MAX_OPTIONS, installationId };
  return useQuery({
    queryKey: ['repositories', query],
    queryFn: ({ signal }) => fetchRepositories(query, signal),
  });
}
