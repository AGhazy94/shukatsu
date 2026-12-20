import { apiRoutes } from "@shukatsu/shared";
import type { RuleChange, RulesVersion } from "@shukatsu/shared/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callTool, request } from "@/lib/api-client";
import { queryKeys } from "@/lib/queries";

const HISTORY_KEY = [...queryKeys.rules, "history"] as const;

/** Every rules version, newest first. */
export function useRulesHistory() {
  return useQuery({
    queryKey: HISTORY_KEY,
    queryFn: () => request(apiRoutes.rulesHistory),
    select: (data) => data.versions,
  });
}

export type SaveOutcome = { ok: true; version: RulesVersion } | { ok: false; problem: string };

/** Writes one new rules version from the user in the app; a stale base reloads the rules and says so. */
export function useSaveRules() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ base, changes }: { base: RulesVersion; changes: RuleChange[] }): Promise<SaveOutcome> => {
      const outcome = await callTool("save_rules", {
        base: { kind: "version", version: base },
        changes,
        userSaid: "Changed in the app",
      });
      if ("result" in outcome) return { ok: true, version: outcome.result.version };
      if (outcome.error.code === "stale_rules_version")
        return {
          ok: false,
          problem:
            "Your rules changed somewhere else, perhaps in a chat with your AI. They are reloaded: check them and save again.",
        };
      return { ok: false, problem: outcome.error.message };
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.rules }),
  });
}
