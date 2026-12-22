import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { HttpUrl, UtcDateTime } from "@shukatsu/shared/domain";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DataFolder, openDataFolder } from "@/lib/data-folder";
import { type Database, migrations, openDatabase } from "@/lib/db/database";
import { holdInChildProcess, withExtraSteps } from "@/lib/db/testing";
import { createServices } from "@/services";
import { startWebServer, type WebServer } from "@/web/server";

const NOW = "2026-12-20T10:00:00.000Z" as UtcDateTime;
const KEY = "k".repeat(43);
let root: string;
let folder: DataFolder;
let db: Database;
let server: WebServer;
let base: string;
let opened: string[];

const host = () => `127.0.0.1:${server.port}`;
const origin = () => `http://${host()}`;
const bearer = () => `Bearer ${KEY}`;

const binaryBody = (res: unknown, done: (err: Error | null, body: Buffer) => void) => {
  const r = res as NodeJS.ReadableStream;
  const chunks: Buffer[] = [];
  r.on("data", (c: Buffer) => chunks.push(c));
  r.on("end", () => done(null, Buffer.concat(chunks)));
};

/** Which of the database file and its WAL files hold `text`, as UTF-8 or UTF-16 bytes. */
function filesHolding(dataRoot: string, text: string) {
  const needles = [Buffer.from(text, "utf8"), Buffer.from(text, "utf16le")];
  return ["shukatsu.db", "shukatsu.db-wal", "shukatsu.db-shm"].filter((name) => {
    const file = join(dataRoot, name);
    return existsSync(file) && needles.some((needle) => readFileSync(file).includes(needle));
  });
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "shukatsu-web-"));
  folder = openDataFolder(join(root, "data"));
  db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  const staticDir = join(root, "dist");
  mkdirSync(join(staticDir, "assets"), { recursive: true });
  writeFileSync(join(staticDir, "index.html"), "<!doctype html><title>Shukatsu</title><div id=root></div>");
  writeFileSync(join(staticDir, "assets", "app.js"), "console.log('app')");
  opened = [];
  const services = createServices({ db, folder, fetch, openApp: async () => ({ error: never() }) });
  server = await startWebServer({
    services,
    key: KEY,
    staticDir,
    version: "0.0.0-test",
    showFolder: async (path) => {
      opened.push(path);
      return true;
    },
  });
  base = origin();
});

