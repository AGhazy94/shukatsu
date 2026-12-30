import type {
  FilterChoice,
  HelpKind,
  NotSearched,
  RoundId,
  RoundSiteState,
  SearchWindow,
  SiteId,
  SiteStopReason,
  UtcDateTime,
} from "@shukatsu/shared/domain";
import type { Reader, Row, Writer } from "@/lib/db/database";
import { newId } from "@/lib/ids";
import { fromJson } from "@/lib/json";

export type StoredRound = { id: RoundId; open: boolean; startedAt: UtcDateTime; finishedAt: UtcDateTime | null };

/** One site's place in a round: the window it was given and how its search ended. */
export type StoredRoundSite = {
  siteId: SiteId;
  guideVersion: number;
  window: SearchWindow;
  firstSearch: boolean;
  filter: FilterChoice;
  state: RoundSiteState;
  help: HelpKind[];
  /** Days since the last search that the user's shorter look-back leaves out. */
  leftOut: SearchWindow | null;
};

const toRound = (row: Row): StoredRound => ({
  id: row.id as RoundId,
  open: row.status === "open",
  startedAt: row.started_at as UtcDateTime,
  finishedAt: (row.finished_at ?? null) as UtcDateTime | null,
});

function toState(row: Row): RoundSiteState {
  if (row.state === "finished")
    return {
      state: "finished",
      at: row.ended_at as UtcDateTime,
      coverage:
        row.coverage === "partial"
          ? {
              kind: "partial",
              uncovered: { from: row.uncovered_from as UtcDateTime, to: row.uncovered_to as UtcDateTime },
            }
          : { kind: "complete" },
      notSearched: fromJson<NotSearched[]>(row.not_searched),
    };
  if (row.state === "stopped")
    return { state: "stopped", at: row.ended_at as UtcDateTime, reason: row.stop_reason as SiteStopReason };
  return { state: "pending" };
}

const toRoundSite = (row: Row): StoredRoundSite => ({
  siteId: row.site_id as SiteId,
  guideVersion: Number(row.guide_version),
  window: { from: row.window_from as UtcDateTime, to: row.window_to as UtcDateTime },
  firstSearch: row.first_search === 1,
  filter: fromJson<FilterChoice>(row.filter),
  state: toState(row),
  help: fromJson<HelpKind[]>(row.help),
  leftOut: row.left_out_from ? { from: row.left_out_from as UtcDateTime, to: row.window_from as UtcDateTime } : null,
});

/** The round open across every process sharing the file, if any. */
export function openRound(r: Reader): StoredRound | null {
  const row = r.get("SELECT * FROM rounds WHERE status = 'open'");
  return row ? toRound(row) : null;
}

export function openRoundId(r: Reader): RoundId | null {
  return openRound(r)?.id ?? null;
}

export function findRound(r: Reader, id: RoundId): StoredRound | null {
  const row = r.get("SELECT * FROM rounds WHERE id = ?", id);
  return row ? toRound(row) : null;
}

/** Every round, newest first. */
export function listRounds(r: Reader, limit: number): StoredRound[] {
  return r.all("SELECT * FROM rounds ORDER BY started_at DESC, id DESC LIMIT ?", limit).map(toRound);
}

/** Opens a round; the schema's unique index keeps it the only open one. */
export function insertRound(w: Writer, now: UtcDateTime, client = ""): StoredRound {
  const id = newId("rnd") as RoundId;
  w.run("INSERT INTO rounds (id, status, client, started_at) VALUES (?, 'open', ?, ?)", id, client.slice(0, 100), now);
  return { id, open: true, startedAt: now, finishedAt: null };
}

export function roundSites(r: Reader, roundId: RoundId): StoredRoundSite[] {
  return r.all("SELECT * FROM round_sites WHERE round_id = ? ORDER BY site_id", roundId).map(toRoundSite);
}

export function findRoundSite(r: Reader, roundId: RoundId, siteId: SiteId): StoredRoundSite | null {
  const row = r.get("SELECT * FROM round_sites WHERE round_id = ? AND site_id = ?", roundId, siteId);
  return row ? toRoundSite(row) : null;
}

