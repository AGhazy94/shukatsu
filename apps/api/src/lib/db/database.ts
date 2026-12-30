/**
 * The only file that imports node:sqlite. No connection or statement escapes it; every other
 * module gets a `Reader` or a `Writer`. Rules (design, "How it runs", all measured in Phase 1):
 *  - every connection opens with a 5000 ms busy timeout, foreign keys on, `journal_mode = WAL`;
 *  - `write` is the only way to change data, and it always starts with `BEGIN IMMEDIATE`;
 *  - migrations run one step per `BEGIN IMMEDIATE` transaction and re-read `user_version` inside it;
 *  - a file newer than the code is never written: every call fails with `schema_too_new`.
 */
import { readFileSync } from "node:fs";
import { backup, DatabaseSync, type StatementSync } from "node:sqlite";
import type { UtcDateTime } from "@shukatsu/shared/domain";

export const BUSY_TIMEOUT_MS = 5000;

export type SqlValue = null | number | bigint | string | Uint8Array;
export type Row = Readonly<Record<string, SqlValue>>;

/** Runs inside `read`, with `PRAGMA query_only` on, so SQL that writes fails even if passed here. */
export type Reader = {
  get(sql: string, ...params: SqlValue[]): Row | undefined;
  all(sql: string, ...params: SqlValue[]): Row[];
};

/** Runs inside `write`'s `BEGIN IMMEDIATE`. Only `write` and a migration step ever hold one. */
export type Writer = Reader & {
  run(sql: string, ...params: SqlValue[]): { changes: number; lastInsertRowid: number | bigint };
  /** Several statements with no parameters; for migration files. */
  exec(sql: string): void;
};

/** What a service turns into the `database_busy` or `update_required` tool error. */
export type DatabaseFailure =
  /** Another process held the write lock past the busy timeout. Nothing was written. */
  | { kind: "busy" }
  /** The file's `user_version` is above the last migration this code knows. */
  | { kind: "schema_too_new"; fileVersion: number; codeVersion: number }
  /** `restoreFrom` was given a file that is not a Shukatsu database. Nothing was written. */
  | { kind: "not_a_backup" }
  /** The live file is not the schema the migrations make; only `restoreFrom` and `wipe` still work. */
  | { kind: "damaged"; reason: string };

function message(failure: DatabaseFailure) {
  switch (failure.kind) {
    case "busy":
      return "database is busy";
    case "not_a_backup":
      return "the file is not a Shukatsu database";
    case "schema_too_new":
      return `database schema ${failure.fileVersion} is newer than this code`;
    case "damaged":
      return `the Shukatsu data file is damaged (${failure.reason}). In the Shukatsu app, open Settings and import an export, or delete everything to start again.`;
  }
}

export class DatabaseError extends Error {
  readonly failure: DatabaseFailure;
  constructor(failure: DatabaseFailure) {
    super(message(failure));
    this.name = "DatabaseError";
    this.failure = failure;
  }
}

/**
 * One step from `version - 1` to `version`. `up` runs inside the step's `BEGIN IMMEDIATE`; the
 * runner sets `user_version = version` before COMMIT.
 */
export type Migration = { readonly version: number; readonly name: string; readonly up: (db: Writer) => void };

/** Ordered and gapless: entry i has version i + 1. `openDatabase` refuses a list that is not. */
export type Migrations = readonly Migration[];

const sqlFile = (name: string) => readFileSync(new URL(`./migrations/${name}`, import.meta.url), "utf8");

/** The list the shipped code runs (`lib/db/migrations/`, one file per step). */
export const migrations: Migrations = [
  { version: 1, name: "init", up: (db) => db.exec(sqlFile("001-init.sql")) },
  { version: 2, name: "given-family-name", up: (db) => db.exec(sqlFile("002-given-family-name.sql")) },
  { version: 3, name: "not-submitted-help", up: (db) => db.exec(sqlFile("003-not-submitted-help.sql")) },
  { version: 4, name: "texts-sent", up: (db) => db.exec(sqlFile("004-texts-sent.sql")) },
  { version: 5, name: "resume-titles", up: (db) => db.exec(sqlFile("005-resume-titles.sql")) },
  { version: 6, name: "answer-source", up: (db) => db.exec(sqlFile("006-answer-source.sql")) },
  { version: 7, name: "searches-left-out", up: (db) => db.exec(sqlFile("007-searches-left-out.sql")) },
];