afterEach(async () => {
  await server.close();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

function never(): never {
  throw new Error("open_app is not reachable from the web door");
}

const job = (url: string) => ({
  job: {
    urls: [url as HttpUrl],
    employer: { kind: "named", name: "Acme" },
    title: "Frontend Engineer",
    place: { kind: "remote", openTo: { kind: "anywhere" } },
    pay: { kind: "not_stated" },
    employment: { kind: "not_stated" },
    residency: { kind: "none_stated" },
    postingText: "Frontend Engineer at Acme. Build the UI.",
    formQuestions: [],
  },
  as: { kind: "to_apply_later" },
  deadline: { kind: "none" },
});

/** Every route the server answers, as the guard sees it. */
const ROUTES: { method: "get" | "post"; path: string; body?: unknown }[] = [
  { method: "get", path: "/" },
  { method: "get", path: "/today" },
  { method: "get", path: "/assets/app.js" },
  { method: "get", path: "/api/ping" },
  { method: "get", path: "/api/status" },
  { method: "get", path: "/api/applications" },
  { method: "get", path: "/api/data-folder" },
  { method: "get", path: "/api/export" },
  { method: "get", path: "/api/nowhere" },
  { method: "post", path: "/api/session", body: { key: KEY } },
  { method: "post", path: "/api/data-folder/show" },
  { method: "post", path: "/api/import" },
  { method: "post", path: "/api/delete-everything", body: { confirm: "delete everything" } },
  { method: "post", path: "/api/tools/get_profile", body: { parts: ["rules"] } },
];

function send(route: (typeof ROUTES)[number], headers: Record<string, string>) {
  const req = request(base)[route.method](route.path).set(headers);
  return route.body === undefined ? req : req.send(route.body as object);
}

describe("the guard", () => {
  it("answers 403 to a forged Host on every route, static files included", async () => {
    for (const route of ROUTES) {
      const res = await send(route, { Host: `evil.example:${server.port}`, Authorization: bearer(), Origin: origin() });
      expect(res.status, `${route.method} ${route.path}`).toBe(403);
    }
    const otherPort = await send(ROUTES[3] as never, { Host: "127.0.0.1:1", Authorization: bearer() });
    expect(otherPort.status).toBe(403);
  });

  it("serves localhost:<port> as well as 127.0.0.1:<port>", async () => {
    const res = await request(base)
      .get("/api/ping")
      .set({ Host: `localhost:${server.port}`, Authorization: bearer() });
    expect(res.status).toBe(200);
  });

  it("answers 401 to every API route without the key, and to a wrong key", async () => {
    for (const route of ROUTES.filter((r) => r.path.startsWith("/api/") && r.path !== "/api/session")) {
      const res = await send(route, { Origin: origin() });
      expect(res.status, `${route.method} ${route.path}`).toBe(401);
    }
    const wrong = await request(base)
      .get("/api/ping")
      .set("Authorization", `Bearer ${"x".repeat(43)}`);
    expect(wrong.status).toBe(401);
    const bare = await request(base).get("/api/ping").set("Authorization", KEY);
    expect(bare.status).toBe(401);
  });

  it("serves the app shell without the key, since the key arrives in the fragment", async () => {
    const res = await request(base).get("/tracker");
    expect(res.status).toBe(200);
    expect(res.text).toContain("<div id=root>");
  });

  it("serves the app shell from a folder under a dot folder, as npx installs it in ~/.npm/_npx", async () => {
    const staticDir = join(root, ".npm", "_npx", "web");
    mkdirSync(staticDir, { recursive: true });
    writeFileSync(join(staticDir, "index.html"), "<!doctype html><div id=root></div>");
    const services = createServices({ db, folder, fetch, openApp: async () => ({ error: never() }) });
    const npx = await startWebServer({ services, key: KEY, staticDir, version: "0", showFolder: async () => true });
    try {
      const res = await request(`http://127.0.0.1:${npx.port}`).get("/today");
      expect(res.status).toBe(200);
      expect(res.text).toContain("<div id=root>");
    } finally {
      await npx.close();
    }
  });

  it("answers 404 to a missing file instead of the app shell, so a stale page fails plainly", async () => {
    const res = await request(base).get("/assets/gone-1234.js");
    expect(res.status).toBe(404);
    expect(res.text).not.toContain("<div id=root>");
  });

  it("refuses a state-changing request whose Origin is missing or foreign", async () => {
    for (const route of ROUTES.filter((r) => r.method === "post")) {
      const none = await send(route, { Authorization: bearer() });
      expect(none.status, `${route.path} without Origin`).toBe(403);
      const foreign = await send(route, { Authorization: bearer(), Origin: "http://evil.example" });
      expect(foreign.status, `${route.path} from another origin`).toBe(403);
    }
    expect(opened).toEqual([]);
  });

  it("sends the fixed headers on every response, errors included", async () => {
    for (const route of ROUTES) {
      for (const headers of [{ Authorization: bearer(), Origin: origin() }, { Host: "evil.example" }] as Record<
        string,
        string
      >[]) {
        const res = await send(route, headers);
        expect(res.headers["content-security-policy"], route.path).toContain("frame-ancestors 'none'");
        expect(res.headers["x-content-type-options"], route.path).toBe("nosniff");
        expect(res.headers["referrer-policy"], route.path).toBe("no-referrer");
      }
    }
  });
});

describe("the launch key", () => {
  it("checks the launch key and sets no cookie, since a browser sends cookies to every port of the host", async () => {
    const res = await request(base).post("/api/session").set("Origin", origin()).send({ key: KEY });
    expect(res.status).toBe(204);
    expect(res.headers["set-cookie"]).toBeUndefined();
    const ping = await request(base).get("/api/ping").set("Authorization", bearer());
    expect(ping.status).toBe(200);
  });

  it("refuses the key in a cookie: only the Authorization header carries it", async () => {
    const res = await request(base).get("/api/ping").set("Cookie", `shukatsu_${server.port}=${KEY}`);
    expect(res.status).toBe(401);
  });

  it("refuses a wrong key with 401 and sets no cookie", async () => {
    const res = await request(base).post("/api/session").set("Origin", origin()).send({ key: "nope" });
    expect(res.status).toBe(401);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("never writes the key into any response body, and sets no cookie anywhere", async () => {
    const authed = { Authorization: bearer(), Origin: origin() };
    // Data first, so the tracker, detail and export bodies are not empty.
    await request(base).post("/api/tools/save_job").set(authed).send(job("https://jobs.example/1"));
    const bodies: string[] = [];
    const cookies: string[] = [];
    for (const route of ROUTES.filter((r) => r.path !== "/api/delete-everything")) {
      for (const headers of [authed, {}, { Host: "evil.example" }, { Authorization: bearer() }] as Record<
        string,
        string
      >[]) {
        const res = await send(route, headers)
          .buffer(true)
          .parse((r, done) => {
            const chunks: Buffer[] = [];
            r.on("data", (c: Buffer) => chunks.push(c));
            r.on("end", () => done(null, Buffer.concat(chunks)));
          });
        bodies.push(`${route.method} ${route.path} ${res.status}\n${(res.body as Buffer).toString("latin1")}`);
        if (res.headers["set-cookie"]) cookies.push(`${route.method} ${route.path}`);
      }
    }
    const deleted = await send(ROUTES.find((r) => r.path === "/api/delete-everything") as never, authed);
    bodies.push(deleted.text);
    expect(bodies.length).toBeGreaterThan(40);
    for (const body of bodies) expect(body).not.toContain(KEY);
    expect(cookies).toEqual([]);
  });
});

describe("one set of services, two doors", () => {
  const authed = () => ({ Authorization: bearer(), Origin: origin() });

  it("calls the same tool handlers MCP uses, as the user", async () => {
    const saved = await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    expect(saved.status).toBe(200);
    expect(saved.body.result).toMatchObject({ kind: "saved", application: { company: "Acme", stage: "saved" } });
    const id = saved.body.result.application.id;
    const detail = await request(base).post("/api/tools/get_application").set(authed()).send({ applicationId: id });
    expect(detail.body.result.application.history[0]).toMatchObject({ to: "saved", actor: "user" });
    const missing = await request(base)
      .post("/api/tools/get_application")
      .set(authed())
      .send({ applicationId: "app_zzzzzzzz" });
    expect(missing.status).toBe(200);
    expect(missing.body.error).toMatchObject({ code: "not_found" });
  });

  it("answers 400 to input the tool's schema refuses, and 404 to a tool the web does not serve", async () => {
    const bad = await request(base).post("/api/tools/get_profile").set(authed()).send({ parts: [] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("invalid_request");
    for (const name of ["open_app", "claim_application", "toString", "constructor"]) {
      const res = await request(base).post(`/api/tools/${name}`).set(authed()).send({});
      expect(res.status, name).toBe(404);
    }
  });

  it("lists applications by the date applied, newest first, and by the last change before that", async () => {
    const save = async (n: number, company: string, as: object) => {
      const sent = job(`https://jobs.example/${n}`);
      sent.job.employer = { kind: "named", name: company };
      const res = await request(base)
        .post("/api/tools/save_job")
        .set(authed())
        .send({ ...sent, as });
      return res.body.result.application as { id: string; revision: number };
    };
    const appliedOn = (day: string) => ({
      kind: "applied_by_user",
      appliedOn: day,
      cvSent: { kind: "not_recorded" },
    });
    await save(1, "Saved Today", { kind: "to_apply_later" });
    await save(2, "Applied March", appliedOn("2026-03-14"));
    const oldest = await save(3, "Applied November", appliedOn("2025-11-03"));
    await request(base)
      .post("/api/tools/update_stage")
      .set(authed())
      .send({
        applicationId: oldest.id,
        baseRevision: oldest.revision,
        change: { kind: "stage", stage: "interview" },
        deadline: { kind: "keep" },
        note: "",
      });
    const list = await request(base).get("/api/applications").set(authed());
    expect(
      list.body.applications.map((a: { company: string; stage: string; appliedAt: string | null }) => [
        a.company,
        a.stage,
        a.appliedAt,
      ]),
    ).toEqual([
      ["Saved Today", "saved", null],
      ["Applied March", "applied", "2026-03-14T00:00:00.000Z"],
      ["Applied November", "interview", "2025-11-03T00:00:00.000Z"],
    ]);
  });

  it("filters applications by stage and text", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    const second = job("https://jobs.example/2");
    second.job.employer = { kind: "named", name: "Globex" };
    await request(base).post("/api/tools/save_job").set(authed()).send(second);
    const all = await request(base).get("/api/applications").set(authed());
    expect(all.status).toBe(200);
    expect(all.body.applications.map((a: { company: string }) => a.company).sort()).toEqual(["Acme", "Globex"]);
    const one = await request(base).get("/api/applications?q=glob").set(authed());
    expect(one.body.applications.map((a: { company: string }) => a.company)).toEqual(["Globex"]);
    const none = await request(base).get("/api/applications?stage=offer").set(authed());
    expect(none.body.applications).toEqual([]);
  });

  it("reports a first run until something is saved", async () => {
    const before = await request(base).get("/api/status").set(authed());
    expect(before.body).toEqual({ firstRun: true, version: "0.0.0-test" });
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    const profile = await request(base)
      .post("/api/tools/get_profile")
      .set(authed())
      .send({ parts: ["identity"] });
    const identity = profile.body.result.parts[0].value;
    await request(base)
      .post("/api/tools/save_profile")
      .set(authed())
      .send({
        baseRevision: 1,
        sections: [{ section: "identity", value: { ...identity, fullName: { state: "answered", value: "Mona Ali" } } }],
        confirm: [],
      });
    const after = await request(base).get("/api/status").set(authed());
    expect(after.body.firstRun).toBe(false);
  });

  it("describes the data folder and opens it through the OS", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    const info = await request(base).get("/api/data-folder").set(authed());
    expect(info.body).toMatchObject({ applications: 1, postings: 1, cvs: 0, resumes: 0 });
    expect(info.body.bytes).toBeGreaterThan(0);
    const shown = await request(base).post("/api/data-folder/show").set(authed());
    expect(shown.status).toBe(204);
    expect(opened).toEqual([folder.root]);
  });

  it("deletes everything only with the typed phrase, rows and files both", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    writeFileSync(join(folder.resumes, "cv.pdf"), "pdf");
    writeFileSync(join(folder.postings, "page.pdf"), "pdf");
    const wrong = await request(base).post("/api/delete-everything").set(authed()).send({ confirm: "delete" });
    expect(wrong.status).toBe(400);
    expect(readdirSync(folder.resumes)).toEqual(["cv.pdf"]);
    const res = await request(base).post("/api/delete-everything").set(authed()).send({ confirm: "delete everything" });
    expect(res.status).toBe(204);
    const list = await request(base).get("/api/applications").set(authed());
    expect(list.body.applications).toEqual([]);
    for (const sub of [folder.resumes, folder.cvs, folder.postings]) {
      expect(existsSync(sub)).toBe(true);
      expect(readdirSync(sub)).toEqual([]);
    }
    expect((await request(base).get("/api/status").set(authed())).body.firstRun).toBe(true);
  });
});

describe("export, import and delete everything through the live database", () => {
  const authed = () => ({ Authorization: bearer(), Origin: origin() });
  const binary = (res: unknown, done: (err: Error | null, body: Buffer) => void) => {
    const r = res as NodeJS.ReadableStream;
    const chunks: Buffer[] = [];
    r.on("data", (c: Buffer) => chunks.push(c));
    r.on("end", () => done(null, Buffer.concat(chunks)));
  };

  it("round-trips export then import while another process holds the file, and that process sees the rows", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    const exported = await request(base).get("/api/export").set(authed()).buffer(true).parse(binary);
    expect(exported.status).toBe(200);
    expect(exported.headers["content-disposition"]).toMatch(
      /^attachment; filename="?shukatsu-export-2026-12-20\.db"?$/,
    );
    const file = exported.body as Buffer;
    expect(file.subarray(0, 15).toString()).toBe("SQLite format 3");

    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/2"));
    const other = await holdInChildProcess(folder.databaseFile);
    try {
      expect(await other.count("applications")).toBe(2);
      const imported = await request(base)
        .post("/api/import")
        .set({ ...authed(), "Content-Type": "application/octet-stream" })
        .send(file);
      expect(imported.status).toBe(200);
      expect(imported.body).toEqual({ applications: 1 });
      expect(await other.count("applications")).toBe(1);
      expect(await other.count("postings")).toBe(1);
      const list = await request(base).get("/api/applications").set(authed());
      expect(list.body.applications).toHaveLength(1);
    } finally {
      await other.close();
    }
  });

  it("refuses a file a newer Shukatsu wrote, and a file that is not an export, leaving the data as it was", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    const newer = join(root, "newer.db");
    const future = withExtraSteps([{ name: "future", sql: "CREATE TABLE future (x INTEGER) STRICT" }]);
    openDatabase(newer, { now: () => NOW, migrations: future }).close();
    const tooNew = await request(base)
      .post("/api/import")
      .set({ ...authed(), "Content-Type": "application/octet-stream" })
      .send(readFileSync(newer));
    expect(tooNew.status).toBe(409);
    expect(tooNew.body.error.code).toBe("update_required");

    const empty = join(root, "empty.db");
    openDatabase(empty, { now: () => NOW, migrations: [] }).close();
    for (const body of [Buffer.from("not a database at all, just text"), readFileSync(empty)]) {
      const res = await request(base)
        .post("/api/import")
        .set({ ...authed(), "Content-Type": "application/octet-stream" })
        .send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("not_a_backup");
    }
    const list = await request(base).get("/api/applications").set(authed());
    expect(list.body.applications).toHaveLength(1);
    expect(readdirSync(folder.root).filter((name) => name.includes("import"))).toEqual([]);
  });

  it("refuses a SQLite file another program made at a schema version Shukatsu knows, and keeps serving", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    const foreign = new DatabaseSync(join(root, "other-app.db"));
    foreign.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); PRAGMA user_version = 3");
    foreign.close();
    const res = await request(base)
      .post("/api/import")
      .set({ ...authed(), "Content-Type": "application/octet-stream" })
      .send(readFileSync(join(root, "other-app.db")));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("not_a_backup");
    const list = await request(base).get("/api/applications").set(authed());
    expect(list.status).toBe(200);
    expect(list.body.applications).toHaveLength(1);
  });

  it("leaves no deleted row readable in the database or its WAL files while another process holds them", async () => {
    const marker = "ZEBRAQUARTZ private note";
    const marked = job("https://jobs.example/1");
    marked.job.postingText = `Frontend Engineer at Acme. ${marker}.`;
    await request(base).post("/api/tools/save_job").set(authed()).send(marked);
    const other = await holdInChildProcess(folder.databaseFile);
    try {
      expect(await other.count("postings")).toBe(1);
      expect(filesHolding(folder.root, marker)).toContain("shukatsu.db-wal");
      const res = await request(base)
        .post("/api/delete-everything")
        .set(authed())
        .send({ confirm: "delete everything" });
      expect(res.status).toBe(204);
      expect(filesHolding(folder.root, marker)).toEqual([]);
      expect(await other.count("postings")).toBe(0);
    } finally {
      await other.close();
    }
  });

  it("waits for another process's open read before emptying the WAL", async () => {
    const marker = "QUOKKAMARBLE private note";
    const marked = job("https://jobs.example/1");
    marked.job.postingText = `Frontend Engineer at Acme. ${marker}.`;
    await request(base).post("/api/tools/save_job").set(authed()).send(marked);
    const other = await holdInChildProcess(folder.databaseFile);
    try {
      await other.readFor(800);
      const started = Date.now();
      const res = await request(base)
        .post("/api/delete-everything")
        .set(authed())
        .send({ confirm: "delete everything" });
      expect(res.status).toBe(204);
      // The reader's snapshot holds the WAL, so the delete finished only once that read ended.
      expect(Date.now() - started).toBeGreaterThan(400);
      expect(filesHolding(folder.root, marker)).toEqual([]);
    } finally {
      await other.close();
    }
  });

  it("deletes everything while another process holds the file, and that process sees empty tables", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    writeFileSync(join(folder.cvs, "cv.pdf"), "pdf");
    const other = await holdInChildProcess(folder.databaseFile);
    try {
      expect(await other.count("applications")).toBe(1);
      const res = await request(base)
        .post("/api/delete-everything")
        .set(authed())
        .send({ confirm: "delete everything" });
      expect(res.status).toBe(204);
      for (const table of ["applications", "postings", "stage_events", "application_urls"])
        expect(await other.count(table), table).toBe(0);
      expect(readdirSync(folder.cvs)).toEqual([]);
    } finally {
      await other.close();
    }
  });
});

