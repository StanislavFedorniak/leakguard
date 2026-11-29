import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/http';
import { CURRENT_USER_KEY } from '@/features/auth/useAuth';

export function createQueryClient(retry: number | false = 1): QueryClient {
  const client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error) => {
        // The session has ended: protected pages send the user to the login page.
        if (error instanceof ApiError && error.status === 401) {
          client.setQueryData(CURRENT_USER_KEY, null);
        }
      },
    }),
    defaultOptions: { queries: { staleTime: 30_000, retry } },
  });
  return client;
}
