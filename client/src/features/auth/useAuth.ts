import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchCurrentUser, logout } from '@/api/auth';

export const CURRENT_USER_KEY = ['auth', 'me'];

/** `data`: the user, null for a guest, undefined while it is not known. */
export function useCurrentUser() {
  return useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: ({ signal }) => fetchCurrentUser(signal),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: logout,
    onSuccess: async () => {
      // A request that started before the logout must not bring the old user back.
      await queryClient.cancelQueries();
      // Data of the previous user must not stay in memory for the next one.
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'auth' });
      queryClient.setQueryData(CURRENT_USER_KEY, null);
    },
  });
}
