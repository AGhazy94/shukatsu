import { apiRoutes } from "@shukatsu/shared";
import type { AnswerValue, SavedAnswer } from "@shukatsu/shared/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, callTool, request, UnexpectedResponse } from "@/lib/api-client";
import { ToolFailure } from "@/lib/queries";

const ANSWERS_KEY = ["answers"] as const;

export function useAnswers() {
  return useQuery({
    queryKey: ANSWERS_KEY,
    queryFn: () => request(apiRoutes.answers),
    select: (data) => data.answers,
  });
}

/** Replaces the saved answer's value; the question stays as the form worded it. */
export function useReplaceAnswer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ answer, value }: { answer: SavedAnswer; value: AnswerValue }) => {
      const outcome = await callTool("save_answer", {
        question: answer.question,
        answer: value,
        onExisting: { kind: "replace", answerId: answer.id },
      });
      if ("error" in outcome) throw new ToolFailure(outcome.error);
      return outcome.result.answer;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ANSWERS_KEY }),
  });
}

/** Deletes for good; true when it was there to delete. */
export function useDeleteAnswer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (answer: SavedAnswer) => {
      const res = await api(apiRoutes.deleteAnswer, { params: { id: answer.id } });
      if (res.status !== 204 && res.status !== 404) throw new UnexpectedResponse(res.status);
      return res.status === 204;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ANSWERS_KEY }),
  });
}

/** Undo after a delete: the same question and answer saved again, under a new id. */
export function useRestoreAnswer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (answer: SavedAnswer) => {
      const outcome = await callTool("save_answer", {
        question: answer.question,
        answer: answer.answer,
        onExisting: { kind: "fail" },
      });
      if ("error" in outcome && outcome.error.code !== "already_saved") throw new ToolFailure(outcome.error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ANSWERS_KEY }),
  });
}
