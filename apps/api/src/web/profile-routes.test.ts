import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RuleChange, Rules, UtcDateTime } from "@shukatsu/shared/domain";
import { firstRulesChanges, sampleRules } from "@shukatsu/shared/testing/rules";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DataFolder, openDataFolder } from "@/lib/data-folder";
import { type Database, migrations, openDatabase } from "@/lib/db/database";
import { createServices } from "@/services";
import { startWebServer, type WebServer } from "@/web/server";

const NOW = "2026-12-20T10:00:00.000Z" as UtcDateTime;
const KEY = "k".repeat(43);
const fixture = (name: string) => readFileSync(new URL(`../../test/fixtures/cv/${name}.pdf`, import.meta.url));

let root: string;
let folder: DataFolder;
let db: Database;
let server: WebServer;
let base: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "shukatsu-routes-"));
  folder = openDataFolder(join(root, "data"));
  db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  const services = createServices({ db, folder, fetch: unused, openApp: unused });
  server = await startWebServer({
    services,
    key: KEY,
    staticDir: root,
    version: "0.0.0-test",
    showFolder: async () => true,
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterEach(async () => {
  await server.close();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const auth = { Authorization: `Bearer ${KEY}` };
const writeHeaders = () => ({ ...auth, Origin: base });

const upload = (bytes: Buffer, name = "Mona Ali CV.pdf", titles?: unknown) =>
  request(base)
    .post("/api/cv")
    .set({
      ...writeHeaders(),
      "Content-Type": "application/pdf",
      "X-File-Name": encodeURIComponent(name),
      ...(titles !== undefined && { "X-Job-Titles": encodeURIComponent(JSON.stringify(titles)) }),
    })
    .send(bytes);

/** The same CV with its own bytes, as a second file of the user's would be. */
const other = (mark: string) => Buffer.concat([fixture("one-column"), Buffer.from(`\n% ${mark}\n`)]);

const kept = async () => {
  const res = await tool("get_profile", { parts: ["resumeFiles"] });
  return (res.body.result.parts[0].resumeFiles as { originalName: string; titles: string[]; isDefault: boolean }[]).map(
    ({ originalName, titles, isDefault }) => ({ originalName, titles, isDefault }),
  );
};

const tool = (name: string, body: unknown) =>
  request(base)
    .post(`/api/tools/${name}`)
    .set(writeHeaders())
    .send(body as object);

describe("POST /api/cv", () => {
  it("reads an uploaded PDF into sections and keeps it as the default résumé file", async () => {
    const res = await upload(fixture("one-column"));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: "read", pages: 1, stored: { kind: "kept" } });
    expect(res.body.sections.map((s: { heading: string }) => s.heading)).toContain("experience");
    expect(res.body.stored.resumeFile).toMatchObject({ originalName: "Mona Ali CV.pdf", isDefault: true });
    expect(readdirSync(folder.resumes)).toHaveLength(1);
  });

  it("keeps a CV sent with its job titles beside the first one, which stays the default", async () => {
    await upload(fixture("one-column"), "Mona.pdf");
    const res = await upload(other("ai"), "Mona AI.pdf", ["AI Engineer", "مهندس بيانات"]);
    expect(res.status).toBe(200);
    expect(await kept()).toEqual([
      { originalName: "Mona.pdf", titles: [], isDefault: true },
      { originalName: "Mona AI.pdf", titles: ["AI Engineer", "مهندس بيانات"], isDefault: false },
    ]);
  });

  it("makes a CV sent with titles the default when there is none yet", async () => {
    await upload(fixture("one-column"), "Mona AI.pdf", ["AI"]);
    expect(await kept()).toEqual([{ originalName: "Mona AI.pdf", titles: ["AI"], isDefault: true }]);
  });

  it("keeps the default when its own file is sent again with titles", async () => {
    await upload(fixture("one-column"), "Mona.pdf");
    await upload(fixture("one-column"), "Mona.pdf", ["Frontend"]);
    expect(await kept()).toEqual([{ originalName: "Mona.pdf", titles: ["Frontend"], isDefault: true }]);
  });

  it.each([[[]], [[""]], ["AI"], [Array(31).fill("AI")]])(
    "answers 400 to the titles %j, and keeps nothing",
    async (titles) => {
      const res = await upload(fixture("one-column"), "Mona AI.pdf", titles);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("invalid_request");
      expect(readdirSync(folder.resumes)).toEqual([]);
    },
  );

  it("refuses bytes that are not a PDF before reading them, and keeps nothing", async () => {
    const res = await upload(Buffer.from("Mona Ali\nFrontend Engineer\n"), "cv.pdf");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("not_a_pdf");
    expect(readdirSync(folder.resumes)).toEqual([]);
  });

  it("refuses a scan with no text, and keeps nothing", async () => {
    const res = await upload(fixture("image-only"));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("no_text_in_pdf");
    expect(readdirSync(folder.resumes)).toEqual([]);
  });

  it("answers 413 to a body over 20 MB", async () => {
    const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(20 * 1024 * 1024 + 1)]);
    const res = await upload(big);
    expect(res.status).toBe(413);
    expect(readdirSync(folder.resumes)).toEqual([]);
  });

  it("answers 400 to an empty body", async () => {
    const res = await upload(Buffer.alloc(0));
    expect(res.status).toBe(400);
  });

  it("needs the key and the app's own Origin", async () => {
    const noKey = await request(base)
      .post("/api/cv")
      .set({ Origin: base, "Content-Type": "application/pdf" })
      .send(fixture("one-column"));
    expect(noKey.status).toBe(401);
    const foreign = await request(base)
      .post("/api/cv")
      .set({ ...auth, Origin: "http://evil.example", "Content-Type": "application/pdf" })
      .send(fixture("one-column"));
    expect(foreign.status).toBe(403);
  });
});

