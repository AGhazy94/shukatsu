import type { ApplicationRow } from "@shukatsu/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link as RouterLink } from "react-router";
import { Dateline, Item, List, Mono, PageHead, Section, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { buttonClass } from "@/components/ui/button";
import { SealMark } from "@/components/ui/seal-mark";
import { LoadingBlock } from "@/components/ui/skeleton";
import { paths } from "@/config/paths";
import { daysUntil, dayTime, fullDate, plural, stamp } from "@/lib/format";
import { useApplications, useRules, useSites } from "@/lib/queries";
import { cn } from "@/utils/cn";
import { Rounds } from "./rounds";
import { Settle } from "./settle";

const SOON = 14 * 24 * 3600 * 1000;
const CLOSED = new Set(["rejected", "withdrawn"]);

type Need =
  | { kind: "unconfirmed"; row: ApplicationRow }
  | { kind: "deadline"; row: ApplicationRow; at: string; what: string };

/** Submitted but unconfirmed first, then deadlines in the next 14 days, soonest first. */
function needsYou(rows: ApplicationRow[], now: number): Need[] {
  const unconfirmed = rows
    .filter((row) => row.stage === "submitting")
    .map((row) => ({ kind: "unconfirmed", row }) as const);
  const deadlines = rows
    .flatMap((row) => {
      if (row.deadline.kind !== "due" || CLOSED.has(row.stage)) return [];
      const at = new Date(row.deadline.at).getTime();
      return at >= now && at <= now + SOON
        ? [{ kind: "deadline", row, at: row.deadline.at, what: row.deadline.what } as const]
        : [];
    })
    .sort((a, b) => a.at.localeCompare(b.at));
  return [...unconfirmed, ...deadlines];
}

function Kind({ need, children }: { need?: boolean; children: ReactNode }) {
  return <div className={cn("text-label uppercase", need ? "text-seal" : "text-muted-foreground")}>{children}</div>;
}

function NeedItem({ need, now, onSettled }: { need: Need; now: number; onSettled: (sent: boolean) => void }) {
  const { row } = need;
  const open = (
    <div className="flex flex-wrap gap-2">
      {/* Every deadline reads "Open in tracker"; a screen reader's link list says which job each opens */}
      <RouterLink
        to={paths.application.getHref(row.id)}
        aria-label={`Open in tracker: ${row.title}, ${row.company}`}
        className={buttonClass("text", "-ml-2")}
      >
        Open in tracker
      </RouterLink>
    </div>
  );
  if (need.kind === "unconfirmed")
    return (
      <Item roomy>
        <Kind need>
          <SealMark />
          Submitted, unconfirmed
        </Kind>
        <div>
          <b className="font-semibold">
            <Bdi>{row.title}</Bdi>
          </b>
          , <Bdi>{row.company}</Bdi>
          <div className="text-muted-foreground text-sm">
            Submit clicked <Mono>{stamp(row.updatedAt)}</Mono>, but no confirmation page was seen
          </div>
        </div>
        <Settle row={row} onSettled={onSettled} />
      </Item>
    );
  const days = daysUntil(need.at, now);
  return (
    <Item roomy>
      <Kind>
        Deadline · <Mono className="text-sm font-medium tracking-normal normal-case">{dayTime(need.at)}</Mono>
      </Kind>
      <div>
        <b className="font-semibold">
          <Bdi>{need.what || "Deadline"}</Bdi>
        </b>
        , <Bdi>{row.company}</Bdi>
        <div className="text-muted-foreground text-sm">
          <Bdi>{row.title}</Bdi> ·{" "}
          {days === 0 ? (
            "today"
          ) : (
            <>
              in <Mono>{plural(days, "day")}</Mono>
            </>
          )}
        </div>
      </div>
      {open}
    </Item>
  );
}

/** A settled claim keeps its place with what was recorded, until the page is left. */
function SettledItem({ row, sent }: { row: ApplicationRow; sent: boolean }) {
  const said = useRef<HTMLParagraphElement>(null);
  // The answered buttons are gone, so focus lands on what was recorded instead of falling to the page.
  useEffect(() => said.current?.focus(), []);
  return (
    <Item roomy>
      <div>
        <b className="font-semibold">
          <Bdi>{row.title}</Bdi>
        </b>
        , <Bdi>{row.company}</Bdi>
      </div>
      <p ref={said} tabIndex={-1} role="status" className="animate-fade-in text-sm">
        {sent ? (
          <>
            <span className="text-seal font-semibold">
              <SealMark className="animate-stamp" />
              Marked as applied.
            </span>{" "}
            It is in your{" "}
            <RouterLink
              to={paths.application.getHref(row.id)}
              className="underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
            >
              tracker
            </RouterLink>
            .
          </>
        ) : (
          <span className="text-muted-foreground">Marked as not sent. Your AI may try it again in the next round.</span>
        )}
      </p>
    </Item>
  );
}

const SETUP = {
  rules: {
    kind: "No rules yet",
    text: "Your AI cannot start a round until your rules say which jobs it may apply to, and how.",
    link: "Set your rules",
    to: paths.rules.path,
  },
  sites: {
    kind: "No job sites chosen",
    text: "Your AI has nothing to search until you choose at least one job site.",
    link: "Choose your sites",
    to: paths.sites.path,
  },
} as const;

/** What setup still has to give before any round can start. */
function useMissingSetup(): (keyof typeof SETUP)[] {
  const rules = useRules().data;
  const sites = useSites().data;
  return [
    ...(rules?.state === "not_set" ? (["rules"] as const) : []),
    ...(sites && !sites.some(({ site }) => site.enabled) ? (["sites"] as const) : []),
  ];
}

function SetupItem({ missing }: { missing: keyof typeof SETUP }) {
  const { kind, text, link, to } = SETUP[missing];
  return (
    <Item roomy>
      <Kind need>
        <SealMark />
        {kind}
      </Kind>
      <p>{text}</p>
      <div>
        <RouterLink to={to} className={buttonClass("secondary")}>
          {link}
        </RouterLink>
      </div>
    </Item>
  );
}

function NeedsYou() {
  const applications = useApplications();
  const missing = useMissingSetup();
  const [settled, setSettled] = useState<{ row: ApplicationRow; sent: boolean }[]>([]);
  const now = Date.now();
  const done = new Set(settled.map((s) => s.row.id));
  const needs = applications.data ? needsYou(applications.data, now).filter((need) => !done.has(need.row.id)) : [];
  return (
    <Section title="Needs you" count={applications.data ? missing.length + needs.length : undefined}>
      {applications.isPending ? (
        <LoadingBlock label="Loading what needs you" rows={2} />
      ) : applications.isError ? (
        <Alert tone="error">What needs you could not be loaded. Reload the page to try again.</Alert>
      ) : missing.length + needs.length === 0 && settled.length === 0 ? (
        <p>Nothing needs you right now.</p>
      ) : (
        <List className="border-t-0">
          {missing.map((what) => (
            <SetupItem key={what} missing={what} />
          ))}
          {settled.map(({ row, sent }) => (
            <SettledItem key={`settled-${row.id}`} row={row} sent={sent} />
          ))}
          {needs.map((need) => (
            <NeedItem
              key={`${need.kind}-${need.row.id}`}
              need={need}
              now={now}
              onSettled={(sent) => setSettled((before) => [...before, { row: need.row, sent }])}
            />
          ))}
        </List>
      )}
    </Section>
  );
}

export function TodayPage() {
  return (
    <>
      <PageHead title="Today">
        <Dateline>{fullDate(new Date())}</Dateline>
      </PageHead>
      <Sheet>
        <NeedsYou />
        <Section title="Rounds" aside={<span className="text-muted-foreground text-sm">Newest first</span>}>
          <Rounds />
        </Section>
      </Sheet>
    </>
  );
}
