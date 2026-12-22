import { apiRoutes } from "@shukatsu/shared";
import type { ToolOk } from "@shukatsu/shared/tools";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch, UnexpectedResponse } from "@/lib/api-client";
import { queryKeys } from "@/lib/queries";

export type CvRead = ToolOk<"read_cv">;
export type ReadOutcome = { ok: true; read: CvRead; fileName: string } | { ok: false; problem: string };

const PDF_LIMIT = 20 * 1024 * 1024;

/** Sends a picked PDF to this computer's Shukatsu, which reads and keeps it: the default résumé, or with `titles` one more for those jobs. */
export function useUploadCv() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, titles }: { file: File; titles?: string[] }): Promise<ReadOutcome> => {
      if (file.size > PDF_LIMIT)
        return { ok: false, problem: `${file.name} is over 20 MB, which is too big for a CV.` };
      const res = await apiFetch(apiRoutes.readCvUpload.path, {
        method: "POST",
        headers: {
          "content-type": "application/pdf",
          "x-file-name": encodeURIComponent(file.name),
          ...(titles && { "x-job-titles": encodeURIComponent(JSON.stringify(titles)) }),
        },
        body: file,
      });
      if (res.status === 200) return { ok: true, read: (await res.json()) as CvRead, fileName: file.name };
      if (res.status === 400 || res.status === 413) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        return { ok: false, problem: body?.error?.message ?? `${file.name} could not be read.` };
      }
      throw new UnexpectedResponse(res.status);
    },
    onSuccess: () =>
      Promise.all([queryKeys.dataFolder, queryKeys.cvs].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}
