import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { afterEach, describe, expect, it } from "vitest";
import { BUSY_TIMEOUT_MS, type Database, DatabaseError, type Migration, migrations, openDatabase } from "./database";
import { buildDatabaseAt, readAllRows, runInChildProcess, type TableRows } from "./testing";

const now = () => "2026-12-20T10:00:00.000Z" as UtcDateTime;
const folders: string[] = [];
const opened: Database[] = [];

function tempFile() {
  const folder = mkdtempSync(join(tmpdir(), "shukatsu-db-"));
  folders.push(folder);
  return join(folder, "shukatsu.db");
}

function open(path: string, list = migrations) {
  const db = openDatabase(path, { now, migrations: list });
  opened.push(db);
  return db;
}

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const watched = (token: string) => ({
  ats: "greenhouse",
  board_token: token,
  name: `Company ${token}`,
  added_at: "2026-12-20T10:00:00.000Z",
});

describe("openDatabase", () => {
  it("opens in WAL mode with foreign keys, the busy timeout and secure_delete, at the code's schema version", () => {
    const path = tempFile();
    const db = open(path);
    expect(db.schemaVersion).toBe(migrations.length);
    const pragmas = db.read((r) => ({
      journal: r.get("PRAGMA journal_mode")?.journal_mode,
      foreignKeys: r.get("PRAGMA foreign_keys")?.foreign_keys,
      timeout: r.get("PRAGMA busy_timeout")?.timeout,
      secureDelete: r.get("PRAGMA secure_delete")?.secure_delete,
      version: r.get("PRAGMA user_version")?.user_version,
    }));
    expect(pragmas).toEqual({
      journal: "wal",
      foreignKeys: 1,
      timeout: BUSY_TIMEOUT_MS,
      secureDelete: 1,
      version: migrations.length,
    });
    expect(BUSY_TIMEOUT_MS).toBe(5000);
  });

  it("refuses a migration list with a gap", () => {
    const gap: Migration[] = [{ version: 2, name: "skip", up: () => {} }];
    expect(() => openDatabase(tempFile(), { now, migrations: gap })).toThrow(/gapless/);
  });
});

