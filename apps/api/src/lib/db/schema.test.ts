import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Database, migrations, openDatabase, type Writer } from "./database";

// The last guards in the schema hold whichever code writes the row, so these tests write raw SQL.
const AT = "2026-12-20T10:00:00.000Z" as UtcDateTime;
let folder: string;
let db: Database;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "shukatsu-schema-"));
  db = openDatabase(join(folder, "shukatsu.db"), { now: () => AT, migrations });
  db.write((w) => {
    w.run(
      "INSERT INTO rules_versions (version, created_at, source, note, change_kind, rules) VALUES (1, ?, 'ai', '', 'first', '{}')",
      AT,
    );
    w.run(
      "INSERT INTO sites (id, name, home_url, origin, enabled, seconds_between_pages, daily_apply_cap, created_at) VALUES ('wuzzuf', 'Wuzzuf', 'https://wuzzuf.net', 'builtin', 1, 5, 20, ?)",
      AT,
    );
  });
});

afterEach(() => {
  db.close();
  rmSync(folder, { recursive: true, force: true });
});

function insertApplication(w: Writer, id: string, posting: { id: string; write: boolean }) {
  w.run(
    `INSERT INTO applications (id, company, company_norm, employer_hidden, title, title_norm, site_id, posting_id,
       stage, stage_actor, revision, created_at, updated_at)
     VALUES (?, 'Acme', 'acme', 0, 'Frontend Engineer', 'frontend engineer', 'wuzzuf', ?, 'saved', 'ai', 1, ?, ?)`,
    id,
    posting.id,
    AT,
    AT,
  );
  if (posting.write)
    w.run(
      "INSERT INTO postings (id, application_id, captured_at, source_url, text, text_sha256) VALUES (?, ?, ?, 'https://wuzzuf.net/jobs/1', 'Frontend Engineer at Acme.', ?)",
      posting.id,
      id,
      AT,
      "a".repeat(64),
    );
}

type Job = { siteJobId: string | null; url: string };

function screening(w: Writer, id: string, outcome: "ask" | "claimed" | "blocked", job: Job, applicationId?: string) {
  w.run(
    `INSERT INTO screenings (id, site_id, site_job_id, url_norm, url, company, title, actor, outcome, detail, rules_version, application_id, created_at)
     VALUES (?, 'wuzzuf', ?, ?, ?, 'Acme', 'Frontend Engineer', 'gate', ?, '{}', 1, ?, ?)`,
    id,
    job.siteJobId,
    job.url,
    `https://${job.url}`,
    outcome,
    applicationId ?? null,
    AT,
  );
}

/** A claim screening on `job`, with the application and posting a claim always has. */
function claim(w: Writer, id: string, job: Job) {
  insertApplication(w, `app_${id}`, { id: `pst_${id}`, write: true });
  screening(w, id, "claimed", job, `app_${id}`);
}

const resolve = (ask: string, by: string) =>
  db.write((w) => w.run("UPDATE screenings SET resolved_by = ? WHERE id = ?", by, ask));
const resolvedBy = (ask: string) =>
  db.read((r) => r.get("SELECT resolved_by FROM screenings WHERE id = ?", ask)?.resolved_by);

const ONCE = /an ask is resolved once, by a claim on the same job/;

describe("an ask resolves only by citing its screening", () => {
  const job: Job = { siteJobId: "J1", url: "wuzzuf.net/jobs/1" };

  it("is resolved by a claim on the same job, once, and a second claim citing it is refused", () => {
    db.write((w) => {
      screening(w, "scr_ask", "ask", job);
      claim(w, "scr_claim1", job);
      claim(w, "scr_claim2", job);
    });
    resolve("scr_ask", "scr_claim1");
    expect(resolvedBy("scr_ask")).toBe("scr_claim1");
    expect(() => resolve("scr_ask", "scr_claim2")).toThrow(ONCE);
    expect(() => resolve("scr_ask", "scr_claim1")).toThrow(ONCE);
    expect(resolvedBy("scr_ask")).toBe("scr_claim1");
  });

  it("refuses a claim on another job, and a screening that is not a claim", () => {
    db.write((w) => {
      screening(w, "scr_ask", "ask", job);
      claim(w, "scr_other", { siteJobId: "J2", url: "wuzzuf.net/jobs/2" });
      screening(w, "scr_blocked", "blocked", job);
    });
    expect(() => resolve("scr_ask", "scr_other")).toThrow(ONCE);
    expect(() => resolve("scr_ask", "scr_blocked")).toThrow(ONCE);
    expect(resolvedBy("scr_ask")).toBeNull();
  });

  it("matches a job with no site id by its URL only", () => {
    const byUrl: Job = { siteJobId: null, url: "careers.acme.example/jobs/7" };
    db.write((w) => {
      screening(w, "scr_ask", "ask", byUrl);
      claim(w, "scr_elsewhere", { siteJobId: null, url: "careers.acme.example/jobs/8" });
      claim(w, "scr_same", byUrl);
    });
    expect(() => resolve("scr_ask", "scr_elsewhere")).toThrow(ONCE);
    resolve("scr_ask", "scr_same");
    expect(resolvedBy("scr_ask")).toBe("scr_same");
  });
});