export type OpenOptions = {
  /** The clock every service in this process reads; tests pass a fixed one. */
  now: () => UtcDateTime;
  /** The shipped `migrations`, or in tests a prefix to build an older file or a longer list to test a step. */
  migrations: Migrations;
};

export type RestoreOptions = {
  /** A table the file may hold beyond the schema, exactly as `sql` makes it; dropped from the live file after the restore. */
  carried?: { table: string; sql: string };
  /** Reads the file after its schema passed; a throw leaves the live database as it was. */
  check?: (source: Reader) => void;
};

export type Database = {
  /** The file's `user_version` after this process opened (and maybe migrated) it. */
  readonly schemaVersion: number;
  readonly now: () => UtcDateTime;
  /** A read with no transaction of its own. Throws `DatabaseError` when the file has become too new. */
  read<T>(fn: (db: Reader) => T): T;
  /**
   * `BEGIN IMMEDIATE`, re-read `user_version` (another process may have migrated since open), run
   * `fn`, COMMIT; ROLLBACK and rethrow on any throw. Nesting throws. Lock wait over the busy
   * timeout throws `DatabaseError` busy.
   */
  write<T>(fn: (db: Writer) => T): T;
  /**
   * SQLite's online backup of the live file to `file`, consistent while other processes write. The
   * copy is left as one file with no WAL; `extend` then writes into the copy only, in one transaction.
   */
  backupTo(file: string, extend?: (copy: Writer) => void): Promise<void>;
  /**
   * Restores `file` into the live database through the backup API, never by renaming over it. A file
   * that is not the migrations' schema at its version, or fails integrity or foreign key checks, is not_a_backup.
   */
  restoreFrom(file: string, options?: RestoreOptions): Promise<void>;
  /** Replaces the whole schema with a new empty one in one transaction, then `VACUUM`; works on a damaged file too. Files are the caller's. */
  wipe(): void;
  close(): void;
};

const SQLITE_BUSY = 5;
const SQLITE_LOCKED = 6;

function asBusy(error: unknown): unknown {
  const code = (error as { errcode?: number }).errcode;
  return code === SQLITE_BUSY || code === SQLITE_LOCKED ? new DatabaseError({ kind: "busy" }) : error;
}

const isBusy = (error: unknown) => asBusy(error) instanceof DatabaseError;

/**
 * Switching a new file to WAL needs an exclusive lock, and SQLite answers a second process doing
 * the same at once with an immediate busy instead of waiting, so this waits by hand.
 */
function enterWal(conn: DatabaseSync) {
  const deadline = Date.now() + BUSY_TIMEOUT_MS;
  for (;;) {
    try {
      conn.exec("PRAGMA journal_mode = WAL");
      return;
    } catch (error) {
      if (!isBusy(error) || Date.now() > deadline) throw asBusy(error);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5 + Math.random() * 20);
    }
  }
}

function connect(path: string) {
  const conn = new DatabaseSync(path, { timeout: BUSY_TIMEOUT_MS, enableForeignKeyConstraints: true });
  try {
    // Some older Node versions ignore the `timeout` option without a word.
    conn.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    enterWal(conn);
    conn.exec("PRAGMA secure_delete = ON");
  } catch (error) {
    conn.close();
    throw error;
  }
  return conn;
}

/** Statements prepared once per connection. */
function statements(conn: DatabaseSync) {
  const cache = new Map<string, StatementSync>();
  const prepare = (sql: string) => {
    let statement = cache.get(sql);
    if (!statement) {
      statement = conn.prepare(sql);
      cache.set(sql, statement);
    }
    return statement;
  };
  const reader: Reader = {
    get: (sql, ...params) => prepare(sql).get(...params) as Row | undefined,
    all: (sql, ...params) => prepare(sql).all(...params) as Row[],
  };
  const writer: Writer = {
    ...reader,
    run: (sql, ...params) => {
      const { changes, lastInsertRowid } = prepare(sql).run(...params);
      return { changes: Number(changes), lastInsertRowid };
    },
    exec: (sql) => conn.exec(sql),
  };
  return { reader, writer };
}

const userVersion = (conn: DatabaseSync) => Number(conn.prepare("PRAGMA user_version").get()?.user_version ?? 0);

