import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import type { Revision, UtcDateTime } from "@shukatsu/shared/domain";
import { SYNTHETIC_PROFILES } from "@shukatsu/shared/testing/profiles";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DataFolder, openDataFolder } from "@/lib/data-folder";
import { type Database, DatabaseError, migrations, openDatabase } from "@/lib/db/database";
import { buildDatabaseAt } from "@/lib/db/testing";
import { EXPORT_FILES_TABLE } from "@/modules/backup/backup.service";
import { chromeCandidates, findChrome } from "@/modules/cv/render-pdf";
import { writeProfile } from "@/modules/profile/profile.service";
import { createServices, type Services } from "@/services";

const NOW = "2026-12-20T10:00:00.000Z" as UtcDateTime;
const fixture = new URL("../../../test/fixtures/cv/one-column.pdf", import.meta.url).pathname;

let work: string;
let folder: DataFolder;
let db: Database;
let services: Services;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "shukatsu-backup-"));
  folder = openDataFolder(join(work, "Shukatsu"));
  db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  const unused = async (): Promise<never> => {
    throw new Error("not used here");
  };
  services = createServices({ db, folder, fetch: unused, openApp: unused });
});

afterEach(() => {
  db.close();
  rmSync(work, { recursive: true, force: true });
});

const resumeRows = () => db.read((r) => r.all("SELECT * FROM resume_files ORDER BY id"));
const tables = (file: string) => {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    return copy
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.name);
  } finally {
    copy.close();
  }
};
const mode = (path: string) => statSync(path).mode & 0o777;

async function keepFixture() {
  const out = await services.as("ai").read_cv({
    path: fixture as never,
    userSaid: String(fixture),
    keep: { kind: "as_resume_file", label: "Frontend", makeDefault: true },
  });
  if (!("result" in out) || out.result.stored.kind !== "kept") throw new Error(JSON.stringify(out));
  return out.result.stored.resumeFile;
}

/** Changes one row of the export's file table, as a hostile or damaged file would. */
function tamper(file: string, sql: string, ...params: (string | Uint8Array)[]) {
  const copy = new DatabaseSync(file);
  try {
    copy.prepare(sql).run(...params);
  } finally {
    copy.close();
  }
}

