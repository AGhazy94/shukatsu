import { createHash, randomBytes } from "node:crypto";
import { closeSync, copyFileSync, openSync, readdirSync, readSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ApplicationRow } from "@shukatsu/shared/api";
import type {
  Actor,
  ApplicationDetail,
  ApplicationId,
  ApplicationOrigin,
  ApplicationRef,
  CvSent,
  Deadline,
  DuplicateMatch,
  HelpKind,
  HiringStage,
  HttpUrl,
  JobIdRule,
  JobSeen,
  LocalPath,
  NormalisedText,
  NotSubmittedReason,
  PostingId,
  Revision,
  RoundId,
  RulesVersion,
  SiteId,
  SiteJobId,
  Stage,
  TextSent,
  UtcDateTime,
} from "@shukatsu/shared/domain";
import { NOT_SUBMITTED_HELP } from "@shukatsu/shared/domain";
import type { ExistingApplication } from "@shukatsu/shared/rules/claim";
import {
  isHiddenEmployer,
  keysForUrls,
  normaliseCompany,
  normaliseTitle,
  normaliseUrl,
} from "@shukatsu/shared/rules/identity";
import { normaliseForMatch } from "@shukatsu/shared/rules/text";
import type { Reader, Row, Writer } from "@/lib/db/database";
import { newId } from "@/lib/ids";
import { fromJson } from "@/lib/json";

type SiteKey = { siteId: SiteId; siteJobId: SiteJobId };

/** What identifies one job: its site job ids, its normalised URLs, and its normalised employer and title. */
export type JobIdentity = {
  keys: SiteKey[];
  urlNorms: string[];
  employerHidden: boolean;
  company: string;
  companyNorm: NormalisedText;
  title: string;
  titleNorm: NormalisedText;
};

/** `rules` are each site's job-id rule, from the sites module. */
export function identify(
  rules: readonly { siteId: SiteId; rule: JobIdRule }[],
  job: { urls: readonly HttpUrl[]; employer: JobSeen["employer"]; title: string },
): JobIdentity {
  const company = job.employer.kind === "named" ? job.employer.name : job.employer.shownAs;
  const employerHidden = job.employer.kind === "hidden" || isHiddenEmployer(company);
  const title = job.title;
  return {
    keys: keysForUrls(rules, job.urls).keys,
    urlNorms: [...new Set(job.urls.map(normaliseUrl))],
    employerHidden,
    company,
    companyNorm: (employerHidden ? "" : normaliseCompany(company)) as NormalisedText,
    title,
    titleNorm: titleNorm(title),
  };
}

const titleNorm = (title: string) =>
  (normaliseTitle(title) || normaliseForMatch(title) || title.toLowerCase()) as NormalisedText;

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/** Applications that share a site job id, a URL, or the normalised company with this job. */
export function existingFor(r: Reader, id: JobIdentity): ExistingApplication[] {
  const ids = new Set<string>();
  for (const key of id.keys)
    for (const row of r.all(
      "SELECT application_id FROM application_keys WHERE site_id = ? AND site_job_id = ?",
      key.siteId,
      key.siteJobId,
    ))
      ids.add(String(row.application_id));
  if (id.urlNorms.length)
    for (const row of r.all(
      `SELECT application_id FROM application_urls WHERE url_norm IN (${placeholders(id.urlNorms.length)})`,
      ...id.urlNorms,
    ))
      ids.add(String(row.application_id));
  if (!id.employerHidden)
    for (const row of r.all(
      "SELECT id FROM applications WHERE company_norm = ? AND employer_hidden = 0",
      id.companyNorm,
    ))
      ids.add(String(row.id));
  return [...ids].map((appId) => {
    const row = r.get("SELECT * FROM applications WHERE id = ?", appId) as Row;
    return {
      id: row.id as ApplicationId,
      company: String(row.company),
      companyNorm: row.company_norm as NormalisedText,
      employerHidden: row.employer_hidden === 1,
      title: String(row.title),
      // Read from the title: a row an older version saved holds that version's spelling.
      titleNorm: titleNorm(String(row.title)),
      stage: row.stage as Stage,
      since: (row.applied_at ?? row.claimed_at ?? row.created_at) as UtcDateTime,
      keys: r
        .all("SELECT site_id, site_job_id FROM application_keys WHERE application_id = ?", appId)
        .map((k) => ({ siteId: k.site_id as SiteId, siteJobId: k.site_job_id as SiteJobId })),
      urlNorms: r
        .all("SELECT url_norm FROM application_urls WHERE application_id = ?", appId)
        .map((u) => String(u.url_norm)),
    };
  });
}

