import type { ProfileSection } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callTool } from "@/lib/api-client";
import { queryKeys, ToolFailure } from "@/lib/queries";

const PROFILE_KEY = [...queryKeys.profile, "onboarding"] as const;

/** The two sections the app proposes from a CV, with the revision a save must name. */
export function useOnboardingProfile() {
  return useQuery({
    queryKey: PROFILE_KEY,
    queryFn: async () => {
      const outcome = await callTool("get_profile", { parts: ["identity", "skills", "gaps"] });
      if ("error" in outcome) throw new ToolFailure(outcome.error);
      const { revision, parts } = outcome.result;
      const identity = parts.find((p) => p.part === "identity");
      const skills = parts.find((p) => p.part === "skills");
      const gaps = parts.find((p) => p.part === "gaps");
      if (identity?.part !== "identity" || skills?.part !== "skills" || gaps?.part !== "gaps")
        throw new Error("get_profile left out a part");
      return { revision, identity, skills, gaps: gaps.gaps };
    },
  });
}

/** Saves one section the user confirmed, and marks it confirmed, in one `save_profile`. */
export function useConfirmSection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      baseRevision: ToolInput<"save_profile">["baseRevision"];
      write: ToolInput<"save_profile">["sections"][number];
    }) => {
      const outcome = await callTool("save_profile", {
        baseRevision: input.baseRevision,
        sections: [input.write],
        confirm: [input.write.section as ProfileSection],
      });
      if ("error" in outcome) throw new ToolFailure(outcome.error);
      return outcome.result;
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.profile }),
        queryClient.invalidateQueries({ queryKey: queryKeys.status }),
      ]),
  });
}