/** Starts a second server over the data folder at `root`, as `shukatsu open` would with SHUKATSU_HOME there. */
async function serverAt(dataRoot: string) {
  const data = openDataFolder(dataRoot);
  const dataDb = openDatabase(data.databaseFile, { now: () => NOW, migrations });
  const services = createServices({ db: dataDb, folder: data, fetch, openApp: async () => ({ error: never() }) });
  const web = await startWebServer({ services, key: KEY, staticDir: null, version: "0", showFolder: async () => true });
  return {
    data,
    db: dataDb,
    at: `http://127.0.0.1:${web.port}`,
    headers: { Authorization: bearer(), Origin: `http://127.0.0.1:${web.port}` },
    close: async () => {
      await web.close();
      dataDb.close();
    },
  };
}

describe("a data folder under a dot folder, as ~/.config/shukatsu", () => {
  it("exports a backup and previews a CV", async () => {
    const dot = await serverAt(join(root, ".config", "shukatsu"));
    try {
      dot.db.write((w) =>
        w.run(
          "INSERT INTO cv_variants (id, target_title, language, selection, profile_revision, file, status, created_at) VALUES (?, ?, 'en', '{}', 1, ?, 'draft', ?)",
          "cv_00000001",
          "Backend Engineer",
          "Mona_Ali.pdf",
          NOW,
        ),
      );
      writeFileSync(join(dot.data.cvs, "Mona_Ali.pdf"), "%PDF-1.4 a rendered CV");

      const exported = await request(dot.at).get("/api/export").set(dot.headers).buffer(true).parse(binaryBody);
      expect(exported.status).toBe(200);
      expect((exported.body as Buffer).subarray(0, 15).toString()).toBe("SQLite format 3");
      const pdf = await request(dot.at).get("/api/cvs/cv_00000001/pdf").set(dot.headers).buffer(true).parse(binaryBody);
      expect(pdf.status).toBe(200);
      expect(pdf.headers["content-type"]).toMatch(/application\/pdf/);
      expect((pdf.body as Buffer).toString()).toBe("%PDF-1.4 a rendered CV");
    } finally {
      await dot.close();
    }
  });
});

