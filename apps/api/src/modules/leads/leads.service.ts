import type {
  ApplicationId,
  Ats,
  CountryCode,
  CurrencyCode,
  HttpUrl,
  JobPay,
  JobPlace,
  Lead,
  LeadId,
  UtcDateTime,
  WatchedCompany,
} from "@shukatsu/shared/domain";
import { normCompany, normTitle, titleTokens } from "@shukatsu/shared/rules/identity";
import type { Database, Reader, Row, Writer } from "@/lib/db/database";
import { newId } from "@/lib/ids";
import { fromJson } from "@/lib/json";
import type { FeedName, JobLead, Profile } from "@/modules/leads/feed-types";
import { dedupeKey, mergeLeads } from "./merge";
import { rankLeads } from "./rank";
import { DEFAULT_FX, type Fetch, type FxTable, type LeadDraft } from "./sources/common";
import { SOURCES } from "./sources/index";

const FETCH_TTL_MS = 3600_000;
const OPEN_FOR_DAYS = 45;
const MAX_WORDINGS = 5;
const MAX_BOARDS = 20;
const RANK_POOL = 500;
const KEPT_MATCHES = 100;

/** The `leads.details` column: everything about a feed lead that has no column of its own. */
type LeadDetails = Pick<
  JobLead,
  | "sourceUrl"
  | "attribution"
  | "companySlug"
  | "locations"
  | "countries"
  | "workplace"
  | "remoteRegions"
  | "timezones"
  | "seniority"
  | "employmentType"
  | "salary"
  | "tags"
  | "descriptionText"
  | "expiresAt"
> & { board: string | null; reasons: string[]; gaps: string[]; blockers: string[] };

const iso = (value: string) => new Date(value).toISOString() as UtcDateTime;

/** A stored feed row as the ranking and merging code read it. */
function toJobLead(row: Row): JobLead & { board: string | null } {
  const d = fromJson<LeadDetails>(row.details);
  return {
    id: String(row.id),
    source: row.source as FeedName,
    sourceId: String(row.source_job_id),
    sourceUrl: d.sourceUrl,
    applyUrl: String(row.url),
    attribution: d.attribution,
    title: String(row.title),
    company: String(row.company),
    companySlug: d.companySlug,
    locations: d.locations,
    countries: d.countries,
    workplace: d.workplace,
    remoteRegions: d.remoteRegions,
    timezones: d.timezones,
    seniority: d.seniority,
    employmentType: d.employmentType,
    salary: d.salary,
    tags: d.tags,
    descriptionText: d.descriptionText,
    postedAt: String(row.posted_at ?? row.fetched_at),
    expiresAt: d.expiresAt,
    fetchedAt: String(row.fetched_at),
    closedAt: row.closed_at === null ? null : String(row.closed_at),
    dedupeKey: String(row.dedupe_key),
    board: d.board,
  };
}

const COUNTRY = /^[A-Z]{2}$/;

function place(lead: JobLead): JobPlace {
  const countries = lead.countries.filter((c) => COUNTRY.test(c)) as CountryCode[];
  if (lead.workplace === "remote")
    return {
      kind: "remote",
      openTo: countries.length
        ? { kind: "countries", countries }
        : lead.remoteRegions.some((r) => /worldwide|anywhere/i.test(r))
          ? { kind: "anywhere" }
          : { kind: "not_stated" },
    };
  const [country] = countries;
  if ((lead.workplace === "hybrid" || lead.workplace === "onsite") && country)
    return { kind: "in_person", mode: lead.workplace, country, city: (lead.locations[0] ?? "").slice(0, 80) };
  return { kind: "unclear" };
}

function pay(lead: JobLead): JobPay {
  const s = lead.salary;
  const upTo = s?.max ?? s?.min;
  if (!s || upTo === null || upTo === undefined || !s.currency || !/^[A-Z]{3}$/.test(s.currency))
    return { kind: "not_stated" };
  if (s.period !== "hour" && s.period !== "month" && s.period !== "year") return { kind: "not_stated" };
  return { kind: "stated", currency: s.currency as CurrencyCode, period: s.period, upTo };
}

