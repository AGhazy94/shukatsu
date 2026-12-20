import type { ApplicationRow } from "@shukatsu/shared";
import { HIRING_STAGES, type HiringStage } from "@shukatsu/shared/domain";
import { canMoveStage } from "@shukatsu/shared/rules/profile";
import { type FormEvent, useRef, useState } from "react";
import { Link as RouterLink } from "react-router";
import { Mono } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { LoadingBlock } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { paths } from "@/config/paths";
import { hostOf, longDate } from "@/lib/format";
import { useApplication, useMoveRow } from "../api/application";
import { STAGE_LABELS } from "./stage";

export type RowAction = { kind: "posting" | "move"; row: ApplicationRow };

/** The stages a row can move to here; a claim waiting to be settled moves only on Today. */
export const movesFor = (row: ApplicationRow) =>
  row.stage === "submitting" ? [] : HIRING_STAGES.filter((to) => canMoveStage(row.stage, to));

/** Posting and Move for one row: shown on hover or keyboard focus, always on touch screens. */
export function RowActions({ row, onAct }: { row: ApplicationRow; onAct: (action: RowAction) => void }) {
  const what = `${row.title}, ${row.company}`;
  return (
    <div className="duration-fast ease-standard flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
      <Button variant="text" aria-label={`Posting: ${what}`} onClick={() => onAct({ kind: "posting", row })}>
        Posting
      </Button>
      {movesFor(row).length > 0 && (
        <Button variant="text" aria-label={`Move: ${what}`} onClick={() => onAct({ kind: "move", row })}>
          Move
        </Button>
      )}
    </div>
  );
}

function PostingBody({ row }: { row: ApplicationRow }) {
  const application = useApplication(row.id);
  if (application.isPending) return <LoadingBlock label="Loading the saved posting" rows={4} />;
  if (application.isError || !application.data)
    return <Alert tone="error">The posting could not be loaded. Open the application to try again.</Alert>;
  const posting = [...application.data.postings].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0];
  if (!posting) return <p className="text-muted-foreground">No posting was saved with this application.</p>;
  return (
    <div className="grid gap-3">
      <p className="text-muted-foreground text-sm">
        Saved <Mono>{longDate(posting.capturedAt)}</Mono> from <Mono>{hostOf(posting.sourceUrl)}</Mono>
        {application.data.postings.length > 1 && ` · the newest of ${application.data.postings.length} copies`}
      </p>
      {/* Text written by strangers: shown as text only, never as HTML. */}
      <div className="border-border max-h-[55vh] overflow-y-auto border-y py-3 wrap-anywhere whitespace-pre-wrap">
        {posting.text}
      </div>
    </div>
  );
}

function MoveForm({ row, onDone }: { row: ApplicationRow; onDone: () => void }) {
  const moves = movesFor(row);
  const [to, setTo] = useState<HiringStage | "">("");
  const [problem, setProblem] = useState<string | null>(null);
  const move = useMoveRow(row);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!to) return setProblem("Choose a stage.");
    setProblem(null);
    try {
      const outcome = await move.mutateAsync(to);
      if ("result" in outcome) {
        toast(`Moved to ${STAGE_LABELS[to].toLowerCase()}.`);
        onDone();
      } else if (outcome.error.code === "stale_revision")
        setProblem(
          "This application changed since the list loaded. The list is reloaded: close this and move it again.",
        );
      else setProblem(outcome.error.message);
    } catch {
      setProblem("The stage could not be saved. Try again.");
    }
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-6">
      <p>
        Now <b className="font-semibold">{STAGE_LABELS[row.stage].toLowerCase()}</b>.
      </p>
      <Select
        label="Move to"
        value={to}
        options={[
          { value: "", label: "Choose a stage" },
          ...moves.map((stage) => ({ value: stage, label: STAGE_LABELS[stage] })),
        ]}
        onChange={(event) => {
          setProblem(null);
          setTo(event.target.value as HiringStage | "");
        }}
      />
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
      <DialogActions>
        <Button variant="text" onClick={onDone} disabled={move.isPending}>
          Cancel
        </Button>
        <Button type="submit" busy={move.isPending} busyLabel="Moving…">
          Move
        </Button>
      </DialogActions>
    </form>
  );
}

/** One dialog for the tracker's row actions, opened by Posting or Move. */
export function RowActionDialog({ action, onClose }: { action: RowAction | null; onClose: () => void }) {
  const row = action?.row;
  // A new dialog per posting or move, so its name is never the last one's; closing keeps the same one.
  const shown = useRef("");
  if (action && row) shown.current = `${action.kind}-${row.id}`;
  return (
    <Dialog
      key={shown.current}
      open={Boolean(action)}
      onClose={onClose}
      wide={action?.kind === "posting"}
      title={row ? (action?.kind === "posting" ? row.title : `Move ${row.title}`) : ""}
    >
      {row && action?.kind === "posting" && (
        <>
          <p className="-mt-4">
            <Bdi>{row.company}</Bdi>
          </p>
          <PostingBody row={row} />
          <DialogActions>
            <RouterLink to={paths.application.getHref(row.id)} className={buttonClass("text")}>
              Open the application
            </RouterLink>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </DialogActions>
        </>
      )}
      {row && action?.kind === "move" && <MoveForm key={row.id} row={row} onDone={onClose} />}
    </Dialog>
  );
}
