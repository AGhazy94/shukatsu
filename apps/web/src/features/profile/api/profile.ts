import type { ProfileFacts, ProfileSection, Revision, SectionReview } from "@shukatsu/shared/domain";
import { PROFILE_SECTIONS } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SaveOutcome } from "@/components/layouts/edit-section";
import { callTool } from "@/lib/api-client";
import { queryKeys, ToolFailure } from "@/lib/queries";

export type Profile = {
  revision: Revision;
  facts: Omit<ProfileFacts, "reviewed">;
  reviewed: Record<ProfileSection, SectionReview>;
};

/** Every section of the profile, with the revision a save must name. */
export function useProfile() {
  return useQuery({
    queryKey: queryKeys.profile,
    queryFn: async (): Promise<Profile> => {
      const outcome = await callTool("get_profile", { parts: [...PROFILE_SECTIONS] });
      if ("error" in outcome) throw new ToolFailure(outcome.error);
      const { revision, parts } = outcome.result;
      const read = parts.filter((part) => "review" in part);
      if (read.length !== PROFILE_SECTIONS.length) throw new Error("get_profile left out a section");
      return {
        revision,
        facts: Object.fromEntries(read.map((part) => [part.part, part.value])) as Profile["facts"],
        reviewed: Object.fromEntries(read.map((part) => [part.part, part.review])) as Profile["reviewed"],
      };
    },
  });
}

type SectionWrite = ToolInput<"save_profile">["sections"][number];

/** Saves one whole section, or none, and marks it confirmed; a stale revision reloads the profile and says so. */
export function useSaveSection(section: ProfileSection, baseRevision: Revision) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (write: SectionWrite | null): Promise<SaveOutcome> => {
      const outcome = await callTool("save_profile", {
        baseRevision,
        sections: write ? [write] : [],
        confirm: [section],
      });
      if ("result" in outcome) return { ok: true, said: "Saved and confirmed." };
      if (outcome.error.code === "stale_revision")
        return {
          ok: false,
          problem:
            "Your profile changed somewhere else, perhaps in a chat with your AI. It is reloaded: check it and save again.",
        };
      return { ok: false, problem: outcome.error.message };
    },
    onSettled: () =>
      // A saved answer worked out from a fact goes when the fact does.
      Promise.all(
        [queryKeys.profile, queryKeys.status, queryKeys.answers].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  }).mutateAsync;
}
