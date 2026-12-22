import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  linkSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { CvSentKnown, CvVariant, LocalPath, ResumeFile, Revision, UtcDateTime } from "@shukatsu/shared/domain";
import { namesFile } from "@shukatsu/shared/rules/cv";
import { resumeForTitle } from "@shukatsu/shared/rules/resume";
import type { ToolError, ToolInput, ToolOk, ToolOutcome } from "@shukatsu/shared/tools";
import type { Database, Reader, Row, Writer } from "@/lib/db/database";
import { newId } from "@/lib/ids";
import { fromJson } from "@/lib/json";
import { readPdf } from "@/modules/cv/read-pdf";

/** A CV is well under 1 MB; anything this big is not one. */
const MAX_BYTES = 20 * 1024 * 1024;

type FileProblem = Extract<ToolError<"read_cv">, { code: "file_problem" }>["problem"];

const PROBLEMS: Record<FileProblem, string> = {
  not_found: "There is no file at this path. Check the path and try again.",
  not_readable: "Shukatsu cannot open this file. It may be a folder, locked with a password, or not shared with you.",
  not_a_pdf: "This file is not a PDF. Save the CV as a PDF and try again.",
  too_large: "This file is over 20 MB, which is too big for a CV.",
  not_named_by_user:
    "Shukatsu reads a CV only when the user names the file. Ask them which file it is, then call again with their words, the file's name included, in userSaid. If they named a folder, list its PDFs and have them pick.",
};

const fileProblem = (path: string, problem: keyof typeof PROBLEMS): { error: ToolError<"read_cv"> } => ({
  error: { code: "file_problem", message: PROBLEMS[problem], path: path as LocalPath, problem },
});

/** The file's bytes, or why there are none. */
function load(path: string): { bytes: Uint8Array } | { problem: keyof typeof PROBLEMS } {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return { problem: "not_readable" };
    if (stat.size > MAX_BYTES) return { problem: "too_large" };
    return { bytes: new Uint8Array(readFileSync(path)) };
  } catch (error) {
    return { problem: (error as NodeJS.ErrnoException).code === "ENOENT" ? "not_found" : "not_readable" };
  }
}

/** Whether the file really lies in one of these folders, links followed. */
function keptByShukatsu(path: string, folders: readonly string[]): boolean {
  try {
    const folder = dirname(realpathSync(path));
    return folders.some((own) => realpathSync(own) === folder);
  } catch {
    return false;
  }
}

/** Reads a CV locally and, when asked, keeps a copy as a résumé file. */
export async function readCv(
  db: Database,
  resumes: string,
  folders: readonly string[],
  { path: given, userSaid, keep }: ToolInput<"read_cv">,
  personStem: string,
): Promise<ToolOutcome<"read_cv">> {
  // An AI often writes the home folder as `~`; the server has no shell to expand it.
  const path = given.startsWith("~/") ? join(homedir(), given.slice(2)) : given;
  // Checked before the disk is touched, so a refusal does not say whether the file exists.
  if (!keptByShukatsu(path, folders) && !namesFile(userSaid, path)) return fileProblem(given, "not_named_by_user");
  const file = load(path);
  if ("problem" in file) return fileProblem(given, file.problem);
  const read = await readCvBytes(db, resumes, { bytes: file.bytes, originalName: basename(path), keep, personStem });
  if ("result" in read) return read;
  if (read.problem === "no_text") return noText(read.pages);
  return fileProblem(given, read.problem);
}

const noText = (pages: number) =>
  ({
    error: {
      code: "no_text_in_pdf",
      message: "This PDF is a scan with no text to read. Export the CV from its editor as a PDF, or paste its text.",
      pages,
    },
  }) as const;

export type CvBytesOutcome =
  | { result: ToolOk<"read_cv"> }
  | { problem: "not_a_pdf" | "not_readable" | "too_large" }
  | { problem: "no_text"; pages: number };

/** Every PDF starts with this header; anything else is refused before the parser sees it. */
const isPdf = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 5)).toString("latin1") === "%PDF-";

