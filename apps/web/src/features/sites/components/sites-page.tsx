import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import type { Site, SiteGuide } from "@shukatsu/shared/domain";
import { andList, describeGuideChange, HELP_LABELS } from "@shukatsu/shared/rules/guide-changes";
import { type ReactNode, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Label, List, Mono, Note, PageHead, Section, Sheet } from "@/components/layouts/page";
import { MissingSite, SitePicker } from "@/components/site-picker";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { Choice } from "@/components/ui/choice";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { SealMark } from "@/components/ui/seal-mark";
import { LoadingBlock } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { calendarDay, shortDate, stamp } from "@/lib/format";
import { useSites } from "@/lib/queries";
import { cn } from "@/utils/cn";
import { moveToTitle } from "@/utils/move-to-title";
import { scrollOnMount } from "@/utils/scroll-on-mount";
import { useApproveGuide, useSetSiteEnabled } from "../api/sites";

type SiteView = { site: Site; guide: SiteGuide | null; previous: SiteGuide | null };

const SYNTAX = { works: "works", unreliable: "unreliable", not_supported: "not supported" } as const;
const WORKS = { yes: "Works", sometimes: "Sometimes", ignored_by_site: "Ignored by the site" } as const;
const SHOWN_ON = { result_card: "on the result card", job_page: "on the job page", nowhere: "nowhere" } as const;

/** What a site's guide needs from the user, if anything; the seal marks only those. */
function guideStatus({ guide }: SiteView): { text: string; need: boolean } {
  if (!guide) return { text: "No guide yet", need: true };
  if (guide.review.state === "needs_review") return { text: "Ready for your review", need: true };
  if (guide.review.state === "broken") return { text: "Needs research again", need: true };
  return { text: "Guide approved", need: false };
}

function Status({ need, children }: { need?: boolean; children: ReactNode }) {
  return need ? (
    <span className="text-seal text-sm font-semibold whitespace-nowrap">
      <SealMark />
      {children}
    </span>
  ) : (
    <span className="text-muted-foreground text-sm whitespace-nowrap">{children}</span>
  );
}

function whereItStands({ site, guide }: SiteView): ReactNode {
  const off = site.enabled ? null : " · off for rounds";
  if (guide?.review.state === "needs_review")
    return (
      <>
        {guide.version === 1 ? "Added" : "Guide changed"} <Mono>{shortDate(guide.createdAt)}</Mono> · not searched until
        you approve it{off}
      </>
    );
  if (site.searchedThrough.kind === "through")
    return (
      <>
        Searched through <Mono>{stamp(site.searchedThrough.at)}</Mono>
        {off}
      </>
    );
  return <>Never searched · the first round asks how far back to go{off}</>;
}

const external =
  "inline-flex max-w-full items-center gap-1.5 underline decoration-1 underline-offset-[0.2em] hover:decoration-2";

