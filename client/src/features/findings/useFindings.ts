import type { ChangeFindingStatus, FindingDetails } from '@leakguard/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  changeFindingStatus,
  fetchFinding,
  fetchFindings,
  fetchOccurrences,
  fetchStatusChanges,
} from '@/api/findings';
import { ApiError } from '@/api/http';
import type { FindingFilters } from '@/lib/finding-filters';

const PAGE_SIZE = 20;
const SECTION_PAGE_SIZE = 10;

// Every key starts with "findings": a scan or a decision refreshes all of them at once.
export function useFindings(filters: FindingFilters) {
  return useQuery({
    queryKey: ['findings', 'list', filters],
    queryFn: ({ signal }) => fetchFindings(filters, PAGE_SIZE, signal),
    // The list does not blink while the next page is loaded.
    placeholderData: keepPreviousData,
  });
}

export function useFinding(id: string) {
  return useQuery({
    queryKey: ['findings', 'details', id],
    queryFn: ({ signal }) => fetchFinding(id, signal),
  });
}

export function useOccurrences(id: string, page: number) {
  const query = { page, limit: SECTION_PAGE_SIZE };
  return useQuery({
    queryKey: ['findings', 'occurrences', id, query],
    queryFn: ({ signal }) => fetchOccurrences(id, query, signal),
    // Only of this finding: the places of another one would appear under a wrong name.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === id ? previous : undefined,
  });
}

export function useStatusChanges(id: string, page: number) {
  const query = { page, limit: SECTION_PAGE_SIZE };
  return useQuery({
    queryKey: ['findings', 'status-changes', id, query],
    queryFn: ({ signal }) => fetchStatusChanges(id, query, signal),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === id ? previous : undefined,
  });
}

/** Nothing is shown before the server accepts it: another decision may have come first. */
export function useChangeStatus({ id, repositoryId }: FindingDetails) {
  const queryClient = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['findings'] }),
      // The risk and the number of open findings.
      queryClient.invalidateQueries({ queryKey: ['repository', repositoryId] }),
    ]);
  };
  return useMutation({
    mutationFn: (change: ChangeFindingStatus) => changeFindingStatus(id, change),
    onSuccess: refresh,
    onError: async (error) => {
      // What the page shows is out of date: another decision, or the access was removed.
      if (error instanceof ApiError && [404, 409].includes(error.status)) {
        await refresh();
      }
    },
  });
}
