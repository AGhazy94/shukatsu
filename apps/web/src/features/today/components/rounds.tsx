import type { Round, RoundReport, RoundSiteReport, RoundSiteState, SearchWindow } from "@shukatsu/shared/domain";
import { HELP_LABELS } from "@shukatsu/shared/rules/guide-changes";
import type { ReactNode, Ref } from "react";
import { useSearchParams } from "react-router";
import { Label, List, Mono, Note } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { CopyField } from "@/components/ui/copy-field";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { Meter } from "@/components/ui/meter";
import { SealMark } from "@/components/ui/seal-mark";
import { LoadingBlock } from "@/components/ui/skeleton";
import { clockTime, percent, plural, stamp, weekdayDate } from "@/lib/format";
import { useRounds, useSites } from "@/lib/queries";
import { cn } from "@/utils/cn";
import { scrollOnMount } from "@/utils/scroll-on-mount";
import { BLOCK_LABELS, NOT_SEARCHED_LABELS, NOT_SENT_LABELS, reasonText, SKIP_LABELS, STOP_LABELS } from "./labels";

type Name = (siteId: string) => string;

const sum = <T,>(items: readonly T[], of: (item: T) => number) => items.reduce((total, item) => total + of(item), 0);
const counted = (items: readonly { count: number }[]) => sum(items, (item) => item.count);

/** What one site, or a whole round, came to: sent, skipped, blocked, left for the user, and the help share. */
function tally(sites: readonly RoundSiteReport[]) {
  return {
    sent: sum(sites, (s) => s.applied),
    unconfirmed: sum(sites, (s) => s.unconfirmed),
    skipped: sum(sites, (s) => counted(s.skipped)),
    blocked: sum(sites, (s) => counted(s.blocked)),
    notSent: sum(sites, (s) => counted(s.notSubmitted)),
    leftForYou: sum(sites, (s) => s.askedAndLeft + counted(s.notSubmitted.filter((n) => n.reason === "left_for_user"))),
    helped: sum(sites, (s) => s.neededHelp.jobs),
    opened: sum(sites, (s) => s.neededHelp.ofJobs),
  };
}

const n = (value: number, className?: string) => (
  <Mono className={cn("text-base font-medium", className)}>{value}</Mono>
);

function Tally({ sites, withHelp }: { sites: readonly RoundSiteReport[]; withHelp?: boolean }) {
  const t = tally(sites);
  return (
    <span className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
      <span>{n(t.sent, t.sent ? "text-seal" : undefined)} sent</span>
      <span>{n(t.skipped)} skipped</span>
      <span>{n(t.blocked)} blocked</span>
      {t.unconfirmed > 0 && <span className="text-seal">{n(t.unconfirmed)} unconfirmed</span>}
      {t.leftForYou > 0 && <span>{n(t.leftForYou)} left for you</span>}
      {withHelp && t.opened > 0 && (
        <span>
          {n(t.helped)} of {n(t.opened)} needed you <Mono>({percent(t.helped, t.opened)})</Mono>
        </span>
      )}
    </span>
  );
}

const windowText = (w: SearchWindow) => `${stamp(w.from)} → ${stamp(w.to)}`;

function stateLine(state: RoundSiteState, window: SearchWindow): ReactNode {
  if (state.state === "pending")
    return (
      <>
        Searching <Mono>{windowText(window)}</Mono>
      </>
    );
  if (state.state === "stopped")
    return (
      <>
        Not finished: {STOP_LABELS[state.reason]}. Its window stays at <Mono>{stamp(window.from)}</Mono>.
      </>
    );
  return (
    <>
      Searched <Mono>{windowText(window)}</Mono>
      {state.coverage.kind === "partial" && (
        <>
          {" "}
          · the site could not show <Mono>{windowText(state.coverage.uncovered)}</Mono>
        </>
      )}
      {state.notSearched.map((n) => (
        <span key={`${n.place} ${n.why}`} className="block">
          Not searched: <Bdi>{n.place}</Bdi>, {NOT_SEARCHED_LABELS[n.why]}.
        </span>
      ))}
    </>
  );
}