/** Reads CV bytes, from a path or an upload in the app, and, when asked, keeps a copy as a résumé file. */
export async function readCvBytes(
  db: Database,
  resumes: string,
  {
    bytes,
    originalName,
    keep,
    personStem,
  }: { bytes: Uint8Array; originalName: string; keep: ToolInput<"read_cv">["keep"]; personStem: string },
): Promise<CvBytesOutcome> {
  if (bytes.length > MAX_BYTES) return { problem: "too_large" };
  if (!isPdf(bytes)) return { problem: "not_a_pdf" };
  const pdf = await readPdf(bytes);
  if (pdf.kind === "not_a_pdf") return { problem: "not_a_pdf" };
  if (pdf.kind === "locked") return { problem: "not_readable" };
  if (pdf.kind === "no_text") return { problem: "no_text", pages: pdf.pages };
  const { pages, sections, warnings } = pdf;
  if (keep.kind === "no") return { result: { kind: "read", pages, sections, warnings, stored: { kind: "not_kept" } } };
  const copy = storeCopy(db, resumes, bytes, plainResumeName(originalName, personStem));
  const resumeFile = db.write((w) =>
    keepResumeFile(w, resumes, {
      ...copy,
      originalName: originalName.slice(0, 255) || "cv.pdf",
      label: keep.label,
      titles: keep.titles,
      makeDefault: keep.makeDefault,
      now: db.now(),
    }),
  );
  return { result: { kind: "read", pages, sections, warnings, stored: { kind: "kept", resumeFile } } };
}

const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const HASH_NAME = /^[0-9a-f]{64}\.pdf$/;
// Names a CV editor or the upload route gives when the user gave none.
const GENERIC_STEM = /^(?:cv|resume|résumé|document|download|file|untitled)$/i;

/** The name a kept résumé goes out under: the user's own file name, else `First_Last.pdf`, else `CV.pdf`. */
export function plainResumeName(originalName: string, personStem: string): string {
  const stem = originalName
    .replace(/[\p{Cc}/\\:]/gu, "")
    .replace(/\.pdf$/i, "")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 100);
  const says = /[\p{L}\p{N}]/u.test(stem) && !/^[0-9a-f]{64}$/i.test(stem) && !GENERIC_STEM.test(stem);
  return `${says ? stem : personStem || "CV"}.pdf`;
}

