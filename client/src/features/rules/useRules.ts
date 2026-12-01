import type { AddIgnorePath, RuleSettings, SaveCustomRule } from '@leakguard/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import {
  addIgnorePath,
  deleteCustomRule,
  deleteIgnorePath,
  fetchRules,
  saveCustomRule,
  setBuiltinRule,
  startRescans,
} from '@/api/rules';

const SCAN_POLL_MS = 10_000;

export function useRules(installationId: string) {
  return useQuery({
    queryKey: ['rules', installationId],
    queryFn: ({ signal }) => fetchRules(installationId, signal),
    refetchInterval: ({ state }) =>
      state.data && state.data.outdated.scanning > 0 ? SCAN_POLL_MS : false,
  });
}

/** A change is shown only after the server accepts it. A refusal means the page is out of date. */
function useRulesMutation<Variables>(
  installationId: string,
  mutationFn: (variables: Variables) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['rules', installationId] }),
  });
}

export function useSetBuiltinRule(installationId: string) {
  return useRulesMutation(installationId, ({ id, enabled }: { id: string; enabled: boolean }) =>
    setBuiltinRule(installationId, id, enabled),
  );
}

export function useSaveCustomRule(installationId: string) {
  const queryClient = useQueryClient();
  return useRulesMutation(
    installationId,
    async ({ id, rule }: { id: string | null; rule: SaveCustomRule }) => {
      const saved = await saveCustomRule(installationId, id, rule);
      // Findings show the name.
      void queryClient.invalidateQueries({ queryKey: ['findings'] });
      return saved;
    },
  );
}

export function useDeleteCustomRule(installationId: string) {
  return useRulesMutation(installationId, (id: string) => deleteCustomRule(installationId, id));
}

export function useAddIgnorePath(installationId: string) {
  return useRulesMutation(installationId, (path: AddIgnorePath) =>
    addIgnorePath(installationId, path),
  );
}

export function useDeleteIgnorePath(installationId: string) {
  return useRulesMutation(installationId, (id: string) => deleteIgnorePath(installationId, id));
}

/** Everything a scan changes, of any repository. */
const SCAN_RESULTS = ['repository', 'scans', 'findings'];

export function useStartRescans(installationId: string) {
  const queryClient = useQueryClient();
  return useRulesMutation(installationId, async () => {
    await startRescans(installationId);
    await Promise.all(
      SCAN_RESULTS.map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
    );
  });
}

/** Other pages show the results of the rescans as soon as one has ended. */
export function useRefreshAfterRescan({ total }: RuleSettings['outdated']) {
  const queryClient = useQueryClient();
  const previous = useRef(total);

  useEffect(() => {
    if (total < previous.current) {
      for (const key of SCAN_RESULTS) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    }
    previous.current = total;
  }, [queryClient, total]);
}
