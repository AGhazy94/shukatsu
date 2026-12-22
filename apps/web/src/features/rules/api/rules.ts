import { apiRoutes } from "@shukatsu/shared";
import type { RuleChange, RulesVersion } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SaveOutcome } from "@/components/layouts/edit-section";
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

/** Writes one new rules version from the user in the app; a stale base reloads the rules and says so. */
export function useSaveRules(base: ToolInput<"save_rules">["base"]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: RuleChange[]): Promise<SaveOutcome> => {
      const outcome = await callTool("save_rules", {
        base,
        changes,
        userSaid: base.kind === "none" ? "Set in the app" : "Changed in the app",
      });
      if ("result" in outcome) return { ok: true, said: `Saved as rules version ${outcome.result.version}.` };
      if (outcome.error.code === "stale_rules_version")
        return {
          ok: false,
          problem:
            "Your rules changed somewhere else, perhaps in a chat with your AI. They are reloaded: check them and save again.",
        };
      return { ok: false, problem: outcome.error.message };
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.rules }),
  }).mutateAsync;
}

/** Where a rules section writes: the stored rules, or the first draft while there are none. */
export type RuleDoor = {
  write: (changes: RuleChange[]) => Promise<SaveOutcome>;
  /** Null once rules are stored. `answered`: the user has made this section's choice. */
  draft: { id: string; answered: boolean; onOpen: (open: boolean) => void } | null;
};

export function useStoredRulesDoor(version: RulesVersion): RuleDoor {
  const save = useSaveRules({ kind: "version", version });
  return {
    write: async (changes) => (changes.length ? save(changes) : { ok: true, said: null }),
    draft: null,
  };
}
