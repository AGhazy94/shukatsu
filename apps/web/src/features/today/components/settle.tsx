import type { ApplicationRow } from "@shukatsu/shared";
import { NOT_SUBMITTED_REASONS, type NotSubmittedReason } from "@shukatsu/shared/domain";
import { type FormEvent, useId, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { checkWriting, WritingMarks } from "@/components/ui/writing-marks";
import { useFocusOnSwap } from "@/utils/focus-on-swap";
import { useSettle } from "../api/settle";
import { NOT_SENT_LABELS } from "./labels";

const REASONS = [
  { value: "", label: "Choose a reason" },
  ...NOT_SUBMITTED_REASONS.map((value) => ({ value, label: NOT_SENT_LABELS[value] })),
];

/** "Did it go through?" for one unconfirmed claim: yes, or no with the reason. Only the app can say yes. */
export function Settle({ row, onSettled }: { row: ApplicationRow; onSettled: (sent: boolean) => void }) {
  const settle = useSettle();
  const [asking, setAsking] = useState<"went" | "why">("went");
  const [reason, setReason] = useState<NotSubmittedReason | "">("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState<"sent" | "not_sent" | null>(null);
  const marksId = useId();
  const box = useFocusOnSwap<HTMLDivElement>(asking);

  async function send(sent: boolean) {
    setProblem(null);
    setPending(sent ? "sent" : "not_sent");
    try {
      const outcome = await settle.mutateAsync({
        id: row.id,
        outcome: sent
          ? { kind: "sent" }
          : { kind: "not_sent", reason: reason as NotSubmittedReason, note: note.trim() },
      });
      if (outcome.kind === "settled") onSettled(sent);
      else if (outcome.kind === "already") setProblem(`Already settled elsewhere. ${outcome.message}`);
      else setProblem("This application is no longer there. Reload the page.");
    } catch {
      setProblem("It could not be saved. Check that Shukatsu is still running, then try again.");
    } finally {
      setPending(null);
    }
  }

  function notSent(event: FormEvent) {
    event.preventDefault();
    if (!reason) return setProblem("Choose why nothing was sent.");
    send(false);
  }

  return (
    <div ref={box} className="grid gap-3">
      {asking === "went" ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <p className="min-w-0 flex-1 basis-64 text-sm">
            Did it go through? Check your email or the site's applications page.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => send(true)}
              busy={pending === "sent"}
              busyLabel="Saving…"
              disabled={settle.isPending}
            >
              Yes, it was sent
            </Button>
            <Button
              variant="secondary"
              data-autofocus
              disabled={settle.isPending}
              onClick={() => {
                setProblem(null);
                setAsking("why");
              }}
            >
              No
            </Button>
          </div>
        </div>
      ) : (
        <form noValidate onSubmit={notSent} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
            <Select
              label="Why was nothing sent?"
              value={reason}
              options={REASONS}
              onChange={(event) => {
                setProblem(null);
                setReason(event.target.value as NotSubmittedReason | "");
              }}
            />
            <Field
              label="Note (optional)"
              name={`settle-note-${row.id}`}
              value={note}
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
              aria-describedby={note.trim() ? marksId : undefined}
            />
          </div>
          {note.trim() && <WritingMarks id={marksId} text={note} check={checkWriting(note)} />}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={pending === "not_sent"} busyLabel="Saving…">
              Mark as not sent
            </Button>
            <Button variant="text" disabled={settle.isPending} onClick={() => setAsking("went")}>
              Back
            </Button>
          </div>
        </form>
      )}
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
    </div>
  );
}
