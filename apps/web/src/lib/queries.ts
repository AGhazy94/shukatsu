import { apiRoutes } from "@shukatsu/shared";
import type { Stage } from "@shukatsu/shared/domain";
import { useQuery } from "@tanstack/react-query";
import { callTool, request } from "./api-client";

/** Query keys shared by more than one feature; every write invalidates by these prefixes. */
export const queryKeys = {
  status: ["status"] as const,
  applications: ["applications"] as const,
  dataFolder: ["data-folder"] as const,
  profile: ["profile"] as const,
  cvs: ["cvs"] as const,
  answers: ["answers"] as const,
  rules: ["rules"] as const,
  rulesDraft: ["rules-draft"] as const,
  sites: ["sites"] as const,
  rounds: ["rounds"] as const,
};

export function useStatus() {
  return useQuery({ queryKey: queryKeys.status, queryFn: () => request(apiRoutes.status) });
}

export type ApplicationFilter = { stage?: Stage; q?: string };

/** Newest first, by the date applied, or by the last change before that. */
export function useApplications(filter: ApplicationFilter = {}) {
  return useQuery({
    queryKey: [...queryKeys.applications, filter],
    queryFn: () => request(apiRoutes.applications, { query: filter }),
    select: (data) => data.applications,
  });
}

export function useDataFolder() {
  return useQuery({ queryKey: queryKeys.dataFolder, queryFn: () => request(apiRoutes.dataFolder) });
}

/** A tool answered `{ error }` where the caller expected a result. */
export class ToolFailure extends Error {
  constructor(readonly error: { code: string; message: string }) {
    super(error.message);
  }
}

/** The rules in force (or `not_set` before setup saved them), with their version. */
export function useRules() {
  return useQuery({
    queryKey: queryKeys.rules,
    queryFn: async () => {
      const outcome = await callTool("get_profile", { parts: ["rules"] });
      if ("error" in outcome) throw new ToolFailure(outcome.error);
      const part = outcome.result.parts.find((p) => p.part === "rules");
      if (part?.part !== "rules") throw new Error("get_profile returned no rules part");
      return part.rules;
    },
  });
}

/** Every site with its latest guide and the version before it. */
export function useSites() {
  return useQuery({
    queryKey: queryKeys.sites,
    queryFn: () => request(apiRoutes.sites),
    select: (data) => data.sites,
  });
}

/** Round history, newest first; an open round is checked again every 15 s so its sites move as they finish. */
export function useRounds() {
  return useQuery({
    queryKey: queryKeys.rounds,
    queryFn: () => request(apiRoutes.rounds),
    select: (data) => data.rounds,
    refetchInterval: (query) => (query.state.data?.rounds.some((round) => round.status === "open") ? 15_000 : false),
  });
}