describe("write", () => {
  it("commits on return and rolls everything back on a throw", () => {
    const db = open(tempFile());
    db.write((w) => w.run("INSERT INTO watched_companies VALUES (?, ?, ?, ?)", ...Object.values(watched("kept"))));
    expect(() =>
      db.write((w) => {
        w.run("INSERT INTO watched_companies VALUES (?, ?, ?, ?)", ...Object.values(watched("lost")));
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(db.read((r) => r.all("SELECT board_token FROM watched_companies"))).toEqual([{ board_token: "kept" }]);
  });

  it("refuses to nest", () => {
    const db = open(tempFile());
    expect(() => db.write(() => db.write(() => 1))).toThrow(/nest/);
    expect(() => db.read(() => db.write(() => 1))).toThrow(/nest/);
  });

  it("turns a lock held past the busy timeout into a busy failure", () => {
    const path = tempFile();
    const db = open(path);
    const other = new DatabaseSync(path);
    other.exec("BEGIN IMMEDIATE");
    try {
      const started = Date.now();
      let failure: unknown;
      try {
        db.write((w) => w.run("DELETE FROM watched_companies"));
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(DatabaseError);
      expect((failure as DatabaseError).failure).toEqual({ kind: "busy" });
      expect(Date.now() - started).toBeGreaterThanOrEqual(BUSY_TIMEOUT_MS - 100);
    } finally {
      other.exec("ROLLBACK");
      other.close();
    }
  });
});

describe("the read handle", () => {
  it("has no write methods and refuses SQL that writes", () => {
    const db = open(tempFile());
    db.read((r) => {
      // @ts-expect-error A Reader has get and all only; this line is the compile-time proof.
      expect(r.run).toBeUndefined();
      // @ts-expect-error
      expect(r.exec).toBeUndefined();
      expect(() =>
        r.get("INSERT INTO watched_companies VALUES ('ashby', 'x', 'X', '2026-12-20T10:00:00.000Z')"),
      ).toThrow(/readonly|read-only/i);
    });
    expect(db.read((r) => r.all("SELECT * FROM watched_companies"))).toEqual([]);
    db.write((w) => w.run("INSERT INTO watched_companies VALUES (?, ?, ?, ?)", ...Object.values(watched("after"))));
    expect(db.read((r) => r.all("SELECT board_token FROM watched_companies"))).toHaveLength(1);
  });
});

describe("two processes", () => {
  it("writing at once lose nothing", async () => {
    const path = tempFile();
    open(path);
    const row = { ats: "lever", name: "Company", added_at: "2026-12-20T10:00:00.000Z" };
    const job = (keyPrefix: string) =>
      runInChildProcess(path, {
        kind: "insert",
        table: "watched_companies",
        keyColumn: "board_token",
        keyPrefix,
        count: 2000,
        row,
      });
    const [a, b] = await Promise.all([job("a-"), job("b-")]);
    expect(a.failed).toEqual({ busy: 0, schemaTooNew: 0, other: 0 });
    expect(b.failed).toEqual({ busy: 0, schemaTooNew: 0, other: 0 });
    expect(a.committed + b.committed).toBe(4000);
    expect(a.writes.first < b.writes.last && b.writes.first < a.writes.last).toBe(true);
    const check = open(path);
    expect(check.read((r) => r.get("SELECT count(*) AS n FROM watched_companies"))).toEqual({ n: 4000 });
  });

  it("opening a new file at once both start, and the schema is made once", async () => {
    const path = tempFile();
    const reports = await Promise.all([
      runInChildProcess(path, { kind: "open", extraMigrations: [] }),
      runInChildProcess(path, { kind: "open", extraMigrations: [] }),
    ]);
    for (const report of reports) {
      expect(report.failed).toEqual({ busy: 0, schemaTooNew: 0, other: 0 });
      expect(report.schemaVersion).toBe(migrations.length);
    }
    const db = open(path);
    expect(db.read((r) => r.get("SELECT count(*) AS n FROM sqlite_master WHERE name = 'applications'"))).toEqual({
      n: 1,
    });
  });
});

describe("schema versions", () => {
  // A throwaway step only this test knows, so the loop is proven on more than one version.
  const v2: Migration = {
    version: migrations.length + 1,
    name: "test-note",
    up: (w) => w.exec("ALTER TABLE watched_companies ADD COLUMN note TEXT NOT NULL DEFAULT ''"),
  };
  const withV2 = [...migrations, v2];

  const v1Fixture: TableRows = {
    profile: [{ id: 1, revision: 3, facts: '{"x":1}', updated_at: "2026-12-01T00:00:00.000Z" }],
    rules_versions: [
      {
        version: 1,
        created_at: "2026-12-01T00:00:00.000Z",
        source: "ai",
        note: "first",
        change_kind: "first",
        rules: "{}",
      },
    ],
    answers: [
      {
        id: "ans_00000001",
        field_kind: "yes_no",
        question: "Relocate?",
        question_norm: "relocate",
        answer: '{"kind":"yes_no","yes":true}',
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
      },
    ],
    applications: [
      {
        id: "app_00000001",
        company: "Acme",
        company_norm: "acme",
        employer_hidden: 0,
        title: "Engineer",
        title_norm: "engineer",
        site_id: null,
        round_id: null,
        posting_id: "pst_00000001",
        stage: "saved",
        stage_actor: "ai",
        stage_note: "",
        revision: 1,
        rules_version: null,
        claimed_at: null,
        not_submitted: "none",
        applied_at: null,
        applied_proof: null,
        success_marker: null,
        cv_kind: "not_recorded",
        resume_file_id: null,
        cv_variant_id: null,
        help: "[]",
        deadline: null,
        deadline_note: "",
        notes: "",
        created_at: "2026-12-01T00:00:00.000Z",
        updated_at: "2026-12-01T00:00:00.000Z",
      },
    ],
    postings: [
      {
        id: "pst_00000001",
        application_id: "app_00000001",
        captured_at: "2026-12-01T00:00:00.000Z",
        source_url: "https://acme.com/jobs/1",
        text: "Build things.",
        text_sha256: "a".repeat(64),
        form_questions: "[]",
        pdf_file: null,
      },
    ],
    watched_companies: [watched("acme")],
  };
  const tables = Object.keys(v1Fixture);

  it("a file at every past version migrates forward with its data intact", () => {
    const expected: Record<number, TableRows> = {
      0: Object.fromEntries(tables.map((t) => [t, []])),
      1: {
        ...v1Fixture,
        answers: (v1Fixture.answers ?? []).map((a) => ({ ...a, same_as: null, facts: null })),
        applications: (v1Fixture.applications ?? []).map((a) => ({ ...a, texts_sent: "[]" })),
        watched_companies: [{ ...watched("acme"), note: "" }],
      },
    };
    for (let version = 0; version < withV2.length; version++) {
      const path = tempFile();
      buildDatabaseAt(path, version, version ? v1Fixture : {}, { now, migrations: withV2 }).close();
      const db = open(path, withV2);
      expect(db.schemaVersion).toBe(withV2.length);
      expect(readAllRows(db, tables)).toEqual(expected[version ? 1 : 0]);
      expect(db.read((r) => r.all("SELECT * FROM stage_events"))).toHaveLength(version >= 1 ? 1 : 0);
    }
  });

  const identityOf = (fullName: unknown) => ({
    identity: { fullName, email: { state: "unanswered" } },
    reviewed: { identity: { state: "confirmed" } },
  });
  const namesAfterMigrating = (fullName: unknown) => {
    const path = tempFile();
    const facts = JSON.stringify(identityOf(fullName));
    buildDatabaseAt(
      path,
      1,
      { profile: [{ id: 1, revision: 2, facts, updated_at: "2026-12-01T00:00:00.000Z" }] },
      {
        now,
        migrations,
      },
    ).close();
    const row = open(path).read((r) => r.get("SELECT facts FROM profile"));
    const identity = JSON.parse(String(row?.facts)).identity;
    return { givenName: identity.givenName, familyName: identity.familyName, fullName: identity.fullName };
  };

  it("adds given and family names to a stored profile, split only from a two-word full name", () => {
    const answered = (value: string) => ({ state: "answered", value });
    const unanswered = { state: "unanswered" };
    expect(namesAfterMigrating(answered("Layla Example"))).toEqual({
      fullName: answered("Layla Example"),
      givenName: answered("Layla"),
      familyName: answered("Example"),
    });
    for (const unclear of [
      answered("Abdel Rahman Ali"),
      answered("Cher"),
      answered("Layla  Example"),
      { state: "declined" },
      unanswered,
    ])
      expect(namesAfterMigrating(unclear)).toEqual({
        fullName: unclear,
        givenName: unanswered,
        familyName: unanswered,
      });
  });

  it("records the help a not-sent reason stands for on rows that name none", () => {
    const path = tempFile();
    const app = v1Fixture.applications?.[0] as Record<string, unknown>;
    const row = (n: number, notSubmitted: string, help: string) => ({
      ...app,
      id: `app_0000000${n}`,
      posting_id: `pst_0000000${n}`,
      not_submitted: notSubmitted,
      help,
    });
    const posting = v1Fixture.postings?.[0] as Record<string, unknown>;
    const rows = [
      row(1, "account_wall", "[]"),
      row(2, "left_for_user", '["captcha"]'),
      row(3, "site_error", "[]"),
      row(4, "upload_unreachable", "[]"),
    ];
    buildDatabaseAt(
      path,
      1,
      {
        applications: rows,
        postings: rows.map((a) => ({ ...posting, id: a.posting_id, application_id: a.id })),
      },
      { now, migrations },
    ).close();
    expect(open(path).read((r) => r.all("SELECT id, help FROM applications ORDER BY id"))).toEqual([
      { id: "app_00000001", help: '["sign_in"]' },
      { id: "app_00000002", help: '["captcha"]' },
      { id: "app_00000003", help: "[]" },
      { id: "app_00000004", help: '["file_upload"]' },
    ]);
  });

  it("a file newer than the code opens but refuses every read and write", () => {
    const path = tempFile();
    open(path, withV2).close();
    opened.length = 0;
    const db = open(path);
    expect(db.schemaVersion).toBe(withV2.length);
    const tooNew = { kind: "schema_too_new", fileVersion: withV2.length, codeVersion: migrations.length };
    expect(() => db.write(() => 1)).toThrow(expect.objectContaining({ failure: tooNew }));
    expect(() => db.read(() => 1)).toThrow(expect.objectContaining({ failure: tooNew }));
  });

  it("a write after another process migrated past this code is refused", async () => {
    const path = tempFile();
    const db = open(path);
    db.write((w) => w.run("INSERT INTO watched_companies VALUES (?, ?, ?, ?)", ...Object.values(watched("before"))));
    const report = await runInChildProcess(path, {
      kind: "open",
      extraMigrations: [
        { name: v2.name, sql: "ALTER TABLE watched_companies ADD COLUMN note TEXT NOT NULL DEFAULT ''" },
      ],
    });
    expect(report.schemaVersion).toBe(withV2.length);
    let failure: unknown;
    try {
      db.write((w) => w.run("DELETE FROM watched_companies"));
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(DatabaseError);
    expect((failure as DatabaseError).failure).toEqual({
      kind: "schema_too_new",
      fileVersion: withV2.length,
      codeVersion: migrations.length,
    });
    const reader = open(path, withV2);
    expect(reader.read((r) => r.all("SELECT board_token FROM watched_companies"))).toEqual([{ board_token: "before" }]);
  });
});

describe("backup, restore and wipe", () => {
  it("backs up the live file, restores into it through the backup API, and another handle sees the result", async () => {
    const path = tempFile();
    const db = open(path);
    const other = open(path);
    db.write((w) => w.run("INSERT INTO watched_companies VALUES (?, ?, ?, ?)", ...Object.values(watched("one"))));
    const exported = tempFile();
    await db.backupTo(exported);
    db.write((w) => w.run("INSERT INTO watched_companies VALUES (?, ?, ?, ?)", ...Object.values(watched("two"))));
    expect(other.read((r) => r.all("SELECT board_token FROM watched_companies ORDER BY 1"))).toHaveLength(2);
    await db.restoreFrom(exported);
    expect(other.read((r) => r.all("SELECT board_token FROM watched_companies"))).toEqual([{ board_token: "one" }]);
    expect(db.read((r) => r.get("PRAGMA journal_mode"))).toEqual({ journal_mode: "wal" });
  });

  it("restores a file from every past version into a live file at the current one, and migrates it", async () => {
    const db = open(tempFile());
    for (let version = 1; version <= migrations.length; version++) {
      const old = tempFile();
      buildDatabaseAt(old, version, { watched_companies: [watched(`v${version}`)] }, { now, migrations }).close();
      await db.restoreFrom(old);
      expect(db.schemaVersion).toBe(migrations.length);
      expect(db.read((r) => r.all("SELECT board_token FROM watched_companies"))).toEqual([
        { board_token: `v${version}` },
      ]);
    }
  });

  it("wipe deletes every row and keeps the schema", () => {
    const path = tempFile();
    buildDatabaseAt(path, migrations.length, { watched_companies: [watched("gone")] }, { now, migrations }).close();
    const db = open(path);
    db.wipe();
    expect(db.read((r) => r.all("SELECT * FROM watched_companies"))).toEqual([]);
    expect(db.schemaVersion).toBe(migrations.length);
    db.write((w) => w.run("INSERT INTO watched_companies VALUES (?, ?, ?, ?)", ...Object.values(watched("new"))));
  });
});
