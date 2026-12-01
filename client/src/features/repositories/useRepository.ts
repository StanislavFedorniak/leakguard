import { useQuery } from '@tanstack/react-query';
import { fetchRepository } from '@/api/repositories';
import { pollInterval } from '@/lib/poll-delay';

export function useRepository(id: string | undefined) {
  return useQuery({
    queryKey: ['repository', id],
    queryFn: ({ signal }) => fetchRepository(id ?? '', signal),
    enabled: id !== undefined,
    refetchInterval: ({ state }) => pollInterval([state.data?.lastScan]),
  });
}
