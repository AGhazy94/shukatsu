import type { ApplicationRow } from "@shukatsu/shared";
import type { ApplicationDetail, ApplicationId, HiringStage } from "@shukatsu/shared/domain";
import type { ToolOutcome } from "@shukatsu/shared/tools";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { callTool } from "@/lib/api-client";
import { queryKeys } from "@/lib/queries";

const applicationKey = (id: string) => ["application", id] as const;

/** One application with its postings and history; `null` when there is no such application. */
export function useApplication(id: string) {
  return useQuery({
    queryKey: applicationKey(id),
    queryFn: async (): Promise<ApplicationDetail | null> => {
      const outcome = await callTool("get_application", { applicationId: id as ApplicationId });
      if ("error" in outcome) {
        if (outcome.error.code === "not_found") return null;
        throw new Error(outcome.error.message);
      }
      return outcome.result.application;
    },
  });
}

/** Moves the stage from the revision the page shows; errors come back as values so the form can say what went wrong. */
export function useMoveStage(application: ApplicationDetail) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (stage: HiringStage): Promise<ToolOutcome<"update_stage">> =>
      callTool("update_stage", {
        applicationId: application.id,
        baseRevision: application.revision,
        change: { kind: "stage", stage },
        deadline: { kind: "keep" },
        note: "",
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: applicationKey(application.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.applications });
    },
  });
}

/** Moves a tracker row's stage from the revision the list shows. */
export function useMoveRow(row: ApplicationRow) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (stage: HiringStage): Promise<ToolOutcome<"update_stage">> =>
      callTool("update_stage", {
        applicationId: row.id,
        baseRevision: row.revision,
        change: { kind: "stage", stage },
        deadline: { kind: "keep" },
        note: "",
      }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: applicationKey(row.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.applications });
    },
  });
}
