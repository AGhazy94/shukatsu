import {
  type HelpKind,
  HIRING_STAGES,
  type MissedSearch,
  type NotSearched,
  type Round,
  type RoundId,
  type RoundReport,
  type RoundSite,
  type RoundSiteReport,
  RULES_SECTIONS,
  type SearchedPlace,
  type SiteId,
  type SiteNotSearchable,
  type SiteSearches,
  type UtcDateTime,
} from "@shukatsu/shared/domain";
import { keysForUrls, normaliseUrl } from "@shukatsu/shared/rules/identity";
import { missingSearches, searchesFor } from "@shukatsu/shared/rules/searches";
import { chooseSearchFilter, planSearchWindow, windowCoverage } from "@shukatsu/shared/rules/windows";
import type { ToolError, ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { Database, Reader, Writer } from "@/lib/db/database";
import { answersByAi } from "@/modules/answers/answers.service";
import { claimsSince, roundApplications, unconfirmed } from "@/modules/applications/applications.service";
import { roundLeftovers, saveRoundLeftover } from "@/modules/leads/leads.service";
import { readProfile, readRules } from "@/modules/profile/profile.service";
import {
  addRoundSite,
  closeRound,
  endRoundSite,
  findRound,
  findRoundSite,
  insertRound,
  lastSearches,
  listRounds as listStoredRounds,
  openRound,
  type PlannedSite,
  reopenRoundSite,
  replanRoundSite,
  roundSites,
  type StoredRoundSite,
} from "@/modules/rounds/rounds.service";
import { recordScreening, roundScreenings } from "@/modules/screenings/screenings.service";
import {
  findSite,
  guideVersion,
  jobIdRules,
  latestGuide,
  listSites,
  markGuideBroken,
  moveSearchedThrough,
} from "@/modules/sites/sites.service";

const DAY_MS = 86_400_000;
const dayBefore = (now: UtcDateTime) => new Date(Date.parse(now) - DAY_MS).toISOString() as UtcDateTime;

const notOnboarded = (): { error: Extract<ToolError<"start_round">, { code: "not_onboarded" }> } => ({
  error: {
    code: "not_onboarded",
    message: "No rules are saved yet. Run onboarding first.",
    missing: [...RULES_SECTIONS],
  },
});

/** What the rules in force now want searched on this site, as the guide the round started with describes it. */
function toSearch(r: Reader, site: Pick<StoredRoundSite, "siteId" | "guideVersion">): SiteSearches {
  const rules = readRules(r);
  const guide = guideVersion(r, site.siteId, site.guideVersion);
  if (rules.state !== "set" || !guide) return { words: [], places: [], notCovered: [] };
  const { country } = readProfile(r).facts.identity;
  return searchesFor(rules.rules, guide.content.coverage, country.state === "answered" ? country.value : null);
}

function toRoundSite(r: Reader, { leftOut: _, ...site }: StoredRoundSite, now: UtcDateTime): RoundSite {
  const stored = findSite(r, site.siteId);
  return {
    ...site,
    toSearch: toSearch(r, site),
    pacing: stored?.pacing ?? { dailyApplyCap: 1 },
    claimsLast24h: claimsSince(r, site.siteId, dayBefore(now)).count,
  };
}

/** Why a site cannot join the round, or the window and filter it searches with. Every window ends when the round started. */
function planSite(
  r: Reader,
  siteId: SiteId,
  to: UtcDateTime,
  lookBackDays: number | undefined,
): SiteNotSearchable | PlannedSite {
  const site = findSite(r, siteId);
  if (!site) return { reason: "unknown_site", siteId };
  if (!site.enabled) return { reason: "disabled", siteId };
  const guide = latestGuide(r, siteId);
  if (!guide) return { reason: "no_guide", siteId };
  if (guide.review.state === "needs_review")
    return { reason: "guide_needs_review", siteId, guideVersion: guide.version };
  if (guide.review.state === "broken") return { reason: "guide_broken", siteId, guideVersion: guide.version };
  const lookBack = lookBackDays ? { kind: "days" as const, days: lookBackDays } : { kind: "not_given" as const };
  let plan = planSearchWindow(site.searchedThrough, to, lookBack);
  // A future time is ignored: the user's look-back replaces it, as on a first search.
  if (plan.kind === "in_future") {
    if (!lookBackDays) return { reason: "searched_through_in_future", siteId, stored: plan.stored };
    plan = planSearchWindow({ kind: "never" }, to, lookBack);
  }
  if (plan.kind !== "window") return { reason: "first_search_needs_look_back", siteId };
  const ignored = new Set(guide.content.parameters.filter((p) => p.works === "ignored_by_site").map((p) => p.name));
  const filters = guide.content.dateFilters.filter((f) => !ignored.has(f.parameter));
  return {
    siteId,
    guideVersion: guide.version,
    window: plan.window,
    firstSearch: plan.firstSearch,
    leftOut: plan.leftOut,
    filter: chooseSearchFilter(filters, plan.window),
  };
}

const MISSED_DAYS = 30;

/** What each site's last finished search left out, unless this round's window already reaches it or the postings are old. */
function missedSearches(r: Reader, inRound: readonly StoredRoundSite[], now: UtcDateTime): MissedSearch[] {
  const oldest = new Date(Date.parse(now) - MISSED_DAYS * DAY_MS).toISOString();
  return lastSearches(r)
    .flatMap((last): MissedSearch[] => {
      if (last.state.state !== "finished") return [];
      const { coverage, notSearched } = last.state;
      const places = [...new Set(notSearched.filter((n) => n.why !== "no_such_place").map((n) => n.place))];
      return [
        ...(last.leftOut ? [{ siteId: last.siteId, window: last.leftOut, places: [] }] : []),
        ...(coverage.kind === "partial" ? [{ siteId: last.siteId, window: coverage.uncovered, places: [] }] : []),
        ...(places.length ? [{ siteId: last.siteId, window: last.window, places }] : []),
      ];
    })
    .filter(({ siteId, window }) => {
      const site = inRound.find((s) => s.siteId === siteId);
      const reached = site && (site.state.state === "finished" || site.window.from <= window.from);
      return !reached && window.to > oldest;
    });
}

/** Opens the round, or resumes the open one, adds the sites it lacks and reopens a stopped site the caller names. Nothing here moves a `searched_through`. */
export function startRound(db: Database, input: ToolInput<"start_round">, client = ""): ToolOutcome<"start_round"> {
  const now = db.now();
  return db.write((w) => {
    const rules = readRules(w);
    if (rules.state !== "set") return notOnboarded();
    const open = openRound(w);
    const wanted =
      input.sites.kind === "all_enabled"
        ? listSites(w)
            .filter((s) => s.enabled)
            .map((s) => s.id)
        : [...new Set(input.sites.siteIds)];
    if (!open && !wanted.length)
      return {
        error: {
          code: "no_sites_chosen",
          message:
            "The user has not chosen any job site yet. Show them the sites in get_profile `sites`, ask which to search and whether another is missing, then save_sites and start again.",
        },
      };
    const lookBack = new Map(input.lookBack.map((l) => [l.siteId, l.days]));
    const round = open ?? insertRound(w, now, client);
    const present = new Set(roundSites(w, round.id).map((s) => s.siteId));
    const notSearchable: SiteNotSearchable[] = [];
    for (const siteId of wanted) {
      if (present.has(siteId)) {
        if (input.sites.kind === "only") reopenRoundSite(w, round.id, siteId);
        const days = lookBack.get(siteId);
        const plan = days ? planSite(w, siteId, round.startedAt, days) : null;
        if (plan && !("reason" in plan)) replanRoundSite(w, round.id, plan);
        continue;
      }
      const plan = planSite(w, siteId, round.startedAt, lookBack.get(siteId));
      if ("reason" in plan) notSearchable.push(plan);
      // Two rounds in the same millisecond leave nothing to search.
      else if (plan.window.from < plan.window.to) addRoundSite(w, round.id, plan);
    }
    return {
      result: {
        kind: "round",
        roundId: round.id,
        resumed: Boolean(open),
        startedAt: round.startedAt,
        rulesVersion: rules.version,
        sites: roundSites(w, round.id).map((s) => toRoundSite(w, s, now)),
        notSearchable,
        unconfirmed: unconfirmed(w),
        leftOver: roundLeftovers(w),
        missed: missedSearches(w, roundSites(w, round.id), now),
      },
    };
  });
}

type PendingSite = { kind: "pending"; site: StoredRoundSite };

/** The site's pending row in an open round, or the error a round tool returns. */
function pendingSite(
  r: Reader,
  roundId: RoundId,
  siteId: SiteId,
):
  | PendingSite
  | { error: Extract<ToolError<"finish_site">, { code: "round_not_open" | "site_not_pending_in_round" }> } {
  const round = findRound(r, roundId);
  if (!round?.open) return { error: { code: "round_not_open", message: "This round is not open.", roundId } };
  const site = findRoundSite(r, roundId, siteId);
  const state = site ? site.state.state : "absent";
  if (!site || state !== "pending")
    return {
      error: {
        code: "site_not_pending_in_round",
        message: "This site is not waiting to be searched in this round.",
        roundId,
        siteId,
        state: state as "absent" | "finished" | "stopped",
      },
    };
  return { kind: "pending", site };
}

/** Ends one site's search; only `searched` moves its `searched_through`, to the end of its window. */
export function finishSite(db: Database, input: ToolInput<"finish_site">): ToolOutcome<"finish_site"> {
  const now = db.now();
  return db.write((w) => {
    const pending = pendingSite(w, input.roundId, input.siteId);
    if ("error" in pending) return pending;
    const { site } = pending;
    const { outcome } = input;
    if (outcome.kind === "stopped") {
      const { reason } = outcome;
      if ((reason === "needs_sign_in" || reason === "bot_check") && !outcome.userSaid?.trim())
        return {
          error: {
            code: "ask_user_first",
            message:
              "Only the user can clear a sign-in page or a bot check. Leave the tab open, ask them to clear it, then go on with this site. If they choose to skip it, call again with their answer in userSaid. If they have not answered yet, leave the site pending and go on with the others.",
            siteId: input.siteId,
            reason,
          },
        };
      endRoundSite(w, input.roundId, input.siteId, { kind: "stopped", reason: outcome.reason }, input.help, now);
      if (outcome.reason === "guide_broken") markGuideBroken(w, input.siteId, site.guideVersion, outcome.note, now);
    } else {
      const reached = outcome.reachedBackTo;
      let uncovered = null;
      if (reached.kind === "only_to") {
        if (reached.at < site.window.from || reached.at > site.window.to)
          return {
            error: {
              code: "reached_back_outside_window",
              message: "The oldest date shown must lie inside this site's window.",
              window: site.window,
            },
          };
        const coverage = windowCoverage(site.window, reached.at);
        uncovered = coverage.kind === "partial" ? coverage.uncovered : null;
      }
      const needed = toSearch(w, site);
      const notSearched: NotSearched[] = (outcome.notSearched ?? []).map((n) => ({
        ...n,
        words: n.words?.length ? n.words : needed.words,
      }));
      const count = (searches: readonly SearchedPlace[]) => searches.reduce((n, s) => n + s.words.length, 0);
      const notRun = missingSearches(needed, outcome.searches);
      const nothingRan = notRun.length > 0 && count(notRun) === needed.places.length * needed.words.length;
      const missing = nothingRan ? notRun : missingSearches(needed, [...outcome.searches, ...notSearched]);
      if (missing.length)
        return {
          error: {
            code: "searches_missing",
            message:
              "These searches have not run to their last result page. Run them and call again. A place or words the site cannot search go in notSearched, once at least one search ran. Otherwise end the site as stopped.",
            missing,
          },
        };
      endRoundSite(w, input.roundId, input.siteId, { kind: "finished", uncovered, notSearched }, input.help, now);
      moveSearchedThrough(w, input.siteId, site.window.to);
    }
    const ended = findRoundSite(w, input.roundId, input.siteId) as StoredRoundSite;
    const searchedThrough = findSite(w, input.siteId)?.searchedThrough ?? { kind: "never" as const };
    return { result: { kind: "site_ended", siteId: input.siteId, state: ended.state, searchedThrough } };
  });
}

/** Records the jobs a round passed over; jobs over a daily cap are kept as leads for the next round. */
export function skipJob(db: Database, input: ToolInput<"skip_job">): ToolOutcome<"skip_job"> {
  const now = db.now();
  return db.write((w) => {
    const pending = pendingSite(w, input.roundId, input.siteId);
    if ("error" in pending) return pending;
    const rules = jobIdRules(w);
    let skipped = 0;
    let leftOver = 0;
    for (const job of input.jobs) {
      const key = keysForUrls(rules, [job.url]).keys.find((k) => k.siteId === input.siteId) ?? null;
      const urlNorm = normaliseUrl(job.url);
      const company = job.employer.kind === "named" ? job.employer.name : job.employer.shownAs;
      recordScreening(w, {
        roundId: input.roundId,
        job: {
          siteId: input.siteId,
          siteJobId: key?.siteJobId ?? null,
          url: job.url,
          urlNorm,
          company,
          title: job.title,
        },
        detail:
          job.why.kind === "skipped"
            ? { outcome: "skipped", reason: job.why.reason, note: job.why.note }
            : { outcome: "left_over" },
        rulesVersion: null,
        applicationId: null,
        now,
      });
      if (job.why.kind === "skipped") skipped++;
      else {
        leftOver++;
        saveRoundLeftover(w, {
          siteId: input.siteId,
          siteJobId: key?.siteJobId ?? urlNorm,
          url: job.url,
          company,
          title: job.title,
          now,
        });
      }
    }
    return { result: { kind: "recorded", skipped, leftOverAsLeads: leftOver } };
  });
}

const counted = (items: readonly string[]) =>
  [...items.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())]
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .map(([reason, count]) => ({ reason, count }));