describe("export and import carry the data folder's files", () => {
  it("brings a kept résumé back byte for byte with its row after delete everything", async () => {
    const kept = await keepFixture();
    writeFileSync(join(folder.cvs, "cv_1.pdf"), "a generated CV");
    writeFileSync(join(folder.postings, "pst_1.pdf"), "a posting page");
    const rows = resumeRows();
    const exported = join(work, "export.db");
    await services.web.exportTo(exported);

    // Header bytes 18 and 19 are 1 in rollback-journal mode, 2 in WAL mode, which needs a -wal beside it.
    expect([...readFileSync(exported).subarray(18, 20)]).toEqual([1, 1]);
    expect(existsSync(`${exported}-wal`)).toBe(false);
    expect(tables(exported)).toContain("export_files");
    expect(tables(folder.databaseFile)).not.toContain("export_files");

    services.web.deleteEverything();
    expect(resumeRows()).toEqual([]);
    expect(readdirSync(folder.resumes)).toEqual([]);

    expect(await services.web.importFrom(exported)).toEqual({ applications: 0 });
    expect(resumeRows()).toEqual(rows);
    expect(readFileSync(kept.path)).toEqual(readFileSync(fixture));
    expect(mode(kept.path)).toBe(0o600);
    expect(readFileSync(join(folder.cvs, "cv_1.pdf"), "utf8")).toBe("a generated CV");
    expect(readFileSync(join(folder.postings, "pst_1.pdf"), "utf8")).toBe("a posting page");
    for (const sub of [folder.resumes, folder.cvs, folder.postings])
      for (const name of readdirSync(sub)) expect(mode(join(sub, name)), name).toBe(0o600);
    expect(tables(folder.databaseFile)).not.toContain("export_files");
  });

  it("imports an export from before files were carried", async () => {
    await keepFixture();
    const rows = resumeRows();
    const exported = join(work, "old-export.db");
    // What export did before: the online backup alone, left in WAL mode.
    const live = new DatabaseSync(folder.databaseFile, { readOnly: true });
    await backup(live, exported);
    live.close();
    expect(tables(exported)).not.toContain("export_files");
    services.web.deleteEverything();

    await services.web.importFrom(exported);
    expect(resumeRows()).toEqual(rows);
    expect(readdirSync(folder.resumes)).toEqual([]);
  });

  it("carries only regular files Shukatsu wrote, not links or temporary files", async () => {
    const secret = join(work, "secret.txt");
    writeFileSync(secret, "not part of Shukatsu");
    symlinkSync(secret, join(folder.resumes, "link.pdf"));
    writeFileSync(join(folder.resumes, ".half-written.pdf.123.tmp"), "partial");
    writeFileSync(join(folder.resumes, "real.pdf"), "a résumé");
    const exported = join(work, "export.db");
    await services.web.exportTo(exported);
    const copy = new DatabaseSync(exported, { readOnly: true });
    try {
      expect(copy.prepare("SELECT path FROM export_files").all()).toEqual([{ path: "resumes/real.pdf" }]);
    } finally {
      copy.close();
    }
  });

  it.each([
    "../escaped.txt",
    "resumes/../../escaped.txt",
    "resumes/..",
    "resumes/",
    "resumes/a/b.pdf",
    "resumes\\..\\..\\escaped.txt",
    "/tmp/escaped.txt",
    "notes/escaped.txt",
    "resumes/a\u0000.pdf",
  ])("refuses the path %j and leaves the data as it was", async (path) => {
    await keepFixture();
    const exported = join(work, "export.db");
    await services.web.exportTo(exported);
    tamper(exported, "UPDATE export_files SET path = ? WHERE path LIKE 'resumes/%'", path);
    services.web.deleteEverything();

    await expect(services.web.importFrom(exported)).rejects.toThrow(DatabaseError);
    await expect(services.web.importFrom(exported)).rejects.toMatchObject({ failure: { kind: "not_a_backup" } });
    expect(resumeRows()).toEqual([]);
    expect(readdirSync(folder.resumes)).toEqual([]);
    expect(readdirSync(work).sort()).toEqual(["Shukatsu", "export.db"]);
  });

  it("refuses a file whose bytes do not match their sha256", async () => {
    await keepFixture();
    const exported = join(work, "export.db");
    await services.web.exportTo(exported);
    const forged = new TextEncoder().encode("not the CV");
    tamper(exported, "UPDATE export_files SET bytes = ?", forged);
    services.web.deleteEverything();

    await expect(services.web.importFrom(exported)).rejects.toMatchObject({ failure: { kind: "not_a_backup" } });
    expect(resumeRows()).toEqual([]);
    expect(readdirSync(folder.resumes)).toEqual([]);
    // The sha256 really is the check: the same bytes with their own hash import.
    tamper(exported, "UPDATE export_files SET sha256 = ?", createHash("sha256").update(forged).digest("hex"));
    await services.web.importFrom(exported);
    expect(resumeRows()).toHaveLength(1);
  });
});

/** Runs SQL on a file outside Shukatsu, as another program or a hand edit would. */
function edit(file: string, sql: string) {
  const copy = new DatabaseSync(file);
  try {
    copy.exec(sql);
  } finally {
    copy.close();
  }
}

const tablesNow = () => tables(folder.databaseFile).sort();