/** The first of these saved rows that a claim of this round left for the user to finish. */
export function leftInRound(r: Reader, ids: readonly ApplicationId[], roundId: RoundId): ApplicationId | undefined {
  return ids.find((id) =>
    r.get("SELECT 1 FROM applications WHERE id = ? AND round_id = ? AND not_submitted = 'left_for_user'", id, roundId),
  );
}

/** The application holding this very job, by site job id first, then by URL, in any stage. */
export function sameJob(
  existing: readonly ExistingApplication[],
  id: JobIdentity,
): { matchedBy: "site_job_id" | "url"; application: ExistingApplication } | null {
  const byId = existing.find((e) =>
    e.keys.some((k) => id.keys.some((j) => j.siteId === k.siteId && j.siteJobId === k.siteJobId)),
  );
  if (byId) return { matchedBy: "site_job_id", application: byId };
  const byUrl = existing.find((e) => e.urlNorms.some((u) => id.urlNorms.includes(u)));
  return byUrl ? { matchedBy: "url", application: byUrl } : null;
}

export function ref(r: Reader, id: ApplicationId): ApplicationRef | null {
  const row = r.get("SELECT id, revision, company, title, stage FROM applications WHERE id = ?", id);
  if (!row) return null;
  return {
    id: row.id as ApplicationId,
    revision: Number(row.revision) as Revision,
    company: String(row.company),
    title: String(row.title),
    stage: row.stage as Stage,
  };
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const startOfDay = (date: string) => `${date}T00:00:00.000Z` as UtcDateTime;

export type NewApplication = {
  job: JobSeen;
  identity: JobIdentity;
  as: { kind: "to_apply_later" } | { kind: "applied_by_user"; appliedOn: string; cvSent: CvSent };
  deadline: Deadline;
  actor: Actor;
  now: UtcDateTime;
};

/** Inserts an application with its first posting snapshot, URLs and site job ids, in the caller's write. */
export function insertApplication(w: Writer, input: NewApplication): ApplicationRef {
  const { job, identity, actor, now } = input;
  const id = newId("app") as ApplicationId;
  const postingId = newId("pst") as PostingId;
  const applied = input.as.kind === "applied_by_user" ? input.as : null;
  const cv = applied?.cvSent ?? { kind: "not_recorded" as const };
  w.run(
    `INSERT INTO applications (id, company, company_norm, employer_hidden, title, title_norm, site_id, round_id, posting_id,
       stage, stage_actor, stage_note, revision, applied_at, applied_proof, cv_kind, resume_file_id, cv_variant_id,
       deadline, deadline_note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, '', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    identity.company.slice(0, 200),
    identity.companyNorm.slice(0, 200),
    identity.employerHidden ? 1 : 0,
    identity.title.slice(0, 200),
    identity.titleNorm.slice(0, 200),
    identity.keys[0]?.siteId ?? null,
    postingId,
    applied ? "applied" : "saved",
    actor,
    applied ? startOfDay(applied.appliedOn) : null,
    applied ? "user_said" : null,
    cv.kind,
    cv.kind === "resume_file" ? cv.id : null,
    cv.kind === "cv_variant" ? cv.id : null,
    input.deadline.kind === "due" ? input.deadline.at : null,
    input.deadline.kind === "due" ? input.deadline.what : "",
    now,
    now,
  );
  w.run(
    "INSERT INTO postings (id, application_id, captured_at, source_url, text, text_sha256, form_questions) VALUES (?, ?, ?, ?, ?, ?, ?)",
    postingId,
    id,
    now,
    job.urls[0] ?? "",
    job.postingText,
    sha256(job.postingText),
    JSON.stringify(job.formQuestions),
  );
  for (const url of job.urls)
    w.run(
      "INSERT OR IGNORE INTO application_urls (url_norm, url, application_id, first_seen_at) VALUES (?, ?, ?, ?)",
      normaliseUrl(url),
      url,
      id,
      now,
    );
  for (const key of identity.keys)
    w.run(
      "INSERT INTO application_keys (site_id, site_job_id, application_id) VALUES (?, ?, ?)",
      key.siteId,
      key.siteJobId,
      id,
    );
  return ref(w, id) as ApplicationRef;
}

export type StageChange = {
  id: ApplicationId;
  stage: { kind: "keep" } | { kind: "move"; to: HiringStage };
  deadline: { kind: "keep" } | Deadline;
  note: string;
  actor: Actor;
  now: UtcDateTime;
};

/** Moves a hiring stage and sets the deadline; legality and revision are the caller's checks. */
export function changeStage(w: Writer, change: StageChange): ApplicationRef {
  const row = w.get("SELECT stage FROM applications WHERE id = ?", change.id) as Row;
  const to = change.stage.kind === "move" ? change.stage.to : (row.stage as Stage);
  const fromSaved = row.stage === "saved" && to === "applied";
  const deadline = change.deadline;
  w.run(
    `UPDATE applications SET
       stage = ?, stage_actor = ?, stage_note = CASE WHEN ? THEN ? ELSE stage_note END,
       applied_at = CASE WHEN ? THEN ? ELSE applied_at END,
       applied_proof = CASE WHEN ? THEN 'user_said' ELSE applied_proof END,
       not_submitted = CASE WHEN ? THEN 'none' ELSE not_submitted END,
       deadline = CASE WHEN ? THEN deadline ELSE ? END,
       deadline_note = CASE WHEN ? THEN deadline_note ELSE ? END,
       revision = revision + 1, updated_at = ?
     WHERE id = ?`,
    to,
    change.actor,
    change.stage.kind === "move" ? 1 : 0,
    change.note,
    fromSaved ? 1 : 0,
    change.now,
    fromSaved ? 1 : 0,
    fromSaved ? 1 : 0,
    deadline.kind === "keep" ? 1 : 0,
    deadline.kind === "due" ? deadline.at : null,
    deadline.kind === "keep" ? 1 : 0,
    deadline.kind === "due" ? deadline.what : "",
    change.now,
    change.id,
  );
  return ref(w, change.id) as ApplicationRef;
}

function origin(row: Row): ApplicationOrigin {
  if (row.round_id) return { kind: "round", roundId: row.round_id as RoundId, siteId: row.site_id as SiteId };
  if (row.site_id) return { kind: "site", siteId: row.site_id as SiteId };
  return { kind: "elsewhere" };
}

function cvSent(row: Row): CvSent {
  if (row.cv_kind === "resume_file") return { kind: "resume_file", id: row.resume_file_id as never };
  if (row.cv_kind === "cv_variant") return { kind: "cv_variant", id: row.cv_variant_id as never };
  return { kind: row.cv_kind as "not_recorded" | "site_profile" };
}

function state(row: Row): ApplicationDetail["state"] {
  if (row.stage === "saved")
    return {
      stage: "saved",
      lastAttempt:
        row.not_submitted === "none"
          ? { kind: "none" }
          : { kind: "not_submitted", reason: row.not_submitted as never, by: row.stage_actor as Actor },
    };
  if (row.stage === "submitting") return { stage: "submitting", claimedAt: row.claimed_at as UtcDateTime };
  return {
    stage: row.stage as HiringStage,
    appliedAt: row.applied_at as UtcDateTime,
    proof:
      row.applied_proof === "success_marker"
        ? { kind: "success_marker", text: String(row.success_marker) }
        : { kind: "user_said" },
    cvSent: cvSent(row),
  };
}

/** One application with every posting snapshot, its stage history, URLs and site job ids; its screening is the screenings module's. */
export function readDetail(
  r: Reader,
  id: ApplicationId,
  postingsFolder: string,
): Omit<ApplicationDetail, "screening"> | null {
  const row = r.get("SELECT * FROM applications WHERE id = ?", id);
  if (!row) return null;
  return {
    id,
    revision: Number(row.revision) as Revision,
    company: String(row.company),
    employerHidden: row.employer_hidden === 1,
    title: String(row.title),
    origin: origin(row),
    state: state(row),
    help: fromJson<HelpKind[]>(row.help),
    deadline: row.deadline
      ? { kind: "due", at: row.deadline as UtcDateTime, what: String(row.deadline_note) }
      : { kind: "none" },
    createdAt: row.created_at as UtcDateTime,
    updatedAt: row.updated_at as UtcDateTime,
    urls: r
      .all("SELECT url FROM application_urls WHERE application_id = ? ORDER BY first_seen_at, url", id)
      .map((u) => u.url as HttpUrl),
    siteJobIds: r
      .all("SELECT site_id, site_job_id FROM application_keys WHERE application_id = ? ORDER BY site_id", id)
      .map((k) => ({ siteId: k.site_id as SiteId, siteJobId: k.site_job_id as SiteJobId })),
    postings: r.all("SELECT * FROM postings WHERE application_id = ? ORDER BY captured_at, id", id).map((p) => ({
      id: p.id as PostingId,
      applicationId: id,
      capturedAt: p.captured_at as UtcDateTime,
      sourceUrl: p.source_url as HttpUrl,
      text: String(p.text),
      textSha256: p.text_sha256 as never,
      formQuestions: fromJson<string[]>(p.form_questions),
      page: p.pdf_file
        ? { kind: "pdf", path: join(postingsFolder, String(p.pdf_file)) as LocalPath }
        : { kind: "no_pdf" },
    })),
    history: r.all("SELECT * FROM stage_events WHERE application_id = ? ORDER BY seq", id).map((e) => ({
      seq: Number(e.seq),
      from: e.from_stage ? { kind: "stage", stage: e.from_stage as Stage } : { kind: "created" },
      to: e.to_stage as Stage,
      actor: e.actor as Actor,
      note: String(e.note),
      at: e.at as UtcDateTime,
    })),
    notes: String(row.notes),
    textsSent: fromJson<TextSent[]>(row.texts_sent),
  };
}

/** Company and title of every application past `saved`, so feed ranking skips jobs already sent. */
export function sentJobs(r: Reader): { company: string; title: string }[] {
  return r
    .all("SELECT company, title FROM applications WHERE stage NOT IN ('saved') AND employer_hidden = 0")
    .map((row) => ({ company: String(row.company), title: String(row.title) }));
}

/** The job title of every application really sent, newest first, hidden employers included. */
export function sentTitles(r: Reader): string[] {
  return r
    .all("SELECT title FROM applications WHERE applied_at IS NOT NULL ORDER BY applied_at DESC, id")
    .map((row) => String(row.title));
}

export type ApplicationQuery = { stage?: Stage; q?: string };

/** The tracker's rows, newest first by the date each one shows; `q` matches company or title, case-insensitively. */
export function listApplications(r: Reader, query: ApplicationQuery): ApplicationRow[] {
  const like = query.q ? `%${query.q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  return r
    .all(
      `SELECT id, revision, company, employer_hidden, title, stage, site_id, round_id, deadline, deadline_note,
              applied_at, created_at, updated_at
         FROM applications
        WHERE (?1 IS NULL OR stage = ?1)
          AND (?2 IS NULL OR lower(company) LIKE ?2 ESCAPE '\\' OR lower(title) LIKE ?2 ESCAPE '\\')
        ORDER BY COALESCE(applied_at, updated_at) DESC, updated_at DESC, id`,
      query.stage ?? null,
      like,
    )
    .map((row) => ({
      id: row.id as ApplicationId,
      revision: Number(row.revision) as Revision,
      company: String(row.company),
      employerHidden: row.employer_hidden === 1,
      title: String(row.title),
      stage: row.stage as Stage,
      origin: origin(row),
      deadline: row.deadline
        ? { kind: "due" as const, at: row.deadline as UtcDateTime, what: String(row.deadline_note) }
        : { kind: "none" as const },
      appliedAt: row.applied_at as UtcDateTime | null,
      createdAt: row.created_at as UtcDateTime,
      updatedAt: row.updated_at as UtcDateTime,
    }));
}

/** Inserts one posting snapshot, or finds this exact text already stored for the application. */
function insertPosting(
  w: Writer,
  applicationId: ApplicationId,
  posting: { sourceUrl: string; text: string; formQuestions: readonly string[] },
  now: UtcDateTime,
): { postingId: PostingId; existed: boolean } {
  const hash = sha256(posting.text);
  const existing = w.get("SELECT id FROM postings WHERE application_id = ? AND text_sha256 = ?", applicationId, hash);
  if (existing) return { postingId: existing.id as PostingId, existed: true };
  const postingId = newId("pst") as PostingId;
  w.run(
    "INSERT INTO postings (id, application_id, captured_at, source_url, text, text_sha256, form_questions) VALUES (?, ?, ?, ?, ?, ?, ?)",
    postingId,
    applicationId,
    now,
    posting.sourceUrl,
    posting.text,
    hash,
    JSON.stringify(posting.formQuestions),
  );
  return { postingId, existed: false };
}

/** URL forms the row lacks; with `taken: "fail"` a URL another application holds fails on the primary key, as a site job id does. */
function addUrls(
  w: Writer,
  applicationId: ApplicationId,
  urls: readonly string[],
  now: UtcDateTime,
  taken: "ignore" | "fail",
) {
  for (const url of urls) {
    const norm = normaliseUrl(url as HttpUrl);
    if (w.get("SELECT 1 FROM application_urls WHERE url_norm = ? AND application_id = ?", norm, applicationId))
      continue;
    w.run(
      `INSERT ${taken === "ignore" ? "OR IGNORE " : ""}INTO application_urls (url_norm, url, application_id, first_seen_at) VALUES (?, ?, ?, ?)`,
      norm,
      url,
      applicationId,
      now,
    );
  }
}

/** Site job ids the row lacks; a key held by another application fails on the primary key, the last guard against a second application. */
function addKeys(w: Writer, applicationId: ApplicationId, keys: readonly SiteKey[]) {
  for (const key of keys)
    if (
      !w.get(
        "SELECT 1 FROM application_keys WHERE site_id = ? AND site_job_id = ? AND application_id = ?",
        key.siteId,
        key.siteJobId,
        applicationId,
      )
    )
      w.run(
        "INSERT INTO application_keys (site_id, site_job_id, application_id) VALUES (?, ?, ?)",
        key.siteId,
        key.siteJobId,
        applicationId,
      );
}

/** The saved rows for one job with the one a claim keeps first: the row carrying an earlier claim's history, else the oldest. */
export function keptFirst(r: Reader, saved: readonly ApplicationId[]): ApplicationId[] {
  if (!saved.length) return [];
  return r
    .all(
      `SELECT id FROM applications WHERE id IN (${placeholders(saved.length)}) AND stage = 'saved'
        ORDER BY claimed_at IS NULL, created_at, rowid`,
      ...saved,
    )
    .map((row) => row.id as ApplicationId);
}

/** Moves a saved row's URLs and site job ids to the kept row; a row never claimed is merged into it and deleted, one with a claim's history stays for that history. Returns page PDFs no row holds any more. */
function foldSaved(w: Writer, keptId: ApplicationId, fromId: ApplicationId): string[] {
  w.run("UPDATE application_urls SET application_id = ? WHERE application_id = ?", keptId, fromId);
  w.run("UPDATE application_keys SET application_id = ? WHERE application_id = ?", keptId, fromId);
  const from = w.get("SELECT claimed_at, notes, deadline, deadline_note FROM applications WHERE id = ?", fromId) as Row;
  if (from.claimed_at !== null) return [];
  const orphans: string[] = [];
  for (const p of w.all("SELECT * FROM postings WHERE application_id = ? ORDER BY captured_at, id", fromId)) {
    const same = w.get(
      "SELECT id, pdf_file FROM postings WHERE application_id = ? AND text_sha256 = ?",
      keptId,
      p.text_sha256 ?? null,
    );
    if (!same)
      w.run(
        `INSERT INTO postings (id, application_id, captured_at, source_url, text, text_sha256, form_questions, pdf_file)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        newId("pst"),
        keptId,
        p.captured_at ?? null,
        p.source_url ?? null,
        p.text ?? null,
        p.text_sha256 ?? null,
        p.form_questions ?? null,
        p.pdf_file ?? null,
      );
    else if (p.pdf_file && same.pdf_file) orphans.push(String(p.pdf_file));
    else if (p.pdf_file) w.run("UPDATE postings SET pdf_file = ? WHERE id = ?", p.pdf_file, same.id ?? null);
  }
  w.run(
    `UPDATE applications SET
       notes = substr(CASE WHEN notes = '' THEN ?1 WHEN ?1 = '' THEN notes ELSE notes || char(10) || char(10) || ?1 END, 1, 5000),
       deadline_note = CASE WHEN deadline IS NULL THEN ?3 ELSE deadline_note END,
       deadline = COALESCE(deadline, ?2)
     WHERE id = ?4`,
    from.notes ?? "",
    from.deadline ?? null,
    from.deadline_note ?? "",
    keptId,
  );
  w.run("DELETE FROM applications WHERE id = ?", fromId);
  return orphans;
}

export type NewClaim = {
  job: JobSeen;
  identity: JobIdentity;
  /** The saved rows for this very job, the kept one first (`keptFirst`): taken over as one row instead of making a second. */
  takeOver: readonly ApplicationId[];
  siteId: SiteId | null;
  roundId: RoundId | null;
  rulesVersion: RulesVersion;
  actor: Actor;
  now: UtcDateTime;
};

/** Puts a job in `submitting` with its posting snapshot, URLs and site job ids, in the caller's write; other saved rows for the job fold into the one taken over first. */
export function insertClaim(
  w: Writer,
  c: NewClaim,
): {
  application: ApplicationRef;
  postingId: PostingId;
  siteJobIds: SiteKey[];
  tookOver: boolean;
  /** Page PDFs in `postings/` that no row holds after the fold; the caller removes them once the write commits. */
  orphanPdfs: string[];
} {
  const posting = { sourceUrl: c.job.urls[0] ?? "", text: c.job.postingText, formQuestions: c.job.formQuestions };
  const [kept, ...others] = c.takeOver;
  const orphanPdfs = kept ? others.flatMap((other) => foldSaved(w, kept, other)) : [];
  let id: ApplicationId;
  let postingId: PostingId;
  if (kept) {
    id = kept;
    const moved = w.run(
      `UPDATE applications SET stage = 'submitting', stage_actor = ?, stage_note = '', not_submitted = 'none',
         rules_version = ?, claimed_at = ?, round_id = ?, site_id = COALESCE(?, site_id), revision = revision + 1, updated_at = ?
       WHERE id = ? AND stage = 'saved'`,
      c.actor,
      c.rulesVersion,
      c.now,
      c.roundId,
      c.siteId,
      c.now,
      id,
    );
    if (!moved.changes) throw new Error(`application ${id} is no longer saved`);
    postingId = insertPosting(w, id, posting, c.now).postingId;
  } else {
    id = newId("app") as ApplicationId;
    postingId = newId("pst") as PostingId;
    w.run(
      `INSERT INTO applications (id, company, company_norm, employer_hidden, title, title_norm, site_id, round_id, posting_id,
         stage, stage_actor, stage_note, revision, rules_version, claimed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitting', ?, '', 1, ?, ?, ?, ?)`,
      id,
      c.identity.company.slice(0, 200),
      c.identity.companyNorm.slice(0, 200),
      c.identity.employerHidden ? 1 : 0,
      c.identity.title.slice(0, 200),
      c.identity.titleNorm.slice(0, 200),
      c.siteId,
      c.roundId,
      postingId,
      c.actor,
      c.rulesVersion,
      c.now,
      c.now,
      c.now,
    );
    w.run(
      "INSERT INTO postings (id, application_id, captured_at, source_url, text, text_sha256, form_questions) VALUES (?, ?, ?, ?, ?, ?, ?)",
      postingId,
      id,
      c.now,
      posting.sourceUrl,
      posting.text,
      sha256(posting.text),
      JSON.stringify(posting.formQuestions),
    );
  }
  addUrls(w, id, c.job.urls, c.now, "fail");
  addKeys(w, id, c.identity.keys);
  const siteJobIds = w
    .all("SELECT site_id, site_job_id FROM application_keys WHERE application_id = ? ORDER BY site_id", id)
    .map((k) => ({ siteId: k.site_id as SiteId, siteJobId: k.site_job_id as SiteJobId }));
  return { application: ref(w, id) as ApplicationRef, postingId, siteJobIds, tookOver: !!kept, orphanPdfs };
}

export type Settlement =
  | {
      kind: "applied";
      proof: { kind: "success_marker"; text: string } | { kind: "user_said" };
      /** Kept as stored when the user settles in the app without naming it. */
      cv: CvSent | { kind: "keep" };
      help: readonly HelpKind[] | null;
      formQuestions: readonly string[];
      textsSent: readonly TextSent[];
      pdfFile: string | null;
    }
  | { kind: "not_submitted"; reason: NotSubmittedReason; note: string; help: readonly HelpKind[] | null };

/** When the open claim on this application was made; null when it is not waiting to be settled. */
export function claimedSince(r: Reader, id: ApplicationId): UtcDateTime | null {
  const row = r.get("SELECT claimed_at FROM applications WHERE id = ? AND stage = 'submitting'", id);
  return (row?.claimed_at ?? null) as UtcDateTime | null;
}

/**
 * The one way out of `submitting`, for confirm_application and the app's settle route alike: `applied` with its proof
 * and CV, or back to `saved` with why nothing was sent. The stage history records who did it.
 */
export function settle(
  w: Writer,
  id: ApplicationId,
  s: Settlement,
  actor: Actor,
  now: UtcDateTime,
): { kind: "settled"; application: ApplicationRef } | { kind: "not_found" } | { kind: "not_submitting"; stage: Stage } {
  const row = w.get("SELECT stage, help FROM applications WHERE id = ?", id);
  if (!row) return { kind: "not_found" };
  if (row.stage !== "submitting") return { kind: "not_submitting", stage: row.stage as Stage };
  let named = s.help ?? null;
  if (s.kind === "not_submitted") {
    const implied = NOT_SUBMITTED_HELP[s.reason];
    if (implied && !(named ?? fromJson<HelpKind[]>(row.help)).length) named = [implied];
  }
  const help = named ? JSON.stringify([...new Set(named)]) : null;
  if (s.kind === "not_submitted")
    w.run(
      `UPDATE applications SET stage = 'saved', stage_actor = ?, stage_note = ?, not_submitted = ?,
         help = COALESCE(?, help), revision = revision + 1, updated_at = ?
       WHERE id = ? AND stage = 'submitting'`,
      actor,
      s.note.slice(0, 500),
      s.reason,
      help,
      now,
      id,
    );
  else {
    const cv = s.cv.kind === "keep" ? null : s.cv;
    w.run(
      `UPDATE applications SET stage = 'applied', stage_actor = ?, stage_note = '', applied_at = ?, applied_proof = ?,
         success_marker = ?, cv_kind = COALESCE(?, cv_kind), resume_file_id = CASE WHEN ? THEN ? ELSE resume_file_id END,
         cv_variant_id = CASE WHEN ? THEN ? ELSE cv_variant_id END, help = COALESCE(?, help), texts_sent = ?,
         revision = revision + 1, updated_at = ?
       WHERE id = ? AND stage = 'submitting'`,
      actor,
      now,
      s.proof.kind,
      s.proof.kind === "success_marker" ? s.proof.text : null,
      cv?.kind ?? null,
      cv ? 1 : 0,
      cv?.kind === "resume_file" ? cv.id : null,
      cv ? 1 : 0,
      cv?.kind === "cv_variant" ? cv.id : null,
      help,
      JSON.stringify(s.textsSent),
      now,
      id,
    );
    const latest = w.get(
      "SELECT id FROM postings WHERE application_id = ? ORDER BY captured_at DESC, rowid DESC LIMIT 1",
      id,
    );
    if (latest && s.formQuestions.length)
      w.run("UPDATE postings SET form_questions = ? WHERE id = ?", JSON.stringify(s.formQuestions), latest.id ?? null);
    if (latest && s.pdfFile)
      w.run("UPDATE postings SET pdf_file = COALESCE(pdf_file, ?) WHERE id = ?", s.pdfFile, latest.id ?? null);
  }
  return { kind: "settled", application: ref(w, id) as ApplicationRef };
}

/** A later snapshot of an application's posting, or its page PDF; the same text twice keeps one snapshot. */
export function addPosting(
  w: Writer,
  input: {
    applicationId: ApplicationId;
    sourceUrl: HttpUrl;
    text: string;
    formQuestions: readonly string[];
    pdfFile: string | null;
    now: UtcDateTime;
  },
): { postingId: PostingId; sameTextAsExisting: boolean } | null {
  if (!ref(w, input.applicationId)) return null;
  const { postingId, existed } = insertPosting(w, input.applicationId, input, input.now);
  if (input.pdfFile)
    w.run("UPDATE postings SET pdf_file = COALESCE(pdf_file, ?) WHERE id = ?", input.pdfFile, postingId);
  addUrls(w, input.applicationId, [input.sourceUrl], input.now, "ignore");
  return { postingId, sameTextAsExisting: existed };
}

/** Removes a page PDF copied into `postings/` once no posting holds it: the posting had one already, or the write failed. */
export function dropUnheldPdf(r: Reader, postingsFolder: string, file: string) {
  if (!r.get("SELECT 1 FROM postings WHERE pdf_file = ?", file)) rmSync(join(postingsFolder, file), { force: true });
}

/** A copied page PDF is held by a posting within milliseconds; one older than this belongs to a killed process. */
const PDF_GRACE_MS = 10 * 60_000;

/** Removes page PDFs no posting holds that a killed process left in `postings/`. */
export function dropStalePdfs(r: Reader, postingsFolder: string, now: number) {
  const held = new Set(
    r.all("SELECT pdf_file FROM postings WHERE pdf_file IS NOT NULL").map((row) => String(row.pdf_file)),
  );
  for (const name of readdirSync(postingsFolder)) {
    if (!/^[0-9a-f]{24}\.pdf$/.test(name) || held.has(name)) continue;
    const path = join(postingsFolder, name);
    if (now - statSync(path).mtimeMs > PDF_GRACE_MS) rmSync(path, { force: true });
  }
}

const PDF_MAX_BYTES = 20 * 1024 * 1024;

/** Copies a page PDF the browser printed into `postings/`; only its name is stored. */
export function storePagePdf(
  postingsFolder: string,
  path: string,
): { file: string } | { problem: "not_found" | "not_readable" | "not_a_pdf" | "too_large" } {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return { problem: "not_readable" };
    if (stat.size > PDF_MAX_BYTES) return { problem: "too_large" };
    const head = Buffer.alloc(5);
    const fd = openSync(path, "r");
    try {
      readSync(fd, head, 0, 5, 0);
    } finally {
      closeSync(fd);
    }
    if (head.toString("latin1") !== "%PDF-") return { problem: "not_a_pdf" };
    const file = `${randomBytes(12).toString("hex")}.pdf`;
    copyFileSync(path, join(postingsFolder, file));
    return { file };
  } catch (error) {
    return { problem: (error as NodeJS.ErrnoException).code === "ENOENT" ? "not_found" : "not_readable" };
  }
}

const asMatch = (row: Row): DuplicateMatch => ({
  applicationId: row.id as ApplicationId,
  company: String(row.company),
  title: String(row.title),
  stage: row.stage as DuplicateMatch["stage"],
  since: (row.applied_at ?? row.claimed_at ?? row.created_at) as UtcDateTime,
});

/** Claims never settled: shown as "submitted, unconfirmed" until the user settles them. */
export function unconfirmed(r: Reader): DuplicateMatch[] {
  return r.all("SELECT * FROM applications WHERE stage = 'submitting' ORDER BY claimed_at, id").map(asMatch);
}

/** Claims on a site since a time, against its daily cap, and the oldest of them. */
export function claimsSince(
  r: Reader,
  siteId: SiteId,
  since: UtcDateTime,
): { count: number; oldest: UtcDateTime | null } {
  const row = r.get(
    "SELECT count(*) AS n, MIN(claimed_at) AS oldest FROM applications WHERE site_id = ? AND claimed_at > ?",
    siteId,
    since,
  );
  return { count: Number(row?.n ?? 0), oldest: (row?.oldest ?? null) as UtcDateTime | null };
}

/** The applications a round claimed, for its report. */
export function roundApplications(
  r: Reader,
  roundId: RoundId,
): {
  id: ApplicationId;
  siteId: SiteId | null;
  stage: Stage;
  notSubmitted: NotSubmittedReason | "none";
  help: HelpKind[];
}[] {
  return r
    .all(
      "SELECT id, site_id, stage, not_submitted, help FROM applications WHERE round_id = ? ORDER BY claimed_at, id",
      roundId,
    )
    .map((row) => ({
      id: row.id as ApplicationId,
      siteId: (row.site_id ?? null) as SiteId | null,
      stage: row.stage as Stage,
      notSubmitted: row.not_submitted as NotSubmittedReason | "none",
      help: fromJson<HelpKind[]>(row.help),
    }));
}
