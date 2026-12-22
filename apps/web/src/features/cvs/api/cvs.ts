import { apiRoutes } from "@shukatsu/shared";
import type { CvVariant, CvVariantId, Identity, ResumeFile, WorkHistory } from "@shukatsu/shared/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, apiFetch, callTool, UnexpectedResponse } from "@/lib/api-client";

import { ToolFailure } from "@/lib/queries";

const CVS_KEY = ["cvs"] as const;

export type CvsView = { files: ResumeFile[]; cvs: CvVariant[]; history: WorkHistory; identity: Identity };

/** Every résumé file in the order the round picks by, and every built CV, newest first, with the profile its facts point into. */
export function useCvs() {
  return useQuery({
    queryKey: CVS_KEY,
    queryFn: async (): Promise<CvsView> => {
      const outcome = await callTool("get_profile", {
        parts: ["resumeFiles", "cvVariants", "workHistory", "identity"],
      });
      if ("error" in outcome) throw new ToolFailure(outcome.error);
      let files: ResumeFile[] = [];
      let cvs: CvVariant[] = [];
      let history: WorkHistory | null = null;
      let identity: Identity | null = null;
      for (const part of outcome.result.parts) {
        if (part.part === "resumeFiles") files = part.resumeFiles;
        if (part.part === "cvVariants") cvs = part.cvVariants;
        if (part.part === "workHistory") history = part.value;
        if (part.part === "identity") identity = part.value;
      }
      if (!history || !identity) throw new Error("get_profile left out a part it was asked for");
      return { files, cvs: cvs.toReversed(), history, identity };
    },
  });
}

/** Only the app approves; false when the CV is gone. */
export function useApproveCv() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: CvVariantId) => {
      const res = await api(apiRoutes.approveCv, { params: { id } });
      if (res.status === 204) return true;
      if (res.status === 404) return false;
      throw new UnexpectedResponse(res.status);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: CVS_KEY }),
  });
}

export type CvPdf = { state: "loading" } | { state: "ready"; url: string } | { state: "gone" } | { state: "failed" };

/** The CV's PDF as a blob URL: the key rides in a header, so a plain link to the route could not load it. */
export function useCvPdf(id: CvVariantId): CvPdf {
  const file = useQuery({
    queryKey: [...CVS_KEY, id, "pdf"],
    queryFn: async () => {
      const res = await apiFetch(apiRoutes.cvPdf.path.replace(":id", encodeURIComponent(id)));
      if (res.status === 404) return null;
      if (!res.ok) throw new UnexpectedResponse(res.status);
      return res.blob();
    },
    gcTime: 0,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.data) return setUrl(null);
    const next = URL.createObjectURL(file.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file.data]);
  if (file.isError) return { state: "failed" };
  if (file.data === null) return { state: "gone" };
  return url ? { state: "ready", url } : { state: "loading" };
}
