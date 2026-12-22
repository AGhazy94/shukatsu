import {
  type GuideReview,
  type HttpUrl,
  type JobIdRule,
  type SearchedThrough,
  type Site,
  type SiteGuide,
  type SiteGuideContent,
  SiteGuideContentSchema,
  type SiteId,
  type UtcDateTime,
} from "@shukatsu/shared/domain";
import { checkJobIdRules, homeHostEntry, hostsCover } from "@shukatsu/shared/rules/identity";
import type { ToolInput, ToolOk, ToolOutcome } from "@shukatsu/shared/tools";
import type { Reader, Row, Writer } from "@/lib/db/database";
import { fromJson } from "@/lib/json";
import { BUILTIN_SITES } from "./builtin-guides";

function toSite(row: Row): Site {
  return {
    id: row.id as SiteId,
    name: String(row.name),
    homeUrl: row.home_url as HttpUrl,
    origin: row.origin as Site["origin"],
    enabled: row.enabled === 1,
    searchedThrough: row.searched_through
      ? { kind: "through", at: row.searched_through as UtcDateTime }
      : { kind: "never" },
    pacing: {
      secondsBetweenPages: Number(row.seconds_between_pages),
      dailyApplyCap: Number(row.daily_apply_cap),
    },
  };
}

function toReview(row: Row): GuideReview {
  if (row.review === "approved") return { state: "approved", at: row.reviewed_at as UtcDateTime };
  if (row.review === "broken")
    return { state: "broken", at: row.reviewed_at as UtcDateTime, note: String(row.broken_note) };
  return { state: "needs_review" };
}

function toGuide(row: Row): SiteGuide {
  return {
    siteId: row.site_id as SiteId,
    version: Number(row.version),
    origin: row.origin as SiteGuide["origin"],
    review: toReview(row),
    content: SiteGuideContentSchema.parse(fromJson<unknown>(row.content)),
    createdAt: row.created_at as UtcDateTime,
  };
}

export function listSites(r: Reader): Site[] {
  return r.all("SELECT * FROM sites ORDER BY id").map(toSite);
}

export function findSite(r: Reader, id: SiteId): Site | null {
  const row = r.get("SELECT * FROM sites WHERE id = ?", id);
  return row ? toSite(row) : null;
}

/** The version a site searches with: its highest, whatever its review state. */
export function latestGuide(r: Reader, siteId: SiteId): SiteGuide | null {
  const row = r.get("SELECT * FROM site_guides WHERE site_id = ? ORDER BY version DESC LIMIT 1", siteId);
  return row ? toGuide(row) : null;
}

/** One stored guide version, or null. */
export function guideVersion(r: Reader, siteId: SiteId, version: number): SiteGuide | null {
  const row = r.get("SELECT * FROM site_guides WHERE site_id = ? AND version = ?", siteId, version);
  return row ? toGuide(row) : null;
}

/** Whether rounds that ask for every site search this one; false when there is no such site. */
export function setSiteEnabled(w: Writer, siteId: SiteId, enabled: boolean): boolean {
  return w.run("UPDATE sites SET enabled = ? WHERE id = ?", enabled ? 1 : 0, siteId).changes > 0;
}

/** Turns on exactly these sites and every other one off; an unknown id changes nothing. */
export function saveSites(w: Writer, { siteIds }: ToolInput<"save_sites">): ToolOutcome<"save_sites"> {
  const chosen = new Set(siteIds);
  const sites = listSites(w);
  const unknown = siteIds.find((id) => !sites.some((site) => site.id === id));
  if (unknown) return { error: { code: "not_found", message: "No site has this id.", what: "site", id: unknown } };
  for (const { id } of sites) setSiteEnabled(w, id, chosen.has(id));
  return { result: { kind: "saved", siteIds: [...chosen] } };
}

/** Each site's job-id rule from its latest guide version. */
export function jobIdRules(r: Reader): { siteId: SiteId; rule: JobIdRule }[] {
  return r
    .all(
      "SELECT g.site_id, g.content FROM site_guides g WHERE g.version = (SELECT MAX(version) FROM site_guides WHERE site_id = g.site_id) ORDER BY g.site_id",
    )
    .map((row) => ({ siteId: row.site_id as SiteId, rule: fromJson<SiteGuideContent>(row.content).jobId }));
}

/** The site a URL belongs to, by its guide's job-id hosts, else by the site's home host. */
export function siteForUrl(r: Reader, url: HttpUrl): Site | null {
  const byRule = jobIdRules(r).find(({ rule }) => hostsCover(rule.hosts, url));
  if (byRule) return findSite(r, byRule.siteId);
  return listSites(r).find((site) => hostsCover([homeHostEntry(site.homeUrl)], url)) ?? null;
}

/** An added site's id from its host: `jobs.example.org` is `jobs-example-org`; a site on this computer keeps its port and path, `127-0-0-1-4870-linkedin`. */
export function siteIdForHost(homeUrl: HttpUrl): SiteId {
  const id = homeHostEntry(homeUrl)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return (id.length >= 2 ? id : `site-${id}`) as SiteId;
}

const DEFAULT_PACING = { secondsBetweenPages: 10, dailyApplyCap: 30 };

/** Adds a site the user named; `exists` when its id is taken. */
export function addSite(
  w: Writer,
  input: { name: string; homeUrl: HttpUrl; now: UtcDateTime },
): { kind: "added" | "exists"; siteId: SiteId } {
  const siteId = siteIdForHost(input.homeUrl);
  if (findSite(w, siteId)) return { kind: "exists", siteId };
  w.run(
    `INSERT INTO sites (id, name, home_url, origin, enabled, seconds_between_pages, daily_apply_cap, created_at)
     VALUES (?, ?, ?, 'added', 1, ?, ?, ?)`,
    siteId,
    input.name,
    input.homeUrl,
    DEFAULT_PACING.secondsBetweenPages,
    DEFAULT_PACING.dailyApplyCap,
    input.now,
  );
  return { kind: "added", siteId };
}

