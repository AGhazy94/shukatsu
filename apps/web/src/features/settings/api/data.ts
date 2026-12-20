import { apiRoutes, DELETE_EVERYTHING_PHRASE } from "@shukatsu/shared";
import type { RulesVersion, Writing } from "@shukatsu/shared/domain";
import type { ToolOutcome } from "@shukatsu/shared/tools";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, apiFetch, callTool, request, UnexpectedResponse } from "@/lib/api-client";
import { queryKeys } from "@/lib/queries";

/** The file name the server put in Content-Disposition, or a dated fallback. */
function fileName(res: Response) {
  const header = res.headers.get("content-disposition") ?? "";
  const match = header.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
  const name = match?.[1] ? decodeURIComponent(match[1]) : match?.[2];
  return name ?? `shukatsu-export-${new Date().toISOString().slice(0, 10)}.db`;
}

/** Downloads the whole database as one file and returns the name it was saved under. */
export function useExport() {
  return useMutation({
    mutationFn: async () => {
      const res = await apiFetch("/export");
      if (!res.ok) throw new UnexpectedResponse(res.status);
      const name = fileName(res);
      const url = URL.createObjectURL(await res.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return name;
    },
  });
}

export type ImportOutcome = { ok: true; applications: number } | { ok: false; problem: string };

/** Replaces everything with an export file; every query is stale afterwards. */
export function useImport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File): Promise<ImportOutcome> => {
      const res = await apiFetch("/import", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: file,
      });
      if (res.ok) return { ok: true, applications: ((await res.json()) as { applications: number }).applications };
      const code = ((await res.json().catch(() => null)) as { error?: { code?: string } } | null)?.error?.code;
      if (res.status === 400 && code === "not_a_backup")
        return { ok: false, problem: `${file.name} is not a Shukatsu export file. Choose a file made by Export.` };
      if (res.status === 409 && code === "update_required")
        return {
          ok: false,
          problem: `${file.name} was made by a newer Shukatsu. Update Shukatsu, then import it again.`,
        };
      if (res.status === 413) return { ok: false, problem: `${file.name} is too large to be a Shukatsu export.` };
      throw new UnexpectedResponse(res.status);
    },
    onSuccess: (outcome) => {
      if (outcome.ok) queryClient.invalidateQueries();
    },
  });
}

export function useDeleteEverything() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => request(apiRoutes.deleteEverything, { body: { confirm: DELETE_EVERYTHING_PHRASE } }),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

/** Opens the data folder in Finder or the file manager; false when the server could not. */
export function useShowFolder() {
  return useMutation({
    mutationFn: async () => (await api(apiRoutes.showDataFolder)).status === 204,
  });
}

/** Writes one writing permission as a new rules version, keeping the other writing fields. */
export function useSaveWriting() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      version,
      writing,
    }: {
      version: RulesVersion;
      writing: Writing;
    }): Promise<ToolOutcome<"save_rules">> =>
      callTool("save_rules", {
        base: { kind: "version", version },
        changes: [{ change: "set_writing", value: writing }],
        userSaid: "Changed in the app",
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.rules }),
  });
}
