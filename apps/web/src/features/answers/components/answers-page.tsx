import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import type { AnswerFact, AnswerValue, IsoDate, SavedAnswer } from "@shukatsu/shared/domain";
import { type FormEvent, Fragment, useEffect, useId, useState } from "react";
import { List, Note, PageHead, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { ChipInput } from "@/components/ui/chip-input";
import { Choice } from "@/components/ui/choice";
import { controlClass } from "@/components/ui/control";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { LoadingBlock } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { checkWriting, WritingMarks } from "@/components/ui/writing-marks";
import { shortDate } from "@/lib/format";
import { cn } from "@/utils/cn";
import { useFocusOnSwap } from "@/utils/focus-on-swap";
import { useAnswers, useDeleteAnswer, useReplaceAnswer, useRestoreAnswer } from "../api/answers";

const UNDO_MS = 6000;

const KIND_LABELS: Record<AnswerValue["kind"], string> = {
  short_text: "text",
  long_text: "text",
  yes_no: "yes / no",
  number: "number",
  single_choice: "choice",
  multi_choice: "choices",
  date: "date",
};

function valueText(value: AnswerValue): string {
  switch (value.kind) {
    case "short_text":
    case "long_text":
      return value.text;
    case "yes_no":
      return value.yes ? "Yes" : "No";
    case "number":
      return String(value.value);
    case "single_choice":
      return value.option;
    case "multi_choice":
      return value.options.join(", ");
    case "date":
      return value.date;
  }
}

type Draft = { text: string; yes: boolean; options: string[] };

/** The new value in the same field kind, or why the draft does not fit it. */
function parseDraft(kind: AnswerValue["kind"], draft: Draft): AnswerValue | string {
  const text = draft.text.trim();
  switch (kind) {
    case "short_text":
    case "long_text":
      return text ? { kind, text } : "Enter the answer.";
    case "single_choice":
      return text ? { kind, option: text } : "Enter the option to choose.";
    case "yes_no":
      return { kind, yes: draft.yes };
    case "number":
      return text && Number.isFinite(Number(text)) ? { kind, value: Number(text) } : "Enter a number.";
    case "multi_choice":
      return draft.options.length ? { kind, options: draft.options } : "Add at least one option.";
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(text) ? { kind, date: text as IsoDate } : "Choose a date.";
  }
}

function ReplaceForm({ answer, onDone }: { answer: SavedAnswer; onDone: () => void }) {
  const replace = useReplaceAnswer();
  const value = answer.answer;
  const [draft, setDraft] = useState<Draft>({
    text: value.kind === "multi_choice" || value.kind === "yes_no" ? "" : valueText(value),
    yes: value.kind === "yes_no" ? value.yes : false,
    options: value.kind === "multi_choice" ? value.options : [],
  });
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const name = useId();
  const marksId = useId();
  const check = value.kind === "long_text" || value.kind === "short_text" ? checkWriting(draft.text) : null;
  const describedBy = check && !error ? { "aria-describedby": marksId } : {};

  async function submit(event: FormEvent) {
    event.preventDefault();
    const next = parseDraft(value.kind, draft);
    if (typeof next === "string") return setError(next);
    if (check && !check.passes)
      return setError("Rewrite what is marked below first. A saved answer must pass the check.");
    setProblem(null);
    try {
      await replace.mutateAsync({ answer, value: next });
      onDone();
    } catch (failure) {
      setProblem(failure instanceof Error ? failure.message : "The answer could not be saved. Try again.");
    }
  }

  const text = (event: { target: { value: string } }) => {
    setDraft({ ...draft, text: event.target.value });
    setError(null);
  };

  return (
    <form noValidate onSubmit={submit} className="grid max-w-[36em] gap-4">
      {value.kind === "long_text" ? (
        <Textarea
          label="New answer"
          name="answer"
          rows={4}
          dir="auto"
          value={draft.text}
          onChange={text}
          error={error ?? undefined}
          {...describedBy}
        />
      ) : value.kind === "yes_no" ? (
        <fieldset className="flex gap-x-7">
          <legend className="sr-only">New answer</legend>
          <Choice name={name} checked={draft.yes} onChange={() => setDraft({ ...draft, yes: true })} label="Yes" />
          <Choice name={name} checked={!draft.yes} onChange={() => setDraft({ ...draft, yes: false })} label="No" />
        </fieldset>
      ) : value.kind === "multi_choice" ? (
        <ChipInput
          label="New answer"
          values={draft.options}
          onChange={(options) => setDraft({ ...draft, options })}
          maxLength={300}
          max={30}
        />
      ) : (
        <Field
          label="New answer"
          name="answer"
          dir="auto"
          type={value.kind === "date" ? "date" : "text"}
          inputMode={value.kind === "number" ? "decimal" : undefined}
          value={draft.text}
          onChange={text}
          error={error ?? undefined}
          {...describedBy}
        />
      )}
      {check && <WritingMarks id={marksId} text={draft.text} check={check} />}
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
      <div className="flex gap-3">
        <Button type="submit" busy={replace.isPending} busyLabel="Saving">
          Save answer
        </Button>
        <Button variant="text" onClick={onDone} disabled={replace.isPending}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** Row actions stay hidden until hover or keyboard focus, and always show on touch screens. */
const rowActions =
  "duration-fast ease-standard flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100";

/** What a worked-out answer rests on, in the user's own words. */
function WorkedOutFrom({ facts }: { facts: AnswerFact[] }) {
  return (
    <Note>
      Your AI worked this out from:{" "}
      {facts.map(({ quote }, i) => (
        <Fragment key={quote}>
          {i > 0 && ", "}“<Bdi>{quote}</Bdi>”
        </Fragment>
      ))}
    </Note>
  );
}

function WordingRow({ wording, onRemove }: { wording: SavedAnswer; onRemove: () => void }) {
  return (
    <li className="flex items-center justify-between gap-4 py-1.5">
      <div className="grid min-w-0 gap-0.5">
        <p className="wrap-anywhere">
          <Bdi>{wording.question}</Bdi>
        </p>
        <Note>Your AI matched this wording</Note>
      </div>
      <div className={rowActions}>
        <Button variant="seal-text" aria-label={`Remove the wording ${wording.question}`} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </li>
  );
}

function AnswerRow({
  answer,
  wordings,
  onDelete,
  onUndo,
}: {
  answer: SavedAnswer;
  wordings: Shown[];
  onDelete: (answer: SavedAnswer) => void;
  onUndo: (gone: Gone) => void;
}) {
  const [replacing, setReplacing] = useState(false);
  const box = useFocusOnSwap<HTMLElement>(replacing);
  return (
    <article ref={box} aria-label={answer.question} className="group grid gap-3 py-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-semibold">
          <Bdi>{answer.question}</Bdi>
        </h2>
        <span className="text-muted-foreground shrink-0 font-mono text-sm">{KIND_LABELS[answer.answer.kind]}</span>
      </div>
      {replacing ? (
        <ReplaceForm answer={answer} onDone={() => setReplacing(false)} />
      ) : (
        <>
          <p className="whitespace-pre-line">
            <Bdi>{valueText(answer.answer)}</Bdi>
          </p>
          {answer.source.kind === "from_facts" && <WorkedOutFrom facts={answer.source.facts} />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Note>
              Saved <span className="font-mono">{shortDate(answer.updatedAt)}</span>
            </Note>
            <div className={rowActions}>
              <Button
                variant="text"
                aria-label={`Replace the answer to ${answer.question}`}
                onClick={() => setReplacing(true)}
              >
                Replace
              </Button>
              <Button
                variant="seal-text"
                aria-label={`Delete the answer to ${answer.question}`}
                onClick={() => onDelete(answer)}
              >
                Delete
              </Button>
            </div>
          </div>
          {wordings.length > 0 && (
            <ul
              aria-label={`Other wordings of ${answer.question}`}
              className="border-border divide-border divide-y border-t"
            >
              {wordings.map(({ answer: wording, gone }) =>
                gone ? (
                  <li key={wording.id}>
                    <UndoRow gone={gone} onUndo={() => onUndo(gone)} />
                  </li>
                ) : (
                  <WordingRow key={wording.id} wording={wording} onRemove={() => onDelete(wording)} />
                ),
              )}
            </ul>
          )}
        </>
      )}
    </article>
  );
}

/** A deleted answer with the wordings deleted along with it. */
type Gone = { answer: SavedAnswer; wordings: SavedAnswer[] };
/** A row as listed: `gone` while its Undo line holds its place. */
type Shown = { answer: SavedAnswer; gone: Gone | null };

/** A deleted answer or wording holds its place for six seconds with Undo, which saves it again. */
function UndoRow({ gone: { answer }, onUndo }: { gone: Gone; onUndo: () => void }) {
  const wording = answer.source.kind === "same_question";
  return (
    <div role="status" className={cn("flex flex-wrap items-center justify-between gap-3", wording ? "py-1.5" : "py-6")}>
      <p>
        {wording ? "Removed the wording" : "Deleted the answer to"} “<Bdi>{answer.question}</Bdi>”.
      </p>
      <Button variant="text" onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}

export function AnswersPage() {
  const answers = useAnswers();
  const remove = useDeleteAnswer();
  const restore = useRestoreAnswer();
  const [query, setQuery] = useState("");
  const [deleted, setDeleted] = useState<Gone[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!deleted.length) return;
    const timer = setTimeout(() => setDeleted((list) => list.slice(1)), UNDO_MS);
    return () => clearTimeout(timer);
  }, [deleted]);

  async function del(answer: SavedAnswer) {
    setProblem(null);
    try {
      const wordings = wordingsOf(answer.id).flatMap((w) => (w.gone ? [] : [w.answer]));
      await remove.mutateAsync(answer);
      setDeleted((list) => [...list, { answer, wordings }]);
    } catch {
      setProblem("The answer could not be deleted. Check that Shukatsu is still running, then try again.");
    }
  }

  async function undo(gone: Gone) {
    setDeleted((list) => list.filter((g) => g !== gone));
    try {
      await restore.mutateAsync(gone);
    } catch {
      setProblem("The answer could not be saved again. Ask your AI to save it, or add it when a form asks.");
    }
  }

  const needle = query.trim().toLowerCase();
  const all: Shown[] = [
    ...(answers.data ?? []).map((answer) => ({ answer, gone: null })),
    ...deleted.map((gone) => ({ answer: gone.answer, gone })),
  ].sort((a, b) => a.answer.createdAt.localeCompare(b.answer.createdAt) || a.answer.id.localeCompare(b.answer.id));
  const wordingsOf = (id: SavedAnswer["id"]) =>
    all.filter(({ answer: { source } }) => source.kind === "same_question" && source.answerId === id);
  const originals = all.filter(({ answer }) => answer.source.kind !== "same_question");
  const rows = originals.filter(({ answer }) =>
    [answer, ...wordingsOf(answer.id).map((w) => w.answer)]
      .map((a) => `${a.question} ${valueText(a.answer)}`.toLowerCase())
      .some((text) => text.includes(needle)),
  );
  const count = originals.filter((r) => !r.gone).length;
  const shown = rows.filter((r) => !r.gone).length;

  return (
    <>
      <PageHead title="Answer bank">
        <p>
          Answers you chose to save when a form asked something your profile did not cover. Your AI reuses one when a
          form asks the same question again, also in other words, and works out others only from facts you gave. Each of
          those says so here, so you can change or delete it.
        </p>
        <p>
          Answers you gave <b className="font-semibold">“just this time”</b> are never saved, here or anywhere else.
        </p>
      </PageHead>
      <Sheet>
        {answers.isPending ? (
          <LoadingBlock label="Loading your saved answers" rows={3} />
        ) : answers.isError ? (
          <Alert tone="error">Your saved answers could not be loaded. Reload the page to try again.</Alert>
        ) : count === 0 && !deleted.length ? (
          <EmptyState title="No saved answers yet">
            <p>
              When a form asks something new, your AI asks you in chat. Choose “Save to my profile” and the answer
              appears here.
            </p>
          </EmptyState>
        ) : (
          <div className="grid gap-6">
            <div className="grid gap-1.5">
              <label htmlFor="answer-search" className="text-label text-muted-foreground uppercase">
                Search questions and answers
              </label>
              <div className="relative">
                <MagnifyingGlassIcon
                  aria-hidden
                  className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
                />
                <input
                  id="answer-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className={cn(controlClass, "h-control pl-9")}
                />
              </div>
              <Note>
                <span className="font-mono">{needle ? shown : count}</span> {needle ? "matching" : "saved"}{" "}
                {(needle ? shown : count) === 1 ? "answer" : "answers"}
              </Note>
            </div>
            {problem && (
              <Alert tone="error" focusOnMount>
                {problem}
              </Alert>
            )}
            {rows.length ? (
              <List>
                {rows.map(({ answer, gone }) =>
                  gone ? (
                    <UndoRow key={`undo-${answer.id}`} gone={gone} onUndo={() => undo(gone)} />
                  ) : (
                    <AnswerRow
                      key={answer.id}
                      answer={answer}
                      wordings={wordingsOf(answer.id)}
                      onDelete={del}
                      onUndo={undo}
                    />
                  ),
                )}
              </List>
            ) : (
              <p className="text-muted-foreground">No saved answer matches “{query.trim()}”.</p>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}
