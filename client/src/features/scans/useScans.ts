import type { ScanSummary } from '@leakguard/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { ApiError } from '@/api/http';
import { fetchScan, fetchScans, startScan } from '@/api/scans';
import { activeScanIds, pollInterval } from '@/lib/poll-delay';

const PAGE_SIZE = 10;

export function useScans(repositoryId: string, page: number) {
  const query = { page, limit: PAGE_SIZE };
  return useQuery({
    queryKey: ['scans', repositoryId, query],
    queryFn: ({ signal }) => fetchScans(repositoryId, query, signal),
    // Only of this repository: the scans of another one would appear under a wrong name.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === repositoryId ? previous : undefined,
    refetchInterval: ({ state }) => pollInterval(state.data?.items ?? []),
  });
}

export function useScan(id: string) {
  return useQuery({
    queryKey: ['scan', id],
    queryFn: ({ signal }) => fetchScan(id, signal),
    refetchInterval: ({ state }) => pollInterval([state.data]),
  });
}

/** Everything a scan of the repository changes. */
function useRefreshResults(repositoryId: string | undefined) {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['repository', repositoryId] }),
      queryClient.invalidateQueries({ queryKey: ['scans', repositoryId] }),
      queryClient.invalidateQueries({ queryKey: ['findings'] }),
    ]);
  }, [queryClient, repositoryId]);
}

/**
 * Refreshes the results as soon as any answer reports the end of a scan. Each query asks at its own
 * pace, and the repository knows only its latest full scan, while a push scan changes the risk too.
 */
export function useRefreshWhenDone(
  repositoryId: string | undefined,
  scans: readonly (ScanSummary | null | undefined)[],
) {
  const refresh = useRefreshResults(repositoryId);
  const previous = useRef<readonly string[]>([]);
  // A string, so that the effect runs when the ids change and not on every render.
  const active = activeScanIds(scans).join(' ');

  useEffect(() => {
    const current = active === '' ? [] : active.split(' ');
    if (previous.current.some((id) => !current.includes(id))) {
      void refresh();
    }
    previous.current = current;
  }, [active, refresh]);
}

export function useStartScan(repositoryId: string) {
  const refresh = useRefreshResults(repositoryId);
  return useMutation({
    mutationFn: () => startScan(repositoryId),
    onSuccess: refresh,
    onError: async (error) => {
      // What the page shows is out of date: another scan has started, or the role has changed.
      if (error instanceof ApiError && [403, 404, 409].includes(error.status)) {
        await refresh();
      }
    },
  });
}
