import { apiRoutes } from "@shukatsu/shared";
import type { ProfileSection } from "@shukatsu/shared/domain";
import type { ToolInput, ToolOk } from "@shukatsu/shared/tools";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, callTool, UnexpectedResponse } from "@/lib/api-client";
import { queryKeys, ToolFailure } from "@/lib/queries";

export type CvRead = ToolOk<"read_cv">;
export type ReadOutcome = { ok: true; read: CvRead; fileName: string } | { ok: false; problem: string };

const PDF_LIMIT = 20 * 1024 * 1024;

/** Sends the picked PDF to this computer's Shukatsu, which reads it and keeps it as the default résumé file. */
export function useReadCv() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<ReadOutcome> => {
      if (file.size > PDF_LIMIT)
        return { ok: false, problem: `${file.name} is over 20 MB, which is too big for a CV.` };
      const res = await apiFetch(apiRoutes.readCvUpload.path, {
        method: "POST",
        headers: { "content-type": "application/pdf", "x-file-name": encodeURIComponent(file.name) },
        body: file,
      });
      if (res.status === 200) return { ok: true, read: (await res.json()) as CvRead, fileName: file.name };
      if (res.status === 400 || res.status === 413) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        return { ok: false, problem: body?.error?.message ?? `${file.name} could not be read.` };
      }
      throw new UnexpectedResponse(res.status);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.dataFolder }),
  });
}

const PROFILE_KEY = ["profile", "onboarding"] as const;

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
        queryClient.invalidateQueries({ queryKey: PROFILE_KEY }),
        queryClient.invalidateQueries({ queryKey: queryKeys.status }),
      ]),
  });
}