/** BEGIN IMMEDIATE, `fn`, COMMIT; ROLLBACK on any throw, including a deferred foreign key failing at COMMIT. */
function immediate<T>(conn: DatabaseSync, fn: () => T): T {
  try {
    conn.exec("BEGIN IMMEDIATE");
  } catch (error) {
    throw asBusy(error);
  }
  try {
    const result = fn();
    conn.exec("COMMIT");
    return result;
  } catch (error) {
    if (conn.isTransaction) conn.exec("ROLLBACK");
    throw asBusy(error);
  }
}

function checkGapless(list: Migrations) {
  list.forEach((step, i) => {
    if (step.version !== i + 1) throw new Error(`migrations must be gapless: entry ${i} has version ${step.version}`);
  });
}

/** Runs each missing step in its own transaction; stops at a file newer than the list. */
function migrate(conn: DatabaseSync, writer: Writer, list: Migrations) {
  if (userVersion(conn) >= list.length) return;
  for (const step of list) {
    const done = immediate(conn, () => {
      const version = userVersion(conn);
      if (version >= step.version) return version > list.length;
      step.up(writer);
      conn.exec(`PRAGMA user_version = ${step.version}`);
      return false;
    });
    if (done) return;
  }
}

/** Every schema object as `type name table sql`; autoindexes and sqlite_sequence follow from the tables. */
function schemaOf(conn: DatabaseSync): string[] {
  return conn
    .prepare(
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name <> 'sqlite_sequence' ORDER BY type, name",
    )
    .all()
    .map((row) => JSON.stringify(row));
}

const references = new WeakMap<Migrations, Map<string, string[]>>();

/** The schema `list` makes up to `version`, plus `extra` DDL, built once in memory. */
function referenceSchema(list: Migrations, version: number, extra = ""): string[] {
  const built = references.get(list) ?? new Map<string, string[]>();
  references.set(list, built);
  const key = `${version}\n${extra}`;
  const known = built.get(key);
  if (known) return known;
  const memory = new DatabaseSync(":memory:");
  try {
    const { writer } = statements(memory);
    for (const step of list.slice(0, version)) step.up(writer);
    if (extra) memory.exec(extra);
    const schema = schemaOf(memory);
    built.set(key, schema);
    return schema;
  } finally {
    memory.close();
  }
}

const sameSchema = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((row, i) => row === b[i]);

/** Migrates, then checks the file holds exactly the schema the migrations make; why not, or null. Busy throws. */
function damage(conn: DatabaseSync, writer: Writer, list: Migrations): string | null {
  try {
    migrate(conn, writer, list);
    conn.exec("BEGIN");
    try {
      const version = userVersion(conn);
      if (version > list.length || sameSchema(schemaOf(conn), referenceSchema(list, version))) return null;
      return `its tables are not Shukatsu's schema ${version}`;
    } finally {
      conn.exec("COMMIT");
    }
  } catch (error) {
    if (isBusy(error)) throw asBusy(error);
    return error instanceof Error ? error.message : String(error);
  }
}

/** Whether `source` is a Shukatsu database at `version`, whole: its schema, integrity and foreign keys. */
function isBackup(source: DatabaseSync, list: Migrations, version: number, carried?: { sql: string }): boolean {
  try {
    const schema = schemaOf(source);
    const fits =
      sameSchema(schema, referenceSchema(list, version)) ||
      (carried !== undefined && sameSchema(schema, referenceSchema(list, version, carried.sql)));
    if (!fits) return false;
    const integrity = source.prepare("PRAGMA integrity_check").all();
    if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") return false;
    return source.prepare("PRAGMA foreign_key_check").all().length === 0;
  } catch {
    return false;
  }
}

/** Empties the WAL file, so pages a wipe or restore replaced are not left readable in it. */
function truncateWal(conn: DatabaseSync) {
  let busy: unknown;
  try {
    busy = conn.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get()?.busy;
  } catch (error) {
    throw asBusy(error);
  }
  // The checkpoint waits for readers through the busy timeout; one still reading after it is busy.
  if (busy !== 0) throw new DatabaseError({ kind: "busy" });
}

/**
 * Opens the file at `path` (creating it), applies the connection rules, then runs each missing
 * migration in its own step. A newer file opens but every call is schema_too_new; a file that is not
 * the migrations' schema opens but every call but `restoreFrom` and `wipe` is damaged, so the user can still fix it.
 */