describe("stage moves", () => {
  const LATER = "2026-12-20T11:00:00.000Z";
  const move = (to: string, applied: boolean) =>
    db.write((w) =>
      w.run(
        `UPDATE applications SET stage = ?, rules_version = 1, claimed_at = ?,
           applied_at = CASE WHEN ? THEN ? END, applied_proof = CASE WHEN ? THEN 'user_said' END, updated_at = ?
         WHERE id = 'app_1'`,
        to,
        AT,
        applied ? 1 : 0,
        LATER,
        applied ? 1 : 0,
        LATER,
      ),
    );
  const stage = () => db.read((r) => r.get("SELECT stage FROM applications WHERE id = 'app_1'")?.stage);
  const ILLEGAL = /illegal stage change/;

  it("allows saved → submitting → applied → interview, and nothing that could send an applied job again", () => {
    db.write((w) => insertApplication(w, "app_1", { id: "pst_1", write: true }));
    expect(() => move("interview", true)).toThrow(ILLEGAL);
    move("submitting", false);
    expect(() => move("interview", true)).toThrow(ILLEGAL);
    move("applied", true);
    expect(() => move("saved", false)).toThrow(ILLEGAL);
    expect(() => move("submitting", false)).toThrow(ILLEGAL);
    move("interview", true);
    expect(stage()).toBe("interview");
  });

  it("refuses a submitting row with no claim time", () => {
    expect(() =>
      db.write((w) => {
        insertApplication(w, "app_1", { id: "pst_1", write: true });
        w.run("UPDATE applications SET stage = 'submitting' WHERE id = 'app_1'");
      }),
    ).toThrow(/CHECK constraint failed/);
  });

  it("refuses a success marker without the CV that went with it", () => {
    db.write((w) => insertApplication(w, "app_1", { id: "pst_1", write: true }));
    move("submitting", false);
    expect(() =>
      db.write((w) =>
        w.run(
          "UPDATE applications SET stage = 'applied', applied_at = ?, applied_proof = 'success_marker', success_marker = 'Thanks for applying' WHERE id = 'app_1'",
          LATER,
        ),
      ),
    ).toThrow(/CHECK constraint failed/);
    expect(stage()).toBe("submitting");
  });

  it("gives a hidden employer no company key and a named one always one", () => {
    const insert = (hidden: number, norm: string) =>
      db.write((w) => {
        insertApplication(w, "app_1", { id: "pst_1", write: true });
        w.run("UPDATE applications SET employer_hidden = ?, company_norm = ? WHERE id = 'app_1'", hidden, norm);
      });
    expect(() => insert(1, "acme")).toThrow(/CHECK constraint failed/);
    expect(() => insert(0, "")).toThrow(/CHECK constraint failed/);
  });
});

describe("records that never change", () => {
  it("keeps one open round across every writer", () => {
    const open = (id: string) =>
      db.write((w) => w.run("INSERT INTO rounds (id, status, client, started_at) VALUES (?, 'open', '', ?)", id, AT));
    open("rnd_first");
    expect(() => open("rnd_second")).toThrow(/UNIQUE constraint failed/);
  });

  it("moves searched_through only forward", () => {
    const set = (at: string | null) =>
      db.write((w) => w.run("UPDATE sites SET searched_through = ? WHERE id = 'wuzzuf'", at));
    set("2026-12-20T09:00:00.000Z");
    set(AT);
    expect(() => set("2026-12-20T09:30:00.000Z")).toThrow(/searched_through only moves forward/);
    expect(() => set(null)).toThrow(/searched_through only moves forward/);
  });

  it("never changes a posting snapshot, a screening or a rules version", () => {
    const job: Job = { siteJobId: "J1", url: "wuzzuf.net/jobs/1" };
    db.write((w) => claim(w, "scr_claim", job));
    const update = (sql: string) => () => db.write((w) => w.run(sql));
    expect(update("UPDATE postings SET text = 'Edited.' WHERE id = 'pst_scr_claim'")).toThrow(/immutable/);
    expect(update("UPDATE postings SET source_url = 'https://wuzzuf.net/jobs/2' WHERE id = 'pst_scr_claim'")).toThrow(
      /immutable/,
    );
    expect(update("UPDATE screenings SET outcome = 'blocked' WHERE id = 'scr_claim'")).toThrow(/never changes/);
    expect(update("UPDATE screenings SET detail = '{\"x\":1}' WHERE id = 'scr_claim'")).toThrow(/never changes/);
    expect(update("UPDATE rules_versions SET note = 'edited' WHERE version = 1")).toThrow(/append-only/);
  });

  it("lets only an ask carry resolved_by", () => {
    const job: Job = { siteJobId: "J1", url: "wuzzuf.net/jobs/1" };
    db.write((w) => {
      screening(w, "scr_blocked", "blocked", job);
      claim(w, "scr_claim", job);
    });
    expect(() => resolve("scr_blocked", "scr_claim")).toThrow(/CHECK constraint failed/);
    expect(resolvedBy("scr_blocked")).toBeNull();
  });
});

describe("an application without a posting", () => {
  const count = () => db.read((r) => Number(r.get("SELECT count(*) AS n FROM applications")?.n));

  it("fails at COMMIT, not at the insert, and leaves nothing behind", () => {
    let inserted = false;
    expect(() =>
      db.write((w) => {
        insertApplication(w, "app_lost", { id: "pst_never_written", write: false });
        inserted = true;
      }),
    ).toThrow(/FOREIGN KEY constraint failed/);
    expect(inserted).toBe(true);
    expect(count()).toBe(0);
  });

  it("cannot lose its posting later either", () => {
    db.write((w) => insertApplication(w, "app_kept", { id: "pst_kept", write: true }));
    expect(count()).toBe(1);
    expect(() => db.write((w) => w.run("DELETE FROM postings WHERE id = 'pst_kept'"))).toThrow(
      /FOREIGN KEY constraint failed/,
    );
    expect(db.read((r) => r.get("SELECT application_id FROM postings WHERE id = 'pst_kept'"))).toEqual({
      application_id: "app_kept",
    });
  });
});
