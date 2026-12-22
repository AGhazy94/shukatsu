import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { type ApplicationDetail, HIRING_STAGES, type HiringStage, type StageEvent } from "@shukatsu/shared/domain";
import { canMoveStage } from "@shukatsu/shared/rules/profile";
import { type FormEvent, useId, useState } from "react";
import { Link as RouterLink } from "react-router";
import { Item, List, Mono, Note, PageHead, Section, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button, buttonClass } from "@/components/ui/button";
import { controlClass } from "@/components/ui/control";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingBlock } from "@/components/ui/skeleton";
import { paths } from "@/config/paths";
import { appliedDate, clockTime, dayTime, hostOf, longDate } from "@/lib/format";
import { cn } from "@/utils/cn";
import { useApplication, useMoveStage } from "../api/application";
import { STAGE_LABELS, StageTag } from "./stage";

function MoveStage({ application }: { application: ApplicationDetail }) {
  const stage = application.state.stage;
  const moves = HIRING_STAGES.filter((to) => canMoveStage(stage, to));
  const [to, setTo] = useState<HiringStage | "">("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const move = useMoveStage(application);
  const selectId = useId();

  if (stage === "submitting")
    return (
      <Note>
        Your AI pressed submit, but no confirmation page was seen. Say whether it went through on{" "}
        <RouterLink
          to={paths.today.getHref()}
          className="text-foreground underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
        >
          Today
        </RouterLink>
        .
      </Note>
    );
  if (moves.length === 0) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!to) return;
    setError(null);
    setDone(null);
    try {
      const outcome = await move.mutateAsync(to);
      if ("result" in outcome) {
        setDone(`Moved to ${STAGE_LABELS[to].toLowerCase()}.`);
        setTo("");
        return;
      }
      const { error: e } = outcome;
      if (e.code === "stale_revision")
        setError(
          "This application changed since the page loaded. It now shows the latest version: check it, then move it again.",
        );
      else if (e.code === "illegal_stage_change")
        setError(`${STAGE_LABELS[e.from]} cannot move to ${STAGE_LABELS[e.to].toLowerCase()}.`);
      else setError(e.message);
    } catch {
      setError("The stage could not be saved. Try again.");
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid min-w-48 flex-1 gap-1 sm:max-w-64">
          <label htmlFor={selectId} className="text-label text-muted-foreground uppercase">
            Move to
          </label>
          <select
            id={selectId}
            value={to}
            onChange={(event) => setTo(event.target.value as HiringStage | "")}
            className={cn(controlClass, "h-control cursor-pointer")}
          >
            <option value="">Choose a stage</option>
            {moves.map((stage) => (
              <option key={stage} value={stage}>
                {STAGE_LABELS[stage]}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="secondary" disabled={!to} busy={move.isPending} busyLabel="Moving…">
          Move
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {done && (
        <p role="status" className="animate-fade-in text-sm">
          {done}
        </p>
      )}
    </form>
  );
}

function historyLine(event: StageEvent) {
  if (event.from.kind === "created")
    return event.to === "saved" ? "Recorded" : `Recorded as ${STAGE_LABELS[event.to].toLowerCase()}`;
  return `${STAGE_LABELS[event.from.stage]} to ${STAGE_LABELS[event.to].toLowerCase()}`;
}

function Detail({ application }: { application: ApplicationDetail }) {
  const postings = [...application.postings].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  const history = [...application.history].sort((a, b) => b.seq - a.seq);

  return (
    <>
      <PageHead title={application.title}>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Bdi>{application.company}</Bdi>
          <StageTag stage={application.state.stage} />
          {"appliedAt" in application.state && (
            <span className="text-muted-foreground text-sm">
              Applied <Mono>{appliedDate(application.state.appliedAt)}</Mono>
            </span>
          )}
        </p>
      </PageHead>
      <Sheet>
        <Section title="Stage">
          <MoveStage application={application} />
        </Section>
        <Section title="Deadline">
          {application.deadline.kind === "due" ? (
            <p>
              {application.deadline.what && (
                <>
                  <b className="font-semibold">
                    <Bdi>{application.deadline.what}</Bdi>
                  </b>
                  {" · "}
                </>
              )}
              <Mono>{dayTime(application.deadline.at)}</Mono>
            </p>
          ) : (
            <p className="text-muted-foreground">No deadline.</p>
          )}
        </Section>
        <Section title="Links" count={application.urls.length}>
          <ul className="grid gap-1">
            {application.urls.map((url) => (
              <li key={url}>
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex max-w-full items-center gap-2 underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
                >
                  <Mono className="min-w-0">{url}</Mono>
                  <ArrowSquareOutIcon aria-hidden className="size-4 shrink-0" />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="History">
          <List>
            {history.map((event) => (
              <div key={event.seq} className="grid gap-x-6 gap-y-1 py-3 md:grid-cols-[8.5rem_minmax(0,1fr)]">
                <div className="text-muted-foreground font-mono text-sm">
                  {longDate(event.at)} <span className="md:block">{clockTime(event.at)}</span>
                </div>
                <div>
                  <div>{historyLine(event)}</div>
                  <div className="text-muted-foreground text-sm">
                    {event.actor === "user" ? "By you" : "By your AI"}
                    {event.note && (
                      <>
                        {" · "}
                        <Bdi>{event.note}</Bdi>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </List>
        </Section>
        <Section title="Posting" count={postings.length}>
          <List>
            {postings.map((posting) => (
              <Item key={posting.id} roomy>
                <p className="text-muted-foreground text-sm">
                  Saved <Mono>{longDate(posting.capturedAt)}</Mono> from{" "}
                  <a
                    href={posting.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
                  >
                    <Mono>{hostOf(posting.sourceUrl)}</Mono>
                  </a>
                </p>
                {/* Text written by strangers: shown as text only, never as HTML. */}
                <div className="wrap-anywhere whitespace-pre-wrap">{posting.text}</div>
                {posting.formQuestions.length > 0 && (
                  <div className="grid gap-1">
                    <span className="text-label text-muted-foreground uppercase">Questions on the form</span>
                    <ul className="list-disc pl-5 text-sm">
                      {posting.formQuestions.map((question) => (
                        <li key={question} className="whitespace-pre-wrap">
                          <Bdi>{question}</Bdi>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Item>
            ))}
          </List>
        </Section>
      </Sheet>
    </>
  );
}

export function ApplicationPage({ id }: { id: string }) {
  const application = useApplication(id);

  if (application.isPending)
    return (
      <>
        <PageHead title="Application" />
        <Sheet>
          <LoadingBlock label="Loading the application" rows={4} />
        </Sheet>
      </>
    );
  if (application.isError || !application.data)
    return (
      <>
        <PageHead title="Application" />
        <Sheet>
          <EmptyState title={application.isError ? "This application could not be loaded" : "No such application"}>
            <p>
              {application.isError
                ? "Reload the page to try again."
                : "It may have been deleted, or the link is from an older export."}
            </p>
            <RouterLink to={paths.tracker.getHref()} className={buttonClass("text", "-ml-2")}>
              Open the tracker
            </RouterLink>
          </EmptyState>
        </Sheet>
      </>
    );
  return <Detail application={application.data} />;
}