/** `name`, or `name_2.pdf` and on, skipping names other rows hold and files with other bytes. */
function freeName(dir: string, name: string, taken: ReadonlySet<string>, sha256: string) {
  const stem = name.replace(/\.pdf$/, "");
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem}_${n}.pdf`;
    if (taken.has(candidate)) continue;
    const path = join(dir, candidate);
    if (!existsSync(path)) return { file: candidate, exists: false };
    if (sha256Of(readFileSync(path)) === sha256) return { file: candidate, exists: true };
  }
}

/** Writes `path` 0600 through a temporary file, so a crash never leaves a half-written résumé under its name. */
function writeNew(path: string, bytes: Uint8Array) {
  const temporary = `${path}.${process.pid}.tmp`;
  // Created 0600 before any byte is written, whatever the umask.
  closeSync(openSync(temporary, "w", 0o600));
  chmodSync(temporary, 0o600);
  writeFileSync(temporary, bytes);
  renameSync(temporary, path);
}

/** Writes the bytes to `resumes/` under a plain name, 0600; the same bytes always land on the same file. */
function storeCopy(db: Database, resumes: string, bytes: Uint8Array, name: string): { file: string; sha256: string } {
  const sha256 = sha256Of(bytes);
  const known = db.read((r) => r.all("SELECT file, sha256 FROM resume_files"));
  const same = known.find((row) => row.sha256 === sha256);
  if (same && existsSync(join(resumes, String(same.file)))) return { file: String(same.file), sha256 };
  const target = freeName(resumes, name, new Set(known.map((row) => String(row.file))), sha256);
  if (!target.exists) writeNew(join(resumes, target.file), bytes);
  chmodSync(join(resumes, target.file), 0o600);
  return { file: target.file, sha256 };
}

/** Links `old` under a free plain name; another process renaming at once may take the name first or finish the move. */
function linkPlainName(dir: string, old: string, name: string, taken: ReadonlySet<string>, sha256: string) {
  for (;;) {
    const target = freeName(dir, name, taken, sha256);
    if (target.exists) return target;
    try {
      linkSync(join(dir, old), join(dir, target.file));
      return target;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return null;
      if (code !== "EEXIST") throw error;
    }
  }
}

/** Moves résumés L4 kept under their hash to a plain name: link, move the row, unlink, so any stop reruns safely. */
export function nameKeptResumes(db: Database, resumes: string, personStem: string) {
  const rows = db
    .read((r) => r.all("SELECT id, file, original_name, sha256 FROM resume_files"))
    .map((row) => ({
      id: String(row.id),
      file: String(row.file),
      originalName: String(row.original_name),
      sha256: String(row.sha256),
    }));
  for (const row of rows) {
    const old = row.file;
    if (!HASH_NAME.test(old)) continue;
    const taken = new Set(rows.filter((other) => other.id !== row.id).map((other) => other.file));
    const target = linkPlainName(resumes, old, plainResumeName(row.originalName, personStem), taken, row.sha256);
    if (!target) continue;
    chmodSync(join(resumes, target.file), 0o600);
    db.write((w) => w.run("UPDATE resume_files SET file = ? WHERE id = ? AND file = ?", target.file, row.id, old));
    rmSync(join(resumes, old), { force: true });
    row.file = target.file;
  }
}

function toResumeFile(row: Row, resumes: string): ResumeFile {
  return {
    id: row.id as ResumeFile["id"],
    label: String(row.label),
    originalName: String(row.original_name),
    path: join(resumes, String(row.file)) as LocalPath,
    sha256: row.sha256 as ResumeFile["sha256"],
    titles: fromJson<string[]>(row.titles),
    isDefault: row.is_default === 1,
    addedAt: row.added_at as UtcDateTime,
  };
}

export function listResumeFiles(r: Reader, resumes: string): ResumeFile[] {
  return r.all("SELECT * FROM resume_files ORDER BY added_at").map((row) => toResumeFile(row, resumes));
}

/** The text of a kept résumé: undefined when no file has this id, null when it cannot be read. */
export async function resumeText(db: Database, resumes: string, id: string): Promise<string | null | undefined> {
  const row = db.read((r) => r.get("SELECT file FROM resume_files WHERE id = ?", id));
  if (!row) return undefined;
  const file = load(join(resumes, String(row.file)));
  const pdf = "bytes" in file ? await readPdf(file.bytes) : null;
  return pdf?.kind === "read" ? pdf.sections.map((s) => `${s.title}\n${s.text}`).join("\n") : null;
}

export function listCvVariants(r: Reader, cvs: string): CvVariant[] {
  return r.all("SELECT * FROM cv_variants ORDER BY created_at").map((row) => toCvVariant(row, cvs));
}

/** Fact ids that approved CVs print; removing one would change a CV the user already approved. */
export function factIdsInApprovedCvs(r: Reader): Set<string> {
  const ids = new Set<string>();
  for (const row of r.all("SELECT selection FROM cv_variants WHERE status = 'approved'"))
    for (const fact of fromJson<CvVariant["selection"]>(row.selection).facts) ids.add(fact.factId);
  return ids;
}

/** The row for this file, added or, when the same bytes were kept before, relabelled. Only one file is the default. */
function keepResumeFile(
  w: Writer,
  resumes: string,
  keep: {
    file: string;
    sha256: string;
    originalName: string;
    label: string;
    titles: readonly string[] | undefined;
    makeDefault: boolean;
    now: UtcDateTime;
  },
): ResumeFile {
  if (keep.makeDefault)
    w.run("UPDATE resume_files SET is_default = 0 WHERE is_default = 1 AND sha256 <> ?", keep.sha256);
  const existing = w.get("SELECT id FROM resume_files WHERE sha256 = ?", keep.sha256);
  if (existing)
    w.run(
      "UPDATE resume_files SET label = ?, titles = COALESCE(?, titles), is_default = MAX(is_default, ?), file = ? WHERE id = ?",
      keep.label,
      keep.titles ? JSON.stringify(keep.titles) : null,
      keep.makeDefault ? 1 : 0,
      keep.file,
      String(existing.id),
    );
  else
    w.run(
      "INSERT INTO resume_files (id, label, file, original_name, sha256, titles, is_default, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      newId("res"),
      keep.label,
      keep.file,
      keep.originalName,
      keep.sha256,
      JSON.stringify(keep.titles ?? []),
      keep.makeDefault ? 1 : 0,
      keep.now,
    );
  return toResumeFile(w.get("SELECT * FROM resume_files WHERE sha256 = ?", keep.sha256) as Row, resumes);
}

/** The CV to send for a job title: a kept file by its links, or an approved built CV by its target title. */
export function resumeForJob(r: Reader, folder: { resumes: string; cvs: string }, jobTitle: string) {
  const built = listCvVariants(r, folder.cvs)
    .filter((v) => v.review.state === "approved")
    .map((v) => ({
      cv: { kind: "cv_variant" as const, id: v.id },
      path: v.path,
      titles: [v.targetTitle],
      isDefault: false,
    }));
  const files = listResumeFiles(r, folder.resumes).map((f) => ({
    cv: { kind: "resume_file" as const, id: f.id },
    path: f.path,
    titles: f.titles,
    isDefault: f.isDefault,
  }));
  const found = resumeForTitle(jobTitle, [...built, ...files]);
  if (!found) return null;
  const { cv, path } = found.cv;
  return { cv, name: basename(path), path, because: found.because };
}

/** Why a CV named as sent cannot be recorded: unknown, or a generated CV the user never approved. */
export function cvProblem(r: Reader, cv: CvSentKnown): "unknown" | "not_approved" | null {
  if (cv.kind === "site_profile") return null;
  if (cv.kind === "resume_file") return r.get("SELECT 1 FROM resume_files WHERE id = ?", cv.id) ? null : "unknown";
  const row = r.get("SELECT status FROM cv_variants WHERE id = ?", cv.id);
  if (!row) return "unknown";
  return row.status === "approved" ? null : "not_approved";
}

const toCvVariant = (row: Row, cvs: string): CvVariant => ({
  id: row.id as CvVariant["id"],
  targetTitle: String(row.target_title),
  language: row.language as CvVariant["language"],
  selection: fromJson<CvVariant["selection"]>(row.selection),
  profileRevision: Number(row.profile_revision) as Revision,
  path: join(cvs, String(row.file)) as LocalPath,
  review: row.status === "approved" ? { state: "approved", at: row.approved_at as UtcDateTime } : { state: "draft" },
  createdAt: row.created_at as UtcDateTime,
});

/** Moves a printed PDF into `cvs/` under `name`, or `name_2.pdf` and on when that name is taken, mode 0600. */
export function storeCv(cvs: string, name: string, bytes: Uint8Array, taken: ReadonlySet<string>): string {
  const stem = name.replace(/\.pdf$/, "");
  for (let n = 1; ; n++) {
    const file = n === 1 ? name : `${stem}_${n}.pdf`;
    if (taken.has(file) || existsSync(join(cvs, file))) continue;
    writeNew(join(cvs, file), bytes);
    return file;
  }
}

export const cvFiles = (r: Reader) => new Set(r.all("SELECT file FROM cv_variants").map((row) => String(row.file)));

/** A new draft; only the app's approve route ever moves it on. */
export function insertCvVariant(
  w: Writer,
  cvs: string,
  draft: Pick<CvVariant, "targetTitle" | "language" | "selection" | "profileRevision"> & {
    file: string;
    now: UtcDateTime;
  },
): CvVariant {
  const id = newId("cv");
  w.run(
    "INSERT INTO cv_variants (id, target_title, language, selection, profile_revision, file, status, approved_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', NULL, ?)",
    id,
    draft.targetTitle,
    draft.language,
    JSON.stringify(draft.selection),
    draft.profileRevision,
    draft.file,
    draft.now,
  );
  return toCvVariant(w.get("SELECT * FROM cv_variants WHERE id = ?", id) as Row, cvs);
}

/** The user approves a draft in the app; approving twice keeps the first time. */
export function approveCvVariant(w: Writer, id: CvVariant["id"], now: UtcDateTime): "approved" | "not_found" {
  const row = w.get("SELECT status FROM cv_variants WHERE id = ?", id);
  if (!row) return "not_found";
  w.run("UPDATE cv_variants SET status = 'approved', approved_at = ? WHERE id = ? AND status = 'draft'", now, id);
  return "approved";
}

export function cvVariantPath(r: Reader, cvs: string, id: CvVariant["id"]): string | null {
  const row = r.get("SELECT file FROM cv_variants WHERE id = ?", id);
  return row ? join(cvs, String(row.file)) : null;
}
