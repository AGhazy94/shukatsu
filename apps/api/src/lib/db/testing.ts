import { fork } from "node:child_process";
import {
  type Database,
  type Migration,
  migrations,
  type OpenOptions,
  openDatabase,
  type Row,
  type Writer,
} from "./database";

/** Rows per table, as a test fixture writes them or `readAllRows` returns them. */
export type TableRows = Readonly<Record<string, readonly Row[]>>;

/**
 * A file at schema version `version`: runs `options.migrations` up to that version only, then
 * inserts `fixture` in one write, table by table in the fixture's order.
 */
export function buildDatabaseAt(path: string, version: number, fixture: TableRows, options: OpenOptions): Database {
  const db = openDatabase(path, { ...options, migrations: options.migrations.slice(0, version) });
  db.write((w) => {
    for (const [table, rows] of Object.entries(fixture)) {
      for (const row of rows) {
        const columns = Object.keys(row);
        w.run(
          `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
          ...Object.values(row),
        );
      }
    }
  });
  return db;
}

/** Every row of each table in `tables`, ordered by its primary key. */
export function readAllRows(db: Database, tables: readonly string[]): TableRows {
  return db.read((r) =>
    Object.fromEntries(
      tables.map((table) => {
        const key = r
          .all(`SELECT name, pk FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk`, table)
          .map((c) => `"${String(c.name)}"`);
        const order = key.length ? key.join(", ") : "rowid";
        return [table, r.all(`SELECT * FROM "${table}" ORDER BY ${order}`)];
      }),
    ),
  );
}

/** What one child process is told to do against the shared file. */
export type ChildJob =
  /** Opens the file with the shipped migrations plus `extraMigrations` (SQL steps after them), and exits. */
  | { kind: "open"; extraMigrations: readonly { name: string; sql: string }[] }
  /** Inserts `count` rows into `table` through `write`, each with `keyColumn` set to `keyPrefix` + its number. */
  | { kind: "insert"; table: string; keyColumn: string; count: number; keyPrefix: string; row: Row }
  /** Keeps the file open and answers `{ count: table }` messages until told `"exit"`. */
  | { kind: "hold" };

export type ChildReport = {
  /** Writes that committed, as the child counted them. */
  committed: number;
  /** Failures by kind; a `busy` here means a write was lost. */
  failed: { busy: number; schemaTooNew: number; other: number };
  schemaVersion: number;
  /** Wall-clock span of the writes, so a test can prove the two processes overlapped. */
  writes: { first: number; last: number };
};

/** The shipped list plus SQL-only steps after it; how a child migrates past this code. */
export function withExtraSteps(extra: readonly { name: string; sql: string }[]): Migration[] {
  return [
    ...migrations,
    ...extra.map((step, i) => ({
      version: migrations.length + i + 1,
      name: step.name,
      up: (w: Writer) => w.exec(step.sql),
    })),
  ] satisfies Migration[];
}

/**
 * Runs `job` in a separate Node process (`child_process.fork` of `child.ts`) against the file at
 * `path`, so two processes really hold two connections.
 */
export function runInChildProcess(path: string, job: ChildJob): Promise<ChildReport> {
  return new Promise((resolve, reject) => {
    const child = fork(new URL("./child.ts", import.meta.url), [path, JSON.stringify(job)], {
      execArgv: ["--import", import.meta.resolve("tsx")],
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    let report: ChildReport | undefined;
    child.on("message", (message) => {
      report = message as ChildReport;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (report) resolve(report);
      else reject(new Error(`child exited with code ${code} and no report`));
    });
  });
}

/** A process that keeps its own connection open, so a test can see what another process sees. */
export type HeldDatabase = {
  count(table: string): Promise<number>;
  /** Resolves once the child sits inside a read transaction it keeps open for `ms`. */
  readFor(ms: number): Promise<void>;
  close(): Promise<void>;
};

export function holdInChildProcess(path: string): Promise<HeldDatabase> {
  const job: ChildJob = { kind: "hold" };
  const child = fork(new URL("./child.ts", import.meta.url), [path, JSON.stringify(job)], {
    execArgv: ["--import", import.meta.resolve("tsx")],
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const next = () =>
    new Promise<unknown>((resolve, reject) => {
      child.once("message", resolve);
      child.once("error", reject);
    });
  return next().then(() => ({
    count: (table) => {
      const answer = next();
      child.send({ count: table });
      return answer as Promise<number>;
    },
    readFor: async (ms) => {
      const answer = next();
      child.send({ readFor: ms });
      await answer;
    },
    close: () =>
      new Promise<void>((resolve) => {
        child.once("exit", () => resolve());
        child.send("exit");
      }),
  }));
}