/** Saves the next guide version; only built-in guides start approved. */
export function appendGuide(
  w: Writer,
  input: { siteId: SiteId; origin: SiteGuide["origin"]; content: SiteGuideContent; now: UtcDateTime },
): number {
  const version = Number(
    w.get("SELECT COALESCE(MAX(version), 0) + 1 AS next FROM site_guides WHERE site_id = ?", input.siteId)?.next,
  );
  const approved = input.origin === "builtin";
  w.run(
    "INSERT INTO site_guides (site_id, version, origin, review, reviewed_at, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    input.siteId,
    version,
    input.origin,
    approved ? "approved" : "needs_review",
    approved ? input.now : null,
    JSON.stringify(input.content),
    input.now,
  );
  return version;
}

/** The user's approval, from the app only. A site searches with its latest version, so only that one can be approved. */
export function approveGuide(
  w: Writer,
  siteId: SiteId,
  version: number,
  now: UtcDateTime,
): "approved" | "not_found" | "not_latest" {
  const latest = latestGuide(w, siteId);
  if (!latest || !w.get("SELECT 1 FROM site_guides WHERE site_id = ? AND version = ?", siteId, version))
    return "not_found";
  if (latest.version !== version) return "not_latest";
  if (latest.review.state !== "approved")
    w.run(
      "UPDATE site_guides SET review = 'approved', reviewed_at = ?, broken_note = '' WHERE site_id = ? AND version = ?",
      now,
      siteId,
      version,
    );
  return "approved";
}

export function markGuideBroken(w: Writer, siteId: SiteId, version: number, note: string, now: UtcDateTime) {
  w.run(
    "UPDATE site_guides SET review = 'broken', reviewed_at = ?, broken_note = ? WHERE site_id = ? AND version = ?",
    now,
    note.slice(0, 500),
    siteId,
    version,
  );
}

/** Moves `searched_through` to `to` unless it is already there or later; the schema refuses a move back. */
export function moveSearchedThrough(w: Writer, siteId: SiteId, to: UtcDateTime): SearchedThrough {
  w.run(
    "UPDATE sites SET searched_through = ? WHERE id = ? AND (searched_through IS NULL OR searched_through < ?)",
    to,
    siteId,
    to,
  );
  return (findSite(w, siteId) as Site).searchedThrough;
}

/** Adds the built-in sites a database lacks, off until the user picks them, a new approved version when a built-in guide changed in code, and the pace the code gives. */
export function ensureBuiltinSites(w: Writer, now: UtcDateTime) {
  for (const site of BUILTIN_SITES) {
    w.run(
      `INSERT OR IGNORE INTO sites (id, name, home_url, origin, enabled, seconds_between_pages, daily_apply_cap, created_at)
       VALUES (?, ?, ?, 'builtin', 0, ?, ?, ?)`,
      site.id,
      site.name,
      site.homeUrl,
      site.pacing.secondsBetweenPages,
      site.pacing.dailyApplyCap,
      now,
    );
    w.run(
      "UPDATE sites SET seconds_between_pages = ?, daily_apply_cap = ? WHERE id = ? AND origin = 'builtin'",
      site.pacing.secondsBetweenPages,
      site.pacing.dailyApplyCap,
      site.id,
    );
    const latest = w.get(
      "SELECT origin, content FROM site_guides WHERE site_id = ? ORDER BY version DESC LIMIT 1",
      site.id,
    );
    const changed = latest?.origin === "builtin" && latest.content !== JSON.stringify(site.content);
    if (!latest || changed) appendGuide(w, { siteId: site.id, origin: "builtin", content: site.content, now });
  }
}

export function getSiteGuide(r: Reader, input: ToolInput<"get_site_guide">): ToolOk<"get_site_guide"> {
  const site = input.site.kind === "id" ? findSite(r, input.site.siteId) : siteForUrl(r, input.site.url);
  if (!site) return { kind: "unknown_site" };
  const guide = latestGuide(r, site.id);
  return guide ? { kind: "guide", site, guide } : { kind: "no_guide", site };
}

/** A new guide version, refused when its job-id rule fails an example; it waits for the user's approval in the app. */
export function saveSiteGuide(
  w: Writer,
  input: ToolInput<"save_site_guide">,
  now: UtcDateTime,
): ToolOutcome<"save_site_guide"> {
  const problems = checkJobIdRules(input.content.jobId);
  const [first, ...rest] = problems;
  if (first)
    return {
      error: {
        code: "job_id_rules_failed",
        message:
          "The job-id rule does not give every example its id, or a pattern is unsafe. Fix the rule and save again.",
        problems: [first, ...rest],
      },
    };
  let siteId: SiteId;
  if (input.site.kind === "existing") {
    siteId = input.site.siteId;
    if (!findSite(w, siteId))
      return { error: { code: "not_found", message: "No site has this id.", what: "site", id: siteId } };
  } else {
    const added = addSite(w, { name: input.site.name, homeUrl: input.site.homeUrl, now });
    if (added.kind === "exists")
      return {
        error: {
          code: "site_already_exists",
          message: "This site is already in Shukatsu; save a new version of its guide instead.",
          siteId: added.siteId,
        },
      };
    siteId = added.siteId;
  }
  const version = appendGuide(w, { siteId, origin: input.origin, content: input.content, now });
  return { result: { kind: "saved", siteId, version, review: "needs_review" } };
}
