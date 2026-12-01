import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/http';
import { CURRENT_USER_KEY } from '@/features/auth/useAuth';

/** Asking again does not change an answer like "not found". */
function isRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}

export function createQueryClient(retries = 1): QueryClient {
  const onError = (error: unknown) => {
    // The session has ended: protected pages send the user to the login page.
    if (error instanceof ApiError && error.status === 401) {
      client.setQueryData(CURRENT_USER_KEY, null);
    }
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failures, error) => failures < retries && !isRefusal(error),
      },
    },
  });
  return client;
}