describe("a live file left broken", () => {
  const authed = () => ({ Authorization: bearer(), Origin: origin() });
  /** What a foreign file restored over the live one used to leave: another program's table at a known version. */
  function breakLiveFile(file: string) {
    const raw = new DatabaseSync(file);
    try {
      raw.exec("PRAGMA foreign_keys = OFF");
      const names = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
      for (const { name } of names) raw.exec(`DROP TABLE "${String(name)}"`);
      raw.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); PRAGMA user_version = 3");
    } finally {
      raw.close();
    }
  }

  it("still starts, says the file is damaged, and lets the user delete everything to start again", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    breakLiveFile(folder.databaseFile);
    const broken = await serverAt(folder.root);
    const second = await serverAt(folder.root);
    try {
      const list = await request(broken.at).get("/api/applications").set(broken.headers);
      expect(list.status).toBe(500);
      expect(list.body.error.code).toBe("data_damaged");
      expect((await request(second.at).get("/api/applications").set(second.headers)).status).toBe(500);
      const deleted = await request(broken.at)
        .post("/api/delete-everything")
        .set(broken.headers)
        .send({ confirm: "delete everything" });
      expect(deleted.status).toBe(204);
      const after = await request(broken.at).get("/api/applications").set(broken.headers);
      expect(after.status).toBe(200);
      expect(after.body.applications).toEqual([]);
      expect((await request(broken.at).get("/api/sites").set(broken.headers)).body.sites.length).toBeGreaterThan(0);
      // Servers that opened the file before it broke, or while it was broken, see the fresh database too.
      expect((await request(base).get("/api/applications").set(authed())).body.applications).toEqual([]);
      const fromSecond = await request(second.at).get("/api/applications").set(second.headers);
      expect(fromSecond.status).toBe(200);
      expect(fromSecond.body.applications).toEqual([]);
    } finally {
      await broken.close();
      await second.close();
    }
  });

  it("still starts and lets the user import an export again", async () => {
    await request(base).post("/api/tools/save_job").set(authed()).send(job("https://jobs.example/1"));
    const exported = await request(base).get("/api/export").set(authed()).buffer(true).parse(binaryBody);
    breakLiveFile(folder.databaseFile);
    const broken = await serverAt(folder.root);
    try {
      const imported = await request(broken.at)
        .post("/api/import")
        .set({ ...broken.headers, "Content-Type": "application/octet-stream" })
        .send(exported.body as Buffer);
      expect(imported.status).toBe(200);
      expect(imported.body).toEqual({ applications: 1 });
      const list = await request(broken.at).get("/api/applications").set(broken.headers);
      expect(list.body.applications).toHaveLength(1);
    } finally {
      await broken.close();
    }
  });
});