const hiring = new Set<string>(HIRING_STAGES);

/** The round's report, read from the database: never the AI's own arithmetic. */
function report(r: Reader, roundId: RoundId): RoundReport {
  const round = findRound(r, roundId);
  if (!round?.finishedAt) throw new Error(`round ${roundId} is not finished`);
  const screenings = roundScreenings(r, roundId);
  const applications = roundApplications(r, roundId);
  const sites = roundSites(r, roundId);
  const claimedUrls = new Set(screenings.filter((s) => s.detail.outcome === "claimed").map((s) => s.urlNorm));
  const helpOf = new Map(applications.map((a) => [a.id, a.help]));
  const siteReport = (site: StoredRoundSite): RoundSiteReport => {
    const mine = screenings.filter((s) => s.siteId === site.siteId);
    const claimed = applications.filter((a) => a.siteId === site.siteId);
    // Every job the round opened on this site, once, with what the user had to do for it.
    const jobs = new Map<string, Set<HelpKind>>();
    for (const s of mine) {
      if (s.detail.outcome === "left_over") continue;
      const help = jobs.get(s.jobKey) ?? new Set<HelpKind>();
      jobs.set(s.jobKey, help);
      if (s.detail.outcome === "skipped" && s.detail.reason === "needs_account") help.add("sign_in");
      for (const kind of s.applicationId ? (helpOf.get(s.applicationId) ?? []) : []) help.add(kind);
    }
    const helped = [...jobs.values()].filter((help) => help.size > 0);
    return {
      siteId: site.siteId,
      window: site.window,
      state: site.state,
      applied: claimed.filter((a) => hiring.has(a.stage)).length,
      unconfirmed: claimed.filter((a) => a.stage === "submitting").length,
      notSubmitted: counted(
        claimed.flatMap((a) => (a.stage === "saved" && a.notSubmitted !== "none" ? [a.notSubmitted] : [])),
      ).slice(0, 20),
      blocked: counted(mine.flatMap((s) => (s.detail.outcome === "blocked" ? [s.detail.reason.code] : []))).slice(
        0,
        30,
      ),
      skipped: counted(mine.flatMap((s) => (s.detail.outcome === "skipped" ? [s.detail.reason] : []))).slice(0, 30),
      askedAndLeft: new Set(
        mine
          .filter((s) => s.detail.outcome === "ask" && !s.resolved && !claimedUrls.has(s.urlNorm))
          .map((s) => s.urlNorm),
      ).size,
      leftOverAsLeads: mine.filter((s) => s.detail.outcome === "left_over").length,
      neededHelp: {
        jobs: helped.length,
        ofJobs: jobs.size,
        byKind: counted(helped.flatMap((help) => [...help])).map(({ reason, count }) => ({
          kind: reason as HelpKind,
          count,
        })),
      },
    };
  };
  return {
    roundId,
    startedAt: round.startedAt,
    finishedAt: round.finishedAt,
    rulesVersions: [
      ...new Set(screenings.flatMap((s) => (s.detail.outcome === "claimed" && s.rulesVersion ? [s.rulesVersion] : []))),
    ]
      .sort((a, b) => a - b)
      .slice(0, 50),
    sites: sites.map(siteReport),
    uncovered: sites
      .flatMap((s) =>
        s.state.state === "finished"
          ? [
              ...(s.leftOut ? [{ siteId: s.siteId, window: s.leftOut }] : []),
              ...(s.state.coverage.kind === "partial"
                ? [{ siteId: s.siteId, window: s.state.coverage.uncovered }]
                : []),
            ]
          : [],
      )
      .slice(0, 60),
  };
}

/** Closes the round, stopping sites still pending as `round_closed`, and reports it; again on a closed round, it reports. */
export function finishRound(db: Database, input: ToolInput<"finish_round">): ToolOutcome<"finish_round"> {
  const now = db.now();
  return db.write((w: Writer) => {
    const round = findRound(w, input.roundId);
    if (!round)
      return { error: { code: "not_found", message: "No round has this id.", what: "round", id: input.roundId } };
    if (round.open) closeRound(w, round.id, now);
    const answersToCheck = answersByAi(w, round.startedAt, round.finishedAt ?? now);
    return { result: { kind: "finished", report: report(w, round.id), answersToCheck } };
  });
}

/** Round history for the app, newest first: an open round with its sites as they stand, a finished one with its report. */
export function listRounds(db: Database, limit = 50): Round[] {
  const now = db.now();
  return db.read((r) =>
    listStoredRounds(r, limit).map(
      (round): Round =>
        round.open
          ? {
              status: "open",
              id: round.id,
              startedAt: round.startedAt,
              sites: roundSites(r, round.id).map((site) => toRoundSite(r, site, now)),
            }
          : { status: "finished", id: round.id, startedAt: round.startedAt, report: report(r, round.id) },
    ),
  );
}