export function openDatabase(path: string, options: OpenOptions): Database {
  checkGapless(options.migrations);
  const codeVersion = options.migrations.length;
  const conn = connect(path);
  const { reader, writer } = statements(conn);
  let damaged: string | null;
  try {
    damaged = damage(conn, writer, options.migrations);
  } catch (error) {
    conn.close();
    throw error;
  }
  let schemaVersion = userVersion(conn);
  let active = false;

  // Checked again on each call, so a file another process restored or wiped is usable here too.
  const ready = () => {
    if (damaged !== null) damaged = damage(conn, writer, options.migrations);
    if (damaged !== null) throw new DatabaseError({ kind: "damaged", reason: damaged });
  };

  const checkVersion = () => {
    const fileVersion = userVersion(conn);
    schemaVersion = fileVersion;
    if (fileVersion > codeVersion) throw new DatabaseError({ kind: "schema_too_new", fileVersion, codeVersion });
  };

  const exclusive = <T>(fn: () => T): T => {
    if (active) throw new Error("database calls do not nest: finish the read or write first");
    active = true;
    try {
      return fn();
    } finally {
      active = false;
    }
  };

  return {
    get schemaVersion() {
      return schemaVersion;
    },
    now: options.now,
    read: (fn) =>
      exclusive(() => {
        ready();
        checkVersion();
        conn.exec("PRAGMA query_only = ON");
        try {
          return fn(reader);
        } finally {
          conn.exec("PRAGMA query_only = OFF");
        }
      }),
    write: (fn) =>
      exclusive(() => {
        ready();
        return immediate(conn, () => {
          checkVersion();
          return fn(writer);
        });
      }),
    backupTo: async (file, extend) => {
      exclusive(() => {
        ready();
        checkVersion();
      });
      await backup(conn, file);
      const copy = new DatabaseSync(file);
      try {
        copy.exec("PRAGMA journal_mode = DELETE");
        if (extend) immediate(copy, () => extend(statements(copy).writer));
      } finally {
        copy.close();
      }
    },
    restoreFrom: async (file, { carried, check } = {}) => {
      let source: DatabaseSync | undefined;
      let fileVersion: number;
      try {
        // integrity_check skips CHECK constraints on a read-only connection, so the file is opened query-only instead.
        source = new DatabaseSync(file);
        source.exec("PRAGMA query_only = ON");
        fileVersion = userVersion(source);
      } catch {
        source?.close();
        throw new DatabaseError({ kind: "not_a_backup" });
      }
      try {
        if (fileVersion > codeVersion) throw new DatabaseError({ kind: "schema_too_new", fileVersion, codeVersion });
        // A file no migration ever ran on would restore as an empty database.
        if (fileVersion < 1 || !isBackup(source, options.migrations, fileVersion, carried))
          throw new DatabaseError({ kind: "not_a_backup" });
        check?.(statements(source).reader);
        await backup(source, path);
      } finally {
        source.close();
      }
      enterWal(conn);
      // DDL is checked against this connection's cached schema at prepare time; reading the schema table reloads it.
      conn.prepare("SELECT count(*) FROM sqlite_master").get();
      if (carried) immediate(conn, () => conn.exec(`DROP TABLE IF EXISTS "${carried.table}"`));
      damaged = damage(conn, writer, options.migrations);
      schemaVersion = userVersion(conn);
      truncateWal(conn);
    },
    wipe: () => {
      exclusive(() => {
        // Dropping a table checks foreign keys against parents already dropped; the pragma only changes outside a transaction.
        conn.exec("PRAGMA foreign_keys = OFF");
        try {
          immediate(conn, () => {
            const fileVersion = userVersion(conn);
            if (fileVersion > codeVersion)
              throw new DatabaseError({ kind: "schema_too_new", fileVersion, codeVersion });
            const objects = conn
              .prepare(
                "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'view') AND name <> 'sqlite_sequence'",
              )
              .all() as { type: string; name: string }[];
            for (const { type, name } of objects)
              conn.exec(`DROP ${type === "view" ? "VIEW" : "TABLE"} IF EXISTS "${name.replaceAll('"', '""')}"`);
            for (const step of options.migrations) step.up(writer);
            conn.exec(`PRAGMA user_version = ${codeVersion}`);
          });
        } finally {
          conn.exec("PRAGMA foreign_keys = ON");
        }
        conn.exec("VACUUM");
        truncateWal(conn);
      });
      damaged = null;
      schemaVersion = codeVersion;
    },
    close: () => conn.close(),
  };
}
