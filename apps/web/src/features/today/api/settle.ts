import { type AppSettlement, apiRoutes } from "@shukatsu/shared";
import type { ApplicationId } from "@shukatsu/shared/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { queryKeys } from "@/lib/queries";

export type SettleOutcome = { kind: "settled" } | { kind: "already"; message: string } | { kind: "gone" };

/** The user settles a claim the AI never confirmed: it went, or nothing was sent and why. */
export function useSettle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, outcome }: { id: ApplicationId; outcome: AppSettlement }): Promise<SettleOutcome> => {
      const res = await api(apiRoutes.settleApplication, { params: { id }, body: { outcome } });
      if (res.status === 200) return { kind: "settled" };
      if (res.status === 409) return { kind: "already", message: res.body.error.message };
      if (res.status === 404) return { kind: "gone" };
      throw new Error(res.body.error.message);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.applications });
      queryClient.invalidateQueries({ queryKey: queryKeys.rounds });
    },
  });
}