function GuideDetail({ guide }: { guide: SiteGuide }) {
  const c = guide.content;
  const kv: [string, ReactNode][] = [
    ["Search address", <Mono key="url">{c.searchUrl}</Mono>],
    [
      "Search words",
      `OR between words ${SYNTAX[c.querySyntax.booleanOr]}; quoted phrases ${SYNTAX[c.querySyntax.quotedPhrases]}.`,
    ],
    [
      "Date filters",
      c.dateFilters.length ? c.dateFilters.map((f) => f.label).join(", ") : "None; the newest postings are read first.",
    ],
    ["Posting date", `Shown ${SHOWN_ON[c.postedDateShownOn]}.`],
    ["Left to you", c.userSteps.length ? andList(c.userSteps.map((k) => HELP_LABELS[k])) : "Nothing"],
  ];
  return (
    <div className="grid grid-cols-1 gap-6">
      <dl className="grid grid-cols-1 sm:grid-cols-[10rem_minmax(0,1fr)]">
        {kv.map(([term, value]) => (
          <div key={term} className="border-border contents">
            <dt className="text-label text-muted-foreground border-border border-t pt-3 uppercase sm:pb-3">{term}</dt>
            <dd className="border-border pb-3 wrap-anywhere sm:border-t sm:pt-3">{value}</dd>
          </div>
        ))}
      </dl>
      {c.querySyntax.notes && <Note className="whitespace-pre-wrap">{c.querySyntax.notes}</Note>}
      {c.parameters.length > 0 && (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a narrow screen scrolls this table sideways, so it is a named Tab stop in every browser
        <section aria-label="Search parameters" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left">
            <thead className="text-label text-muted-foreground uppercase">
              <tr className="border-foreground border-b">
                <th className="py-2 pr-4 font-semibold">Parameter</th>
                <th className="py-2 pr-4 font-semibold">What it does</th>
                <th className="py-2 pr-4 font-semibold">Works</th>
                <th className="py-2 font-semibold">Verified</th>
              </tr>
            </thead>
            <tbody>
              {c.parameters.map((p) => (
                <tr key={p.name} className="border-border border-b align-top">
                  <td className="py-2.5 pr-4 font-mono text-sm">{p.name}</td>
                  <td className="py-2.5 pr-4">
                    {p.does}
                    {p.example && (
                      <div className="text-muted-foreground font-mono text-sm wrap-anywhere">{p.example}</div>
                    )}
                  </td>
                  <td className="py-2.5 pr-4 text-sm">{WORKS[p.works]}</td>
                  <td className="py-2.5 font-mono text-sm whitespace-nowrap">{calendarDay(p.lastVerified)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <div className="grid gap-2">
        <Label>Job ids on {c.jobId.hosts.join(", ")}</Label>
        <Note>Each address form must give the job's own id, so one job is never applied to twice.</Note>
        <List>
          {c.jobId.examples.map((example) => (
            <div key={example.url} className="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Mono className="text-sm">{example.url}</Mono>
              <span className="text-sm">
                id <Mono className="font-medium">{example.siteJobId}</Mono>
              </span>
            </div>
          ))}
        </List>
      </div>
      {c.pagination && (
        <div className="grid gap-1">
          <Label>Pages of results</Label>
          <p className="whitespace-pre-wrap">{c.pagination}</p>
        </div>
      )}
      {c.notes && (
        <div className="grid gap-1">
          <Label>Notes</Label>
          <p className="whitespace-pre-wrap">{c.notes}</p>
        </div>
      )}
      <div className="grid gap-1">
        <Label>Sources for this guide</Label>
        <ul className="grid list-disc gap-1 pl-5">
          {c.sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noreferrer noopener" className={external}>
                {source.title || <Mono>{source.url}</Mono>}
                <ArrowSquareOutIcon aria-hidden className="size-4 shrink-0" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>{" "}
              <span className="text-muted-foreground text-sm">
                read <Mono>{calendarDay(source.readOn)}</Mono>
              </span>
            </li>
          ))}
          <li>
            {c.tested.kind === "tested" ? (
              <>
                Test search on <Mono>{calendarDay(c.tested.on)}</Mono>: <Mono>{c.tested.resultsSeen}</Mono> results for
                “{c.tested.query}”
              </>
            ) : (
              "No test search was run."
            )}
          </li>
        </ul>
      </div>
    </div>
  );
}

function Approve({ view }: { view: SiteView & { guide: SiteGuide } }) {
  const approve = useApproveGuide();
  const [problem, setProblem] = useState<string | null>(null);
  async function run() {
    setProblem(null);
    try {
      const outcome = await approve.mutateAsync({ siteId: view.site.id, version: view.guide.version });
      if (outcome === "not_latest")
        setProblem("A newer version of this guide arrived. It is shown now: review it, then approve.");
      else if (outcome === "gone") setProblem("This guide is no longer there. Reload the page.");
    } catch {
      setProblem("The approval could not be saved. Check that Shukatsu is still running, then try again.");
    }
  }
  return (
    <div className="grid gap-3">
      <p>
        Approve it once the search address and the job ids look right. Until then, no round searches{" "}
        <Bdi>{view.site.name}</Bdi>.
      </p>
      <div>
        <Button onClick={run} busy={approve.isPending} busyLabel="Approving…">
          Approve this guide
        </Button>
      </div>
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
    </div>
  );
}

function RoundsToggle({ site }: { site: Site }) {
  const set = useSetSiteEnabled();
  // The box turns at once; a failed save turns it back.
  const [checked, setChecked] = useState(site.enabled);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => setChecked(site.enabled), [site.enabled]);
  return (
    <div className="grid gap-1">
      <Choice
        type="checkbox"
        checked={checked}
        disabled={set.isPending}
        onChange={async (event) => {
          const enabled = event.target.checked;
          setChecked(enabled);
          setSaid(null);
          try {
            await set.mutateAsync({ siteId: site.id, enabled });
            setSaid(enabled ? "Rounds search this site." : "Rounds skip this site until you turn it back on.");
          } catch {
            setChecked(!enabled);
            setSaid("The change could not be saved. Try again.");
          }
        }}
        label={`Search ${site.name} in rounds`}
      />
      <Note>
        At most <Mono>{site.pacing.dailyApplyCap}</Mono> applications a day.
        {site.pacing.resultPageGapSeconds && (
          <>
            {" "}
            Result pages open <Mono>{site.pacing.resultPageGapSeconds} s</Mono> apart, because this site limits bursts.
          </>
        )}
      </Note>
      <p role="status" className="min-h-6 text-sm">
        {said && <span className="animate-fade-in">{said}</span>}
      </p>
    </div>
  );
}

function SiteItem({ view, focused }: { view: SiteView; focused: boolean }) {
  const { site, guide, previous } = view;
  const status = guideStatus(view);
  const review = guide?.review.state === "needs_review";
  return (
    <Disclosure
      ref={focused ? scrollOnMount : undefined}
      defaultOpen={review || focused}
      summary={
        <span className="grid gap-0.5">
          <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-base font-semibold">
              <Bdi>{site.name}</Bdi>
            </span>
            <Status need={status.need}>{status.text}</Status>
            {site.origin === "added" && <Status>Added by you</Status>}
          </span>
          <span className="text-muted-foreground text-sm">{whereItStands(view)}</span>
        </span>
      }
    >
      {!guide && (
        <p>
          Ask your AI to research how <Bdi>{site.name}</Bdi> searches. Its guide then waits here for your review.
        </p>
      )}
      {guide?.review.state === "broken" && (
        <div className="border-destructive grid gap-1 border-l-2 pl-4" role="alert">
          <p className="font-semibold">This guide stopped working in a round.</p>
          {guide.review.note && <p className="whitespace-pre-wrap">{guide.review.note}</p>}
          <p>Ask your AI to research the site again. Nothing on it is searched until a new guide is approved.</p>
        </div>
      )}
      {guide && review && (
        <div className="grid gap-2">
          <Label>
            What changed in version <Mono>{guide.version}</Mono>
          </Label>
          <ul className="grid list-disc gap-1 pl-5">
            {describeGuideChange(previous?.content ?? null, guide.content).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {guide && <GuideDetail guide={guide} />}
      {guide && review && <Approve view={{ ...view, guide }} />}
      <RoundsToggle site={site} />
    </Disclosure>
  );
}

/** Sites that need the user first, then by name. */
const order = (a: SiteView, b: SiteView) =>
  Number(guideStatus(b).need) - Number(guideStatus(a).need) || a.site.name.localeCompare(b.site.name);

export function SitesPage() {
  const sites = useSites();
  const [params] = useSearchParams();
  const focusedId = params.get("site");
  const noneOn = Boolean(sites.data?.length) && !sites.data?.some(({ site }) => site.enabled);
  const waiting = sites.data?.filter((view) => guideStatus(view).need).length ?? 0;
  return (
    <>
      <PageHead title="Sites">
        <p>
          Where your AI searches, in your own signed-in browser. Each site has a guide to how its search works. A guide
          holds search syntax only; what to apply to lives in your rules.
        </p>
      </PageHead>
      <Sheet>
        {noneOn && (
          <Section title="Choose your sites">
            <p className="max-w-measure">
              <SealMark />
              Rounds have nothing to search until you tick a site.
            </p>
            <SitePicker
              saveLabel="Save my sites"
              onSaved={() => {
                toast("Your sites are saved.");
                requestAnimationFrame(moveToTitle);
              }}
            />
          </Section>
        )}
        <Section
          title="Your sites"
          count={sites.data?.length}
          aside={
            waiting > 0 && (
              <span className={cn("text-seal text-sm font-semibold")}>
                <SealMark />
                {waiting} need you
              </span>
            )
          }
        >
          {sites.isPending ? (
            <LoadingBlock label="Loading your sites" rows={4} />
          ) : sites.isError ? (
            <Alert tone="error">Your sites could not be loaded. Reload the page to try again.</Alert>
          ) : sites.data.length === 0 ? (
            <EmptyState title="No sites yet">
              <p>The job sites your AI searches appear here, each with its guide and how far back it has searched.</p>
            </EmptyState>
          ) : (
            <List className="border-t-0">
              {[...sites.data].sort(order).map((view) => (
                <SiteItem key={view.site.id} view={view} focused={view.site.id === focusedId} />
              ))}
            </List>
          )}
        </Section>
        <Section title="Add a site">
          <MissingSite />
        </Section>
      </Sheet>
    </>
  );
}