export function toLead(row: Row): Lead {
  const job = toJobLead(row);
  const d = fromJson<LeadDetails>(row.details);
  return {
    id: row.id as LeadId,
    source:
      row.source_kind === "round"
        ? { kind: "round", siteId: row.source as never, siteJobId: row.source_job_id as never }
        : { kind: "feed", feed: row.source as FeedName, sourceJobId: String(row.source_job_id) },
    url: row.url as HttpUrl,
    company: String(row.company),
    title: String(row.title),
    posting: d.descriptionText ? { kind: "text", text: d.descriptionText.slice(0, 100_000) } : { kind: "not_read" },
    place: place(job),
    pay: pay(job),
    attribution: d.attribution.slice(0, 6).map((a) => ({ name: a.name.slice(0, 80), url: a.url as HttpUrl })),
    rank:
      row.score === null
        ? { kind: "not_ranked" }
        : { kind: "ranked", score: Number(row.score), reasons: d.reasons.slice(0, 10).map((r) => r.slice(0, 200)) },
    posted: row.posted_at ? { kind: "at", at: row.posted_at as UtcDateTime } : { kind: "unknown" },
    decision:
      row.decision === "saved" && row.application_id
        ? { kind: "saved", applicationId: row.application_id as ApplicationId }
        : row.decision === "skipped"
          ? { kind: "skipped" }
          : { kind: "new" },
    fetchedAt: row.fetched_at as UtcDateTime,
  };
}

function details(
  lead: Omit<LeadDraft, "board">,
  board: string | null,
  rank?: Pick<LeadDetails, "reasons" | "gaps" | "blockers">,
): string {
  const d: LeadDetails = {
    sourceUrl: lead.sourceUrl,
    attribution: lead.attribution,
    companySlug: lead.companySlug,
    locations: lead.locations,
    countries: lead.countries,
    workplace: lead.workplace,
    remoteRegions: lead.remoteRegions,
    timezones: lead.timezones,
    seniority: lead.seniority,
    employmentType: lead.employmentType,
    salary: lead.salary,
    tags: lead.tags,
    descriptionText: lead.descriptionText,
    expiresAt: lead.expiresAt,
    board,
    reasons: rank?.reasons ?? [],
    gaps: rank?.gaps ?? [],
    blockers: rank?.blockers ?? [],
  };
  return JSON.stringify(d);
}

/** Upserts one fetch's leads, merging a role already stored under the same dedupe key. */
async function storeLeads(db: Database, drafts: LeadDraft[]) {
  const batch = new Map<string, LeadDraft & { dedupeKey: string }>();
  for (const draft of drafts) {
    const key = await dedupeKey(draft);
    const seen = batch.get(key);
    batch.set(key, seen ? { ...mergeLeads(seen, draft), dedupeKey: key } : { ...draft, dedupeKey: key });
  }
  const now = db.now();
  db.write((w) => {
    for (const incoming of batch.values()) {
      const row = w.get("SELECT * FROM leads WHERE dedupe_key = ? AND source_kind = 'feed'", incoming.dedupeKey);
      const lead = row ? { ...mergeLeads(toJobLead(row), incoming), board: toJobLead(row).board } : incoming;
      const columns = [
        String(lead.applyUrl).slice(0, 2048),
        lead.company.slice(0, 200) || "Unknown",
        normCompany(lead.company),
        lead.title.slice(0, 200) || "Untitled",
        normTitle(lead.title),
        incoming.dedupeKey,
        details(lead, lead.board),
        iso(lead.postedAt),
        now,
      ];
      if (row) {
        w.run(
          `UPDATE leads SET url = ?, company = ?, company_norm = ?, title = ?, title_norm = ?, dedupe_key = ?, details = ?,
             posted_at = ?, fetched_at = ?, closed_at = NULL WHERE id = ?`,
          ...columns,
          row.id ?? null,
        );
        continue;
      }
      // Same posting under a new key (its title changed upstream): replace it in place.
      w.run(
        `INSERT INTO leads (id, source_kind, source, source_job_id, url, company, company_norm, title, title_norm, dedupe_key,
           details, score, decision, posted_at, fetched_at)
         VALUES (?, 'feed', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'new', ?, ?)
         ON CONFLICT (source_kind, source, source_job_id) DO UPDATE SET url = excluded.url, company = excluded.company,
           company_norm = excluded.company_norm, title = excluded.title, title_norm = excluded.title_norm,
           dedupe_key = excluded.dedupe_key, details = excluded.details, posted_at = excluded.posted_at,
           fetched_at = excluded.fetched_at, closed_at = NULL`,
        newId("lead"),
        incoming.source,
        incoming.sourceId.slice(0, 200),
        ...columns,
      );
    }
  });
}

type Task = { source: FeedName; query: string; board: boolean };