describe("GET /api/rules/history", () => {
  const rules: Rules = sampleRules({
    targets: {
      titles: [{ name: "Design Lead", wordings: [], searchAlone: true }],
      employmentTypes: ["full_time"],
      yearsAsk: { kind: "apply_anyway" },
      otherRoleAtCompany: "ask",
    },
    places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
  });
  const firstRules: RuleChange[] = firstRulesChanges(rules);

  it("is empty before any rules", async () => {
    const res = await request(base).get("/api/rules/history").set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ versions: [] });
  });

  it("lists every version newest first, with who changed it and what they said", async () => {
    await tool("save_rules", { base: { kind: "none" }, changes: firstRules, userSaid: "First rules" });
    await tool("save_rules", {
      base: { kind: "version", version: 1 },
      changes: [{ change: "avoid_add", list: "fields", text: "casino", note: "" }],
      userSaid: "Changed in the app",
    });
    const res = await request(base).get("/api/rules/history").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.versions.map((v: { version: number }) => v.version)).toEqual([2, 1]);
    expect(res.body.versions[0]).toMatchObject({
      source: "app",
      note: "Changed in the app",
      changeKind: "tightens",
      createdAt: NOW,
      rules: { avoid: { fields: [{ text: "casino" }] } },
    });
    expect(res.body.versions[1]).toMatchObject({ changeKind: "first" });
  });
});

describe("the answer bank routes", () => {
  const save = (question: string, text: string) =>
    tool("save_answer", { question, answer: { kind: "short_text", text }, onExisting: { kind: "fail" } });

  it("lists saved answers", async () => {
    await save("Why this company?", "The product");
    await save("How did you hear about us?", "LinkedIn");
    const res = await request(base).get("/api/answers").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.answers.map((a: { question: string }) => a.question).sort()).toEqual([
      "How did you hear about us?",
      "Why this company?",
    ]);
  });

  it("deletes one answer for good and leaves the rest", async () => {
    const kept = (await save("Why this company?", "The product")).body.result.answer;
    const gone = (await save("How did you hear about us?", "a-unique-referral-phrase")).body.result.answer;
    const res = await request(base).delete(`/api/answers/${gone.id}`).set(writeHeaders());
    expect(res.status).toBe(204);
    const list = await request(base).get("/api/answers").set(auth);
    expect(list.body.answers.map((a: { id: string }) => a.id)).toEqual([kept.id]);
    db.close();
    const file = readFileSync(folder.databaseFile);
    const wal = (() => {
      try {
        return readFileSync(`${folder.databaseFile}-wal`);
      } catch {
        return Buffer.alloc(0);
      }
    })();
    expect(Buffer.concat([file, wal]).includes("a-unique-referral-phrase")).toBe(false);
    db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  });

  it("answers 404 for an unknown id and 400 for a malformed one", async () => {
    expect((await request(base).delete("/api/answers/ans_missing0").set(writeHeaders())).status).toBe(404);
    expect((await request(base).delete("/api/answers/not-an-id").set(writeHeaders())).status).toBe(400);
  });
});
