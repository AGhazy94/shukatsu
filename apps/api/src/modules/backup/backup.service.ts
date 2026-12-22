import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import type { DataFolder } from "@/lib/data-folder";
import { type Database, DatabaseError, type Reader } from "@/lib/db/database";

/** What the data folder holds, as Settings shows it. */
export function countStored(r: Reader) {
  const count = (table: string) => Number(r.get(`SELECT count(*) AS n FROM ${table}`)?.n ?? 0);
  return {
    applications: count("applications"),
    postings: count("postings"),
    cvs: count("cv_variants"),
    resumes: count("resume_files"),
  };
}

/** Bytes of every file under `root`, the database and its WAL files included. */
export function folderBytes(root: string): number {
  let total = 0;
  for (const entry of readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    try {
      total += statSync(join(entry.parentPath, entry.name)).size;
    } catch {
      // A WAL file can vanish between listing and stat.
    }
  }
  return total;
}

/** Empties resumes/, cvs/, letters/ and postings/, keeping the folders themselves. */
export function clearStoredFiles(folder: DataFolder) {
  for (const sub of [folder.resumes, folder.cvs, folder.letters, folder.postings])
    for (const name of readdirSync(sub)) rmSync(join(sub, name), { recursive: true, force: true });
}

const FOLDERS = ["resumes", "cvs", "postings"] as const;

/** A file of the data folder as an export carries it: `<folder>/<name>`, its bytes, their sha256. */
type CarriedFile = { path: string; bytes: Uint8Array; sha256: string };

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The one table an export holds beyond the schema; import refuses any other shape of it. */
export const EXPORT_FILES_TABLE =
  "CREATE TABLE export_files (path TEXT PRIMARY KEY, bytes BLOB NOT NULL, sha256 TEXT NOT NULL) STRICT";

/**
 * One SQLite file: the online backup, plus a table in the copy only holding every file under
 * resumes/, cvs/ and postings/. Files are read after the backup, so every file a row names is there.
 */
export async function exportData(db: Database, folder: DataFolder, file: string) {
  await db.backupTo(file, (copy) => {
    copy.exec(EXPORT_FILES_TABLE);
    for (const sub of FOLDERS)
      for (const entry of readdirSync(folder[sub], { withFileTypes: true })) {
        // A link or a folder is not something Shukatsu wrote; following one could export a file from elsewhere.
        if (!entry.isFile() || entry.name.startsWith(".")) continue;
        const bytes = new Uint8Array(readFileSync(join(folder[sub], entry.name)));
        copy.run("INSERT INTO export_files VALUES (?, ?, ?)", `${sub}/${entry.name}`, bytes, sha256(bytes));
      }
  });
}

/** The export's files, each checked: a path inside its folder and bytes matching their sha256. */
function carriedFiles(source: Reader): CarriedFile[] {
  if (!source.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'export_files'")) return [];
  // Node before 24.22 reads text only up to a NUL, so SQLite gives the length the file really holds.
  const rows = source.all("SELECT path, length(CAST(path AS BLOB)) AS path_bytes, bytes, sha256 FROM export_files");
  return rows.map((row) => {
    const path = String(row.path);
    const [sub, name, ...rest] = path.split("/");
    const inFolder =
      FOLDERS.includes(sub as (typeof FOLDERS)[number]) &&
      rest.length === 0 &&
      name !== undefined &&
      /^[^\\/\0]+$/.test(name) &&
      name !== "." &&
      name !== "..";
    const whole = Buffer.byteLength(path) === row.path_bytes;
    if (!inFolder || !whole || !(row.bytes instanceof Uint8Array) || sha256(row.bytes) !== row.sha256)
      throw new DatabaseError({ kind: "not_a_backup" });
    return { path, bytes: row.bytes, sha256: String(row.sha256) };
  });
}

/** Written beside the target and renamed over it, so a link at the target is replaced, never followed. */
function writePrivate(target: string, bytes: Uint8Array) {
  const temporary = join(dirname(target), `.${basename(target)}.${process.pid}.import`);
  const fd = openSync(temporary, "wx", 0o600);
  try {
    writeSync(fd, bytes);
  } finally {
    closeSync(fd);
  }
  chmodSync(temporary, 0o600);
  renameSync(temporary, target);
}

/**
 * Restores the rows through the backup API, which drops the files' table from the live file, then
 * writes the export's files back 0600. A bad path or hash refuses the file before anything changes.
 */
export async function importData(db: Database, folder: DataFolder, file: string) {
  let files: CarriedFile[] = [];
  await db.restoreFrom(file, {
    carried: { table: "export_files", sql: EXPORT_FILES_TABLE },
    check: (source) => {
      files = carriedFiles(source);
    },
  });
  for (const { path, bytes } of files) writePrivate(join(folder.root, path), bytes);
}