function wordings(profile: Profile) {
  const all = profile.targets.titles.flatMap((title) => [title.name, ...title.wordings]);
  return [...new Set(all.map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, MAX_WORDINGS);
}

function tasks(profile: Profile, watched: WatchedCompany[]): Task[] {
  const titles = wordings(profile);
  if (!titles.length) return [];
  return [
    ...titles.flatMap((query) => [
      { source: "himalayas" as const, query, board: false },
      { source: "jobicy" as const, query, board: false },
    ]),
    { source: "remoteok", query: "feed", board: false },
    ...watched.slice(0, MAX_BOARDS).map((w) => ({ source: w.ats, query: w.boardToken, board: true })),
  ];
}

const fetchKey = (task: Task) => `${task.source}:${task.query}`.slice(0, 140);

/** Ranks open feed leads that share a word with a target title, and stores score and reasons on each. */
function rank(db: Database, profile: Profile, fx: FxTable) {
  const now = new Date(db.now());
  const since = new Date(now.getTime() - OPEN_FOR_DAYS * 86_400_000).toISOString();
  const tokens = wordings(profile).map((w) => titleTokens(normTitle(w)));
  db.write((w) => {
    const pool = w
      .all(
        "SELECT * FROM leads WHERE source_kind = 'feed' AND closed_at IS NULL AND (posted_at IS NULL OR posted_at > ?) ORDER BY posted_at DESC",
        since,
      )
      .filter((row) => tokens.some((words) => words.every((token) => String(row.title_norm).includes(token))))
      .slice(0, RANK_POOL)
      .map(toJobLead);
    const ranked = rankLeads(pool, profile, now, fx);
    const kept = new Set(
      ranked
        .filter((r) => !r.blockers.length)
        .slice(0, KEPT_MATCHES)
        .map((r) => r.lead.id),
    );
    w.run("UPDATE leads SET score = NULL WHERE decision = 'new' AND source_kind = 'feed'");
    for (const r of ranked) {
      const row = w.get("SELECT details FROM leads WHERE id = ?", r.lead.id);
      const d = { ...fromJson<LeadDetails>(row?.details), reasons: r.reasons, gaps: r.gaps, blockers: r.blockers };
      const score = r.blockers.length ? 0 : kept.has(r.lead.id) ? r.score : null;
      w.run("UPDATE leads SET score = ?, details = ? WHERE id = ?", score, JSON.stringify(d), r.lead.id);
    }
  });
}

export type RefreshOptions = { fetch: Fetch; fx?: FxTable; maxFetches?: number; limit: number };

/**
 * Fetches every feed the profile needs (each query at most hourly), stores the leads, ranks them,
 * and returns the best new ones. A failing feed is reported and skipped; it never fails the refresh.
 */
export async function refreshLeads(db: Database, profile: Profile, options: RefreshOptions) {
  const { fetch: fetchImpl, fx = DEFAULT_FX, maxFetches = 40, limit } = options;
  const watched = db.read(listWatched);
  const todo = tasks(profile, watched);
  const feedsFailed: { feed: string; error: string }[] = [];
  const cutoff = new Date(Date.parse(db.now()) - FETCH_TTL_MS).toISOString();
  const fresh = new Set(
    db
      .read((r) => r.all("SELECT source FROM feed_fetches WHERE ok = 1 AND fetched_at > ?", cutoff))
      .map((row) => String(row.source)),
  );
  let budget = maxFetches;
  for (const task of todo) {
    if (fresh.has(fetchKey(task))) continue;
    if (budget-- <= 0) break;
    try {
      const drafts = await SOURCES[task.source](fetchImpl, task.query, fx);
      await storeLeads(db, drafts);
      db.write((w) => {
        if (task.board) closeMissing(w, task, drafts, db.now());
        recordFetch(w, fetchKey(task), db.now(), "");
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Lead source ${task.source} (${task.query}) failed: ${message}`);
      feedsFailed.push({
        feed: task.board ? `${task.source}:${task.query}` : task.source,
        error: message.slice(0, 300),
      });
      db.write((w) => recordFetch(w, fetchKey(task), db.now(), message));
    }
  }
  if (todo.length) rank(db, profile, fx);
  const leads = db.read((r) =>
    r
      .all(
        "SELECT * FROM leads WHERE decision = 'new' AND closed_at IS NULL AND score >= 1 ORDER BY score DESC, posted_at DESC LIMIT ?",
        limit,
      )
      .map(toLead),
  );
  return { leads, feedsFailed };
}

function closeMissing(w: Writer, task: Task, drafts: LeadDraft[], now: UtcDateTime) {
  const live = new Set(drafts.map((d) => d.sourceId));
  for (const row of w.all(
    "SELECT id, source_job_id, details FROM leads WHERE source = ? AND closed_at IS NULL",
    task.source,
  )) {
    if (fromJson<LeadDetails>(row.details).board === task.query && !live.has(String(row.source_job_id)))
      w.run("UPDATE leads SET closed_at = ? WHERE id = ?", now, row.id ?? null);
  }
}

function recordFetch(w: Writer, source: string, now: UtcDateTime, error: string) {
  w.run(
    `INSERT INTO feed_fetches (source, fetched_at, ok, error) VALUES (?, ?, ?, ?)
     ON CONFLICT (source) DO UPDATE SET fetched_at = excluded.fetched_at, ok = excluded.ok, error = excluded.error`,
    source,
    now,
    error ? 0 : 1,
    error.slice(0, 500),
  );
}

export function findLead(r: Reader, id: LeadId): Lead | null {
  const row = r.get("SELECT * FROM leads WHERE id = ?", id);
  return row ? toLead(row) : null;
}

/** The posting snapshot a saved lead carries into the tracker. */
export function leadPostingText(lead: Lead): string | null {
  if (lead.posting.kind !== "text") return null;
  return [
    `${lead.title} at ${lead.company}`,
    `Apply: ${lead.url}`,
    `Found on: ${lead.attribution.map((a) => `${a.name} (${a.url})`).join(", ")}`,
    "",
    lead.posting.text,
  ]
    .join("\n")
    .slice(0, 100_000);
}

export function setDecision(w: Writer, id: LeadId, decision: "saved" | "skipped", applicationId: ApplicationId | null) {
  w.run("UPDATE leads SET decision = ?, application_id = ? WHERE id = ?", decision, applicationId, id);
  return findLead(w, id) as Lead;
}

export function listWatched(r: Reader): WatchedCompany[] {
  return r.all("SELECT * FROM watched_companies ORDER BY added_at, board_token").map((row) => ({
    ats: row.ats as Ats,
    boardToken: String(row.board_token),
    name: String(row.name),
    addedAt: row.added_at as UtcDateTime,
  }));
}

export function watchCompany(w: Writer, input: { ats: Ats; boardToken: string; name: string }, now: UtcDateTime) {
  w.run(
    `INSERT INTO watched_companies (ats, board_token, name, added_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (ats, board_token) DO UPDATE SET name = excluded.name`,
    input.ats,
    input.boardToken,
    input.name,
    now,
  );
  const row = w.get(
    "SELECT * FROM watched_companies WHERE ats = ? AND board_token = ?",
    input.ats,
    input.boardToken,
  ) as Row;
  return {
    ats: row.ats as Ats,
    boardToken: String(row.board_token),
    name: String(row.name),
    addedAt: row.added_at as UtcDateTime,
  };
}

/** A job a round passed over at a site's daily cap, kept for the next round; seen twice, it is kept once. */
export function saveRoundLeftover(
  w: Writer,
  job: { siteId: string; siteJobId: string; url: HttpUrl; company: string; title: string; now: UtcDateTime },
) {
  const d: LeadDetails = {
    sourceUrl: job.url,
    attribution: [],
    companySlug: "",
    locations: [],
    countries: [],
    workplace: "unknown",
    remoteRegions: [],
    timezones: null,
    seniority: "unknown",
    employmentType: "unknown",
    salary: null,
    tags: [],
    descriptionText: "",
    expiresAt: null,
    board: null,
    reasons: [],
    gaps: [],
    blockers: [],
  };
  w.run(
    `INSERT INTO leads (id, source_kind, source, source_job_id, url, company, company_norm, title, title_norm, dedupe_key,
       details, score, decision, posted_at, fetched_at)
     VALUES (?, 'round', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'new', NULL, ?)
     ON CONFLICT (source_kind, source, source_job_id) DO NOTHING`,
    newId("lead"),
    job.siteId,
    job.siteJobId.slice(0, 200),
    job.url,
    job.company.slice(0, 200),
    normCompany(job.company),
    job.title.slice(0, 200),
    normTitle(job.title),
    `round:${job.siteId}:${job.siteJobId}`,
    JSON.stringify(d),
    job.now,
  );
}

/** Jobs left over at a cap that no later round has claimed or skipped yet, oldest first. */
export function roundLeftovers(r: Reader): Lead[] {
  return r
    .all(
      "SELECT * FROM leads WHERE source_kind = 'round' AND decision = 'new' AND closed_at IS NULL ORDER BY fetched_at, id",
    )
    .map(toLead);
}

/** Leads saved to an application a claim folded into another now point at the one kept. */
export function moveLeads(w: Writer, from: ApplicationId, to: ApplicationId) {
  w.run("UPDATE leads SET application_id = ? WHERE application_id = ?", to, from);
}

/** A left-over job that a later round claimed leaves the list. */
export function claimRoundLeftover(w: Writer, siteId: string, siteJobId: string, applicationId: ApplicationId) {
  w.run(
    "UPDATE leads SET decision = 'saved', application_id = ? WHERE source_kind = 'round' AND source = ? AND source_job_id = ?",
    applicationId,
    siteId,
    siteJobId,
  );
}
