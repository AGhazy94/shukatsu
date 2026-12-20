import { apiRoutes } from "@shukatsu/shared";
import type { SiteId } from "@shukatsu/shared/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, request } from "@/lib/api-client";
import { queryKeys } from "@/lib/queries";

export type ApproveOutcome = "approved" | "not_latest" | "gone";

/** The user's approval of one guide version; only the latest version of a site can be approved. */
export function useApproveGuide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ siteId, version }: { siteId: SiteId; version: number }): Promise<ApproveOutcome> => {
      const res = await api(apiRoutes.approveSiteGuide, { params: { siteId, version } });
      if (res.status === 204) return "approved";
      if (res.status === 409) return "not_latest";
      if (res.status === 404) return "gone";
      throw new Error(res.body.error.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.sites }),
  });
}

/** Whether a round that asks for every site searches this one. */
export function useSetSiteEnabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ siteId, enabled }: { siteId: SiteId; enabled: boolean }) =>
      request(apiRoutes.setSiteEnabled, { params: { siteId }, body: { enabled } }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.sites }),
  });
}