describe("import accepts only Shukatsu's own schema, whole and consistent", () => {
  it.each([
    ["has a trigger removed", "DROP TRIGGER screenings_resolve_once"],
    ["has a unique index removed", "DROP INDEX rounds_one_open"],
    ["has a trigger added", "CREATE TRIGGER notes_leak AFTER INSERT ON answers BEGIN SELECT 1; END"],
    ["has a column added", "ALTER TABLE watched_companies ADD COLUMN note TEXT"],
    ["has a table added", "CREATE TABLE notes (body TEXT)"],
    [
      "breaks a CHECK",
      "PRAGMA ignore_check_constraints = ON; INSERT INTO watched_companies VALUES ('monster', 'x', 'X', '2026-12-20T10:00:00.000Z')",
    ],
    [
      "breaks a foreign key",
      "PRAGMA foreign_keys = OFF; INSERT INTO stage_events VALUES ('app_gone', 1, NULL, 'saved', 'ai', '', '2026-12-20T10:00:00.000Z')",
    ],
    ["holds an export_files table of another shape", "DROP TABLE export_files; CREATE TABLE export_files (path TEXT)"],
  ])("refuses an export that %s, and leaves the data as it was", async (_, sql) => {
    await keepFixture();
    const exported = join(work, "export.db");
    await services.web.exportTo(exported);
    edit(exported, sql);
    const before = tablesNow();
    const rows = resumeRows();

    await expect(services.web.importFrom(exported)).rejects.toMatchObject({ failure: { kind: "not_a_backup" } });
    expect(tablesNow()).toEqual(before);
    expect(resumeRows()).toEqual(rows);
  });

  it("refuses a file another program made at a schema version Shukatsu knows, and the data stays usable", async () => {
    await keepFixture();
    const foreign = join(work, "other-app.db");
    edit(foreign, "CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); PRAGMA user_version = 3");
    const before = tablesNow();

    await expect(services.web.importFrom(foreign)).rejects.toMatchObject({ failure: { kind: "not_a_backup" } });
    expect(tablesNow()).toEqual(before);
    expect(resumeRows()).toHaveLength(1);
    expect(services.web.dataFolder()).toMatchObject({ resumes: 1 });
  });

  it("imports an export from every past schema version, with or without carried files, and migrates it forward", async () => {
    for (let version = 1; version <= migrations.length; version++)
      for (const carried of [false, true]) {
        const old = join(work, `v${version}-${carried}.db`);
        const token = `v${version}-${carried}`;
        const row = { ats: "greenhouse", board_token: token, name: "Acme", added_at: NOW };
        buildDatabaseAt(old, version, { watched_companies: [row] }, { now: () => NOW, migrations }).close();
        if (carried) edit(old, EXPORT_FILES_TABLE);

        await services.web.importFrom(old);
        expect(
          db.read((r) => r.all("SELECT board_token FROM watched_companies")),
          token,
        ).toEqual([{ board_token: token }]);
        expect(db.schemaVersion).toBe(migrations.length);
        expect(tablesNow()).not.toContain("export_files");
      }
  });
});

describe("a rendered CV in an export", () => {
  const chrome = findChrome(chromeCandidates());
  it.skipIf(chrome.kind !== "found")(
    "comes back from an import byte for byte, with its draft row",
    { timeout: 90_000 },
    async () => {
      const mona = SYNTHETIC_PROFILES[0] as (typeof SYNTHETIC_PROFILES)[number];
      db.write((w) => writeProfile(w, 1 as Revision, mona.facts, NOW));
      const drafted = await services
        .as("ai")
        .make_cv({ targetTitle: mona.targetTitle, language: mona.language, selection: mona.selection });
      if (!("result" in drafted)) throw new Error(JSON.stringify(drafted.error));
      const { cv } = drafted.result;
      const bytes = readFileSync(cv.path);

      const exported = join(work, "export.db");
      await services.web.exportTo(exported);
      services.web.deleteEverything();
      expect(readdirSync(folder.cvs)).toEqual([]);
      await services.web.importFrom(exported);

      expect(readFileSync(cv.path).equals(bytes)).toBe(true);
      expect(mode(cv.path)).toBe(0o600);
      const listed = db.read((r) => r.all("SELECT id, file, status FROM cv_variants"));
      expect(listed).toEqual([{ id: cv.id, file: "Mona_Ali_Backend_Engineer.pdf", status: "draft" }]);
    },
  );
});