function Why({ site }: { site: RoundSiteReport }) {
  const lines = [
    ...site.skipped.map((s) => ({ text: reasonText(SKIP_LABELS, s.reason), count: s.count })),
    ...site.blocked.map((s) => ({ text: `Blocked: ${reasonText(BLOCK_LABELS, s.reason)}`, count: s.count })),
    ...site.notSubmitted.map((s) => ({ text: `Not sent: ${reasonText(NOT_SENT_LABELS, s.reason)}`, count: s.count })),
    ...(site.askedAndLeft ? [{ text: "Asked you, no answer yet", count: site.askedAndLeft }] : []),
    ...(site.leftOverAsLeads ? [{ text: "Kept for the next round (daily cap)", count: site.leftOverAsLeads }] : []),
  ];
  if (!lines.length) return null;
  const total = sum(lines, (line) => line.count);
  return (
    <Disclosure
      summary={
        <span className="text-muted-foreground text-sm">Why {plural(total, "job was", "jobs were")} not sent</span>
      }
    >
      <ul className="grid gap-0.5 text-sm">
        {lines.map((line) => (
          <li key={line.text}>
            {line.text} <Mono>×{line.count}</Mono>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

function SiteReport({ site, name }: { site: RoundSiteReport; name: Name }) {
  const help = site.neededHelp;
  return (
    <div className="grid gap-1 pt-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="font-semibold">
          <Bdi>{name(site.siteId)}</Bdi>
        </span>
        {site.state.state === "stopped" ? (
          <span className="text-seal text-sm font-semibold">
            <SealMark />
            Stopped
          </span>
        ) : (
          <Tally sites={[site]} />
        )}
      </div>
      <p className="text-muted-foreground text-sm">{stateLine(site.state, site.window)}</p>
      {help.ofJobs > 0 && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span>
            <Mono>
              {help.jobs} of {help.ofJobs}
            </Mono>{" "}
            {help.ofJobs === 1 ? "job" : "jobs"} needed you (<Mono>{percent(help.jobs, help.ofJobs)}</Mono>)
          </span>
          <Meter
            share={help.jobs / help.ofJobs}
            label={`${percent(help.jobs, help.ofJobs)} of jobs on ${name(site.siteId)} needed your help`}
          />
          {help.byKind.length > 0 && (
            <span className="text-muted-foreground">
              {help.byKind.map((k) => `${HELP_LABELS[k.kind]} ×${k.count}`).join(", ")}
            </span>
          )}
        </p>
      )}
      <Why site={site} />
    </div>
  );
}

function When({ label, round, report }: { label?: string; round: Round; report?: RoundReport }) {
  return (
    <div className="text-muted-foreground font-mono text-sm">
      {label && <div className="text-label text-foreground font-sans uppercase">{label}</div>}
      <div>{weekdayDate(round.startedAt)}</div>
      <div>
        {clockTime(round.startedAt)}
        {report && ` – ${clockTime(report.finishedAt)}`}
      </div>
      {report && report.rulesVersions.length > 0 && <div>rules v{report.rulesVersions.join(", v")}</div>}
    </div>
  );
}

const entry = "grid grid-cols-1 gap-x-8 gap-y-2 py-4 sm:grid-cols-[9rem_minmax(0,1fr)]";

function ReportBody({ report, name }: { report: RoundReport; name: Name }) {
  return (
    <div className="grid grid-cols-1">
      {report.uncovered.length > 0 && (
        <div className="border-destructive mb-2 grid gap-1 border-l-2 pl-4 text-sm">
          <p className="font-semibold">No search covered these days</p>
          {report.uncovered.map((u) => (
            <p key={`${u.siteId} ${u.window.from}`}>
              <Bdi>{name(u.siteId)}</Bdi>: <Mono>{windowText(u.window)}</Mono>
            </p>
          ))}
        </div>
      )}
      <List className="border-t-0 [&>*]:pb-3">
        {report.sites.map((site) => (
          <SiteReport key={site.siteId} site={site} name={name} />
        ))}
      </List>
    </div>
  );
}

function OpenRound({
  round,
  name,
  ref,
}: {
  round: Extract<Round, { status: "open" }>;
  name: Name;
  ref?: Ref<HTMLDivElement>;
}) {
  const word = { pending: "searching", finished: "finished", stopped: "stopped" } as const;
  return (
    <div ref={ref} className={entry}>
      <When label="Now" round={round} />
      <div className="grid gap-2">
        <h3 className="font-semibold">Round in progress</h3>
        <ul className="grid gap-1" aria-live="polite">
          {round.sites.map((site) => (
            <li key={site.siteId} className="grid gap-x-4 sm:grid-cols-[6rem_minmax(0,1fr)]">
              <Mono className="text-muted-foreground text-sm">{word[site.state.state]}</Mono>
              <span>
                <b className="font-semibold">
                  <Bdi>{name(site.siteId)}</Bdi>
                </b>
                <span className="text-muted-foreground text-sm"> · {stateLine(site.state, site.window)}</span>
              </span>
            </li>
          ))}
        </ul>
        <Note>
          A site's search window only moves forward when that site finishes. If the round stops now, the sites still
          searching start from where they were.
        </Note>
      </div>
    </div>
  );
}

/** Round history on Today: a round in progress, the last round open, older rounds folded to their tally. */
export function Rounds() {
  const rounds = useRounds();
  const sites = useSites();
  const [params] = useSearchParams();
  const focusedId = params.get("round");
  const names = new Map(sites.data?.map((view) => [view.site.id as string, view.site.name]));
  const name: Name = (siteId) => names.get(siteId) ?? siteId;

  if (rounds.isPending) return <LoadingBlock label="Loading round history" rows={3} />;
  if (rounds.isError)
    return <Alert tone="error">Round history could not be loaded. Reload the page to try again.</Alert>;
  if (rounds.data.length === 0)
    return (
      <EmptyState title="No rounds yet">
        <p>When your AI runs a round, what it sent, skipped and could not finish is written here.</p>
        <CopyField value="Run a shukatsu round" label="Say this to your AI" />
      </EmptyState>
    );
  const last = rounds.data.find((round) => round.status === "finished");
  return (
    <List className="border-t-0">
      {rounds.data.map((round) => {
        const here = round.id === focusedId ? scrollOnMount : undefined;
        if (round.status === "open") return <OpenRound key={round.id} ref={here} round={round} name={name} />;
        const report = round.report;
        if (round === last)
          return (
            <div key={round.id} ref={here} className={entry}>
              <When label="Last round" round={round} report={report} />
              <div className="grid gap-2">
                <Label className="sr-only">Totals</Label>
                <Tally sites={report.sites} withHelp />
                <ReportBody report={report} name={name} />
              </div>
            </div>
          );
        return (
          <div key={round.id} ref={here} className={entry}>
            <When round={round} report={report} />
            <Disclosure
              summary={<Tally sites={report.sites} withHelp />}
              defaultOpen={round.id === focusedId}
              className="-mt-3"
            >
              <ReportBody report={report} name={name} />
            </Disclosure>
          </div>
        );
      })}
    </List>
  );
}
