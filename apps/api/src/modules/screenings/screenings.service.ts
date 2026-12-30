import type {
  ApplicationId,
  AskReason,
  JobSeen,
  ResolvedAsk,
  RoundId,
  RulesVersion,
  Screening,
  ScreeningDetail,
  ScreeningId,
  SiteId,
  SiteJobId,
  UtcDateTime,
  WarningSign,
} from "@shukatsu/shared/domain";
import { normaliseCompany } from "@shukatsu/shared/rules/identity";
import type { Reader, Writer } from "@/lib/db/database";
import { newId } from "@/lib/ids";
import { fromJson } from "@/lib/json";

/** How a screening names its job: the site's own id when one was read, else the normalised first URL. */
export type ScreenedJob = {
  siteId: SiteId | null;
  siteJobId: SiteJobId | null;
  url: string;
  urlNorm: string;
  company: string;
  title: string;
};

export type NewScreening = {
  roundId: RoundId | null;
  job: ScreenedJob;
  detail: ScreeningDetail;
  /** Set for the gate's verdicts, null for the AI's own skips. */
  rulesVersion: RulesVersion | null;
  applicationId: ApplicationId | null;
  /** The whole job, kept with an ask for the claim that follows it. */
  seen?: JobSeen;
  now: UtcDateTime;
};