/** What a round decides about a site before it is searched. */
export type PlannedSite = Pick<
  StoredRoundSite,
  "siteId" | "guideVersion" | "window" | "firstSearch" | "filter" | "leftOut"
>;

export function addRoundSite(w: Writer, roundId: RoundId, site: PlannedSite) {
  w.run(
    `INSERT INTO round_sites (round_id, site_id, guide_version, window_from, window_to, first_search, filter, left_out_from, state)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    roundId,
    site.siteId,
    site.guideVersion,
    site.window.from,
    site.window.to,
    site.firstSearch ? 1 : 0,
    JSON.stringify(site.filter),
    site.leftOut?.from ?? null,
  );
}

/** Gives a pending site of an open round the window the user just asked for. */
export function replanRoundSite(w: Writer, roundId: RoundId, site: PlannedSite) {
  w.run(
    `UPDATE round_sites SET guide_version = ?, window_from = ?, window_to = ?, first_search = ?, filter = ?, left_out_from = ?
     WHERE round_id = ? AND site_id = ? AND state = 'pending'`,
    site.guideVersion,
    site.window.from,
    site.window.to,
    site.firstSearch ? 1 : 0,
    JSON.stringify(site.filter),
    site.leftOut?.from ?? null,
    roundId,
    site.siteId,
  );
}

/** Each site's latest finished search in a closed round. */
export function lastSearches(r: Reader): StoredRoundSite[] {
  return r
    .all(
      `SELECT s.* FROM round_sites AS s JOIN rounds AS o ON o.id = s.round_id
       WHERE s.state = 'finished' AND o.status = 'finished' AND NOT EXISTS (
         SELECT 1 FROM round_sites AS n JOIN rounds AS p ON p.id = n.round_id
         WHERE n.site_id = s.site_id AND n.state = 'finished' AND p.status = 'finished' AND n.ended_at > s.ended_at)
       ORDER BY s.site_id`,
    )
    .map(toRoundSite);
}

export type SiteEnd =
  | { kind: "finished"; uncovered: SearchWindow | null; notSearched: readonly NotSearched[] }
  | { kind: "stopped"; reason: SiteStopReason };

/** Ends a pending site's search; a site already ended is left as it is. */
export function endRoundSite(
  w: Writer,
  roundId: RoundId,
  siteId: SiteId,
  end: SiteEnd,
  help: readonly HelpKind[],
  now: UtcDateTime,
) {
  const finished = end.kind === "finished";
  const uncovered = finished ? end.uncovered : null;
  w.run(
    `UPDATE round_sites SET state = ?, coverage = ?, uncovered_from = ?, uncovered_to = ?, not_searched = ?, stop_reason = ?, help = ?, ended_at = ?
     WHERE round_id = ? AND site_id = ? AND state = 'pending'`,
    end.kind,
    finished ? (uncovered ? "partial" : "complete") : null,
    uncovered?.from ?? null,
    uncovered?.to ?? null,
    JSON.stringify(finished ? end.notSearched : []),
    finished ? null : end.reason,
    JSON.stringify([...new Set(help)]),
    now,
    roundId,
    siteId,
  );
}

/** Puts a stopped site back in its open round with the window it had. A broken guide needs a new guide, so that site stays stopped. */
export function reopenRoundSite(w: Writer, roundId: RoundId, siteId: SiteId) {
  w.run(
    `UPDATE round_sites SET state = 'pending', stop_reason = NULL, ended_at = NULL
     WHERE round_id = ? AND site_id = ? AND state = 'stopped' AND stop_reason <> 'guide_broken'`,
    roundId,
    siteId,
  );
}

/** Closes the round: sites still pending stop as `round_closed`, keeping their old window for the next round. */
export function closeRound(w: Writer, roundId: RoundId, now: UtcDateTime) {
  w.run(
    "UPDATE round_sites SET state = 'stopped', stop_reason = 'round_closed', ended_at = ? WHERE round_id = ? AND state = 'pending'",
    now,
    roundId,
  );
  w.run("UPDATE rounds SET status = 'finished', finished_at = ? WHERE id = ? AND status = 'open'", now, roundId);
}