export function recordScreening(w: Writer, s: NewScreening): ScreeningId {
  const id = newId("scr") as ScreeningId;
  w.run(
    `INSERT INTO screenings (id, round_id, site_id, site_job_id, url_norm, url, company, title, actor, outcome, detail,
       rules_version, application_id, job, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    s.roundId,
    s.job.siteId,
    s.job.siteJobId,
    s.job.urlNorm.slice(0, 2048),
    s.job.url.slice(0, 2048),
    s.job.company.slice(0, 200),
    s.job.title.slice(0, 200),
    s.rulesVersion === null ? "ai" : "gate",
    s.detail.outcome,
    JSON.stringify(s.detail),
    s.rulesVersion,
    s.applicationId,
    s.seen ? JSON.stringify(s.seen) : null,
    s.now,
  );
  return id;
}

/** The job an ask kept, or null when it is no ask or an older version kept none. */
export function askedJob(r: Reader, id: ScreeningId): JobSeen | null {
  const row = r.get("SELECT job FROM screenings WHERE id = ? AND outcome = 'ask'", id);
  return row?.job ? fromJson<JobSeen>(row.job) : null;
}

export type AskProblem = {
  screeningId: ScreeningId;
  problem: "unknown" | "not_an_ask" | "another_job" | "already_resolved";
};

/** The cited asks, each an open ask for this same job (the rule the schema's resolve trigger holds), or the first that is not. */
export function citedAsks(
  r: Reader,
  ids: readonly ScreeningId[],
  job: ScreenedJob,
): { kind: "ok"; asks: ResolvedAsk[] } | ({ kind: "problem" } & AskProblem) {
  const asks: ResolvedAsk[] = [];
  for (const id of new Set(ids)) {
    const row = r.get("SELECT * FROM screenings WHERE id = ?", id);
    if (!row) return { kind: "problem", screeningId: id, problem: "unknown" };
    const detail = fromJson<ScreeningDetail>(row.detail);
    if (detail.outcome !== "ask") return { kind: "problem", screeningId: id, problem: "not_an_ask" };
    const same =
      row.site_job_id !== null
        ? row.site_id === job.siteId && row.site_job_id === job.siteJobId
        : row.url_norm === job.urlNorm;
    if (!same) return { kind: "problem", screeningId: id, problem: "another_job" };
    if (row.resolved_by !== null) return { kind: "problem", screeningId: id, problem: "already_resolved" };
    asks.push({ screeningId: id, reasons: detail.reasons });
  }
  return { kind: "ok", asks };
}

/** Writes the claim into each ask it used; the schema allows it once, and only from a claim on the same job. */
export function resolveAsks(w: Writer, askIds: readonly ScreeningId[], claimId: ScreeningId) {
  for (const id of askIds) w.run("UPDATE screenings SET resolved_by = ? WHERE id = ?", claimId, id);
}

/** Every ask a claim in this round passed, with its job's company as the screening saved it. */
export function passedInRound(r: Reader, roundId: RoundId): { company: string; reasons: AskReason[] }[] {
  return r
    .all(
      `SELECT a.company, a.detail FROM screenings AS a JOIN screenings AS c ON c.id = a.resolved_by
       WHERE c.round_id = ? ORDER BY a.created_at, a.id`,
      roundId,
    )
    .flatMap((row) => {
      const detail = fromJson<ScreeningDetail>(row.detail);
      return detail.outcome === "ask" ? [{ company: String(row.company), reasons: detail.reasons }] : [];
    });
}

/** What the user was asked about this company's listings as possible data collection, and whether they ever said yes. */
export function companyWarning(r: Reader, company: string): { accepted: boolean; signs: WarningSign[] } | undefined {
  const norm = normaliseCompany(company);
  const asks = r
    .all(
      "SELECT company, detail, resolved_by FROM screenings WHERE outcome = 'ask' AND detail LIKE '%data_collection_signs%' ORDER BY created_at DESC, id DESC",
    )
    .filter((row) => normaliseCompany(String(row.company)) === norm);
  const signs = asks.flatMap((row) => {
    const detail = fromJson<ScreeningDetail>(row.detail);
    const reasons = detail.outcome === "ask" ? detail.reasons : [];
    return reasons.flatMap((reason) => (reason.code === "data_collection_signs" ? [reason.signs] : []));
  })[0];
  return signs && { accepted: asks.some((row) => row.resolved_by !== null), signs };
}

/** An application's latest claim: the rules it passed and the asks the user passed. */
export function latestClaim(r: Reader, applicationId: ApplicationId): Screening {
  const claim = r.get(
    "SELECT id, rules_version, created_at FROM screenings WHERE application_id = ? AND outcome = 'claimed' ORDER BY created_at DESC, id DESC LIMIT 1",
    applicationId,
  );
  if (!claim) return { kind: "not_screened" };
  const resolvedAsks: ResolvedAsk[] = r
    .all("SELECT id, detail FROM screenings WHERE resolved_by = ? ORDER BY created_at, id", claim.id ?? null)
    .flatMap((ask) => {
      const detail = fromJson<ScreeningDetail>(ask.detail);
      return detail.outcome === "ask" ? [{ screeningId: ask.id as ScreeningId, reasons: detail.reasons }] : [];
    });
  return {
    kind: "screened",
    screeningId: claim.id as ScreeningId,
    rulesVersion: Number(claim.rules_version) as RulesVersion,
    at: claim.created_at as UtcDateTime,
    resolvedAsks,
  };
}

export type RoundScreening = {
  siteId: SiteId;
  detail: ScreeningDetail;
  rulesVersion: RulesVersion | null;
  urlNorm: string;
  /** The job as a screening names it: the site's own id when one was read, else the normalised URL. */
  jobKey: string;
  applicationId: ApplicationId | null;
  resolved: boolean;
};

/** Every verdict and skip recorded in a round, oldest first; the round report counts these. */
export function roundScreenings(r: Reader, roundId: RoundId): RoundScreening[] {
  return r
    .all(
      "SELECT site_id, site_job_id, detail, rules_version, url_norm, application_id, resolved_by FROM screenings WHERE round_id = ? ORDER BY created_at, id",
      roundId,
    )
    .map((row) => ({
      siteId: row.site_id as SiteId,
      detail: fromJson<ScreeningDetail>(row.detail),
      rulesVersion: row.rules_version === null ? null : (Number(row.rules_version) as RulesVersion),
      urlNorm: String(row.url_norm),
      jobKey: row.site_job_id === null ? `url:${row.url_norm}` : `id:${row.site_job_id}`,
      applicationId: (row.application_id ?? null) as ApplicationId | null,
      resolved: row.resolved_by !== null,
    }));
}
