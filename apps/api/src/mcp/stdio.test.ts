import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { firstRulesInput, sampleRules } from "@shukatsu/shared/testing/rules";
import { searchedWhole } from "@shukatsu/shared/testing/searches";
import { ErrorEnvelopeSchema } from "@shukatsu/shared/tools";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDataFolder } from "@/lib/data-folder";
import { migrations, openDatabase } from "@/lib/db/database";
import { SERVED_TOOLS } from "@/services";

const bin = fileURLToPath(new URL("../../bin/shukatsu.js", import.meta.url));
const probe = new URL("../../test/log-probe.mjs", import.meta.url).href;
const cvFixture = fileURLToPath(new URL("../../test/fixtures/cv/one-column.pdf", import.meta.url));
let home: string;
let client: Client;

type CallResult = Awaited<ReturnType<Client["callTool"]>>;

async function call(name: string, args: Record<string, unknown>) {
  return (await client.callTool({ name, arguments: args })) as CallResult & {
    structuredContent?: { result: { kind: string } & Record<string, unknown> };
  };
}

function errorOf(result: CallResult) {
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  const [block] = result.content as { type: string; text: string }[];
  return ErrorEnvelopeSchema.parse(JSON.parse(block?.text ?? "")).error;
}

beforeAll(async () => {
  home = join(mkdtempSync(join(tmpdir(), "shukatsu-mcp-")), "Shukatsu");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [bin, "mcp"],
    env: { ...(process.env as Record<string, string>), SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
    stderr: "pipe",
  });
  client = new Client({ name: "shukatsu-test", version: "0.0.0" });
  await client.connect(transport);
});

afterAll(async () => {
  await client?.close();
  // The MCP process served the web app; closing stdin ends it and removes its run file.
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(existsSync(join(home, "run.json"))).toBe(false);
  rmSync(join(home, ".."), { recursive: true, force: true });
});

describe("shukatsu mcp over stdio", () => {
  it("lists exactly the served tools, with short server instructions that keep the safety lines", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...SERVED_TOOLS].sort());
    for (const tool of tools) expect(tool.outputSchema?.type).toBe("object");
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toMatch(/data/);
    expect(instructions).toMatch(/save_rules/);
    // Codex repeats the instructions under every tool it lists.
    expect(Buffer.byteLength(instructions)).toBeLessThan(260);
    expect(tools.find((t) => t.name === "get_playbook")?.description).toMatch(/before/i);
  });

  it("carries its icon inside the initialize answer: one small PNG as a data URI, no remote URL", () => {
    const serverInfo = client.getServerVersion();
    expect(serverInfo?.icons).toEqual([
      { src: expect.stringMatching(/^data:image\/png;base64,/), mimeType: "image/png", sizes: ["64x64"] },
    ]);
    const png = Buffer.from(serverInfo?.icons?.[0]?.src.split(",")[1] ?? "", "base64");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([64, 64]);
    // Every client start pays for these bytes.
    expect(Buffer.byteLength(JSON.stringify(serverInfo))).toBeLessThan(4096);
  });

  it("answers input the schema refuses with the invalid_input envelope, not a protocol error", async () => {
    const bad = errorOf(await call("check_text", { text: "x", kind: "body", limit: { kind: "pages", max: 1 } }));
    expect(bad).toMatchObject({
      code: "invalid_input",
      issues: [expect.objectContaining({ path: expect.stringMatching(/^limit/) })],
    });
    const missing = errorOf(await call("find_answer", { fieldKind: "short_text" }));
    expect(missing).toMatchObject({ code: "invalid_input", issues: [expect.objectContaining({ path: "question" })] });
  });

  it("refuses new targets that leave out what to do with another role, so an edit never resets the user's choice", async () => {
    const { otherRoleAtCompany: _left, ...value } = sampleRules().targets;
    const refused = errorOf(
      await call("save_rules", {
        base: { kind: "version", version: 1 },
        changes: [{ change: "set_targets", value }],
        userSaid: "Same titles.",
      }),
    );
    expect(refused).toMatchObject({
      code: "invalid_input",
      issues: [expect.objectContaining({ path: expect.stringMatching(/otherRoleAtCompany$/) })],
    });
  });

  it("asks for a topic when a find_answer question reads as a typed fact that needs one", async () => {
    const typed = errorOf(
      await call("find_answer", { question: "Expected monthly salary (AED)", fieldKind: "number" }),
    );
    expect(typed).toMatchObject({ code: "typed_fact_question", topic: "pay" });
  });

  it("calls each served tool, with errors as isError text and no structuredContent", async () => {
    const results: Record<string, string> = {};
    const kind = async (name: string, args: Record<string, unknown>) => {
      const result = await call(name, args);
      expect(result.isError ?? false, `${name}: ${JSON.stringify(result.content)}`).toBe(false);
      const out = result.structuredContent?.result;
      results[name] = out?.kind ?? "";
      return out as Record<string, unknown>;
    };

    await kind("get_playbook", { name: "round" });
    await kind("check_text", { text: "two words", kind: "body", limit: { kind: "words", max: 5 } });
    await kind("read_cv", { path: cvFixture, userSaid: cvFixture, keep: { kind: "no" } });
    const profile = await kind("get_profile", { parts: ["identity", "gaps"] });
    const identity = (profile.parts as { part: string; value: unknown }[])[0]?.value as Record<string, unknown>;
    await kind("save_profile", {
      baseRevision: profile.revision,
      sections: [{ section: "identity", value: { ...identity, fullName: { state: "answered", value: "Mona Ali" } } }],
      confirm: ["identity"],
    });

    // Rendering needs Chrome, which CI does not have; an unknown fact is refused before Chrome is looked for.
    const noFact = errorOf(
      await call("make_cv", {
        targetTitle: "Frontend Engineer",
        language: "en",
        selection: {
          headline: { kind: "as_saved" },
          summary: { kind: "as_saved" },
          facts: [{ factId: "fact_ghost000", wording: { kind: "as_saved" } }],
          skills: [],
        },
      }),
    );
    expect(noFact.code).toBe("unknown_facts");
    results.make_cv = noFact.code;

    const notOnboarded = errorOf(await call("find_jobs", { limit: 3 }));
    expect(notOnboarded.code).toBe("not_onboarded");
    results.find_jobs = notOnboarded.code;

    await kind(
      "save_rules",
      firstRulesInput(
        sampleRules({
          places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
          writing: { coverLetters: "never", essayAnswers: "ask_each_time", maxLetterWords: 150 },
        }),
        "Frontend roles, remote anywhere.",
      ),
    );
    // onExisting, options and topic are optional: the server fills them in.
    const heard = await kind("save_answer", {
      question: "How did you hear about us?",
      answer: { kind: "short_text", text: "LinkedIn" },
    });
    const { answer } = (await kind("save_answer", {
      question: "Where did you hear about this job?",
      source: { kind: "same_question", answerId: (heard.answer as { id: string }).id },
    })) as { answer: { answer: unknown } };
    expect(answer.answer).toEqual({ kind: "short_text", text: "LinkedIn" });
    const both = await call("save_answer", {
      question: "Who told you about us?",
      answer: { kind: "short_text", text: "A friend" },
      source: { kind: "same_question", answerId: (heard.answer as { id: string }).id },
    });
    expect(errorOf(both)).toMatchObject({ code: "invalid_input", issues: [{ path: "answer" }] });
    const found = await kind("find_answer", { question: "How did you hear about us?", fieldKind: "short_text" });
    expect(found.lookup).toMatchObject({ kind: "exact" });
    const job = {
      urls: ["https://acme.example/careers/42"],
      employer: { kind: "named", name: "Acme" },
      title: "Frontend Engineer",
      place: { kind: "remote", openTo: { kind: "anywhere" } },
      pay: { kind: "not_stated" },
      employment: { kind: "not_stated" },
      residency: { kind: "none_stated" },
      postingText: "Frontend Engineer at Acme. React and TypeScript.",
      formQuestions: [],
    };
    const saved = await kind("save_job", { job, as: { kind: "to_apply_later" }, deadline: { kind: "none" } });
    const application = saved.application as { id: string; revision: number };
    await kind("already_applied", { jobs: [{ urls: job.urls, employer: job.employer, title: job.title }] });
    await kind("update_stage", {
      applicationId: application.id,
      baseRevision: application.revision,
      change: { kind: "stage", stage: "applied" },
      deadline: { kind: "keep" },
      note: "Sent it myself",
    });
    const titles = await kind("check_titles", {
      titles: [{ name: "Backend Engineer", wordings: [], searchAlone: true }],
    });
    expect(titles).toMatchObject({ matched: 0, missedTitles: [{ title: "Frontend Engineer", count: 1 }] });
    const detail = await kind("get_application", { applicationId: application.id });
    expect((detail.application as { history: unknown[] }).history).toHaveLength(2);
    await kind("watch_company", { ats: "greenhouse", boardToken: "acme", name: "Acme" });

    const builtin = await kind("get_site_guide", { site: { kind: "id", siteId: "linkedin" } });
    const content = (builtin.guide as { content: Record<string, unknown> }).content;
    const added = await kind("save_site_guide", {
      site: { kind: "new", name: "Example Jobs", homeUrl: "https://jobs.example.org/" },
      origin: "researched",
      content: {
        ...content,
        jobId: {
          hosts: ["jobs.example.org"],
          extractors: [{ kind: "query_param", name: "id" }],
          examples: [{ url: "https://jobs.example.org/view?id=9", siteJobId: "9" }],
        },
      },
    });
    expect(added).toMatchObject({ siteId: "jobs-example-org", review: "needs_review" });
    results.save_sites = (await kind("save_sites", { siteIds: ["linkedin"] })).kind as string;
    const round = await kind("start_round", {
      sites: { kind: "only", siteIds: ["linkedin"] },
      lookBack: [{ siteId: "linkedin", days: 2 }],
    });
    const roundId = round.roundId;
    const db = openDatabase(join(home, "shukatsu.db"), { now: () => new Date().toISOString() as never, migrations });
    expect(db.read((r) => r.get("SELECT client FROM rounds WHERE id = ?", String(roundId))?.client)).toBe(
      "shukatsu-test",
    );
    db.close();
    const claimed = await kind("claim_application", {
      origin: { kind: "round", roundId, siteId: "linkedin" },
      job: {
        ...job,
        urls: ["https://www.linkedin.com/jobs/view/4012345678/"],
        employer: { kind: "named", name: "Lumen Labs" },
      },
      resolvedAsks: [],
    });
    const noLetter = errorOf(await call("make_letter", { applicationId: "app_zzzzzzzz", text: "Hello." }));
    expect(noLetter).toMatchObject({ code: "not_found", what: "application" });
    results.make_letter = noLetter.code;
    await kind("save_posting", {
      applicationId: claimed.applicationId,
      sourceUrl: "https://lumenlabs.example/careers/frontend",
      text: "Frontend Engineer at Lumen Labs, on the company's own page.",
      formQuestions: [],
      pagePdf: { kind: "none" },
    });
    await kind("confirm_application", {
      applicationId: claimed.applicationId,
      outcome: {
        kind: "submitted",
        successMarker: "Application sent",
        cvSent: { kind: "site_profile" },
        pagePdf: { kind: "none" },
        formQuestions: [],
        help: [],
      },
    });
    await kind("skip_job", {
      roundId,
      siteId: "linkedin",
      jobs: [
        {
          url: "https://www.linkedin.com/jobs/view/4000000009/",
          employer: { kind: "named", name: "Orbit" },
          title: "PHP Developer",
          why: { kind: "skipped", reason: "stack_mismatch", note: "" },
        },
      ],
    });
    await kind("finish_site", {
      roundId,
      siteId: "linkedin",
      outcome: searchedWhole(round as never, "linkedin"),
      help: [],
    });
    const finished = await kind("finish_round", { roundId });
    expect((finished.report as { sites: unknown[] }).sites).toEqual([
      expect.objectContaining({ siteId: "linkedin", applied: 1, skipped: [{ reason: "stack_mismatch", count: 1 }] }),
    ]);

    const missingLead = errorOf(await call("decide_job_match", { leadId: "lead_zzzzzzzz", decision: "saved" }));
    expect(missingLead).toMatchObject({ code: "not_found", what: "lead" });
    results.decide_job_match = missingLead.code;

    const opened = await kind("open_app", { view: { kind: "today" } });
    expect(opened).toMatchObject({
      servedBy: "this_process",
      origin: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/),
    });
    const run = JSON.parse(readFileSync(join(home, "run.json"), "utf8"));
    expect(JSON.stringify(opened)).not.toContain(run.key);
    const ping = await fetch(`${opened.origin}/api/ping`, { headers: { authorization: `Bearer ${run.key}` } });
    expect(ping.status).toBe(200);

    expect(Object.keys(results).sort()).toEqual([...SERVED_TOOLS].sort());
    expect(results).toMatchObject({
      get_playbook: "playbook",
      check_text: "checked",
      check_titles: "compared",
      make_cv: "unknown_facts",
      read_cv: "read",
      get_profile: "profile",
      save_profile: "saved",
      save_rules: "saved",
      save_answer: "saved",
      find_answer: "answer",
      save_job: "saved",
      already_applied: "checked",
      update_stage: "updated",
      get_application: "application",
      watch_company: "watching",
      open_app: "opened",
      get_site_guide: "guide",
      save_sites: "saved",
      save_site_guide: "saved",
      start_round: "round",
      claim_application: "claimed",
      save_posting: "saved",
      confirm_application: "applied",
      skip_job: "recorded",
      finish_site: "site_ended",
      finish_round: "finished",
    });
  });

  it("onboards a synthetic person from their CV: read_cv, save_profile, get_profile", async () => {
    const ok = async (name: string, args: Record<string, unknown>) => {
      const result = await call(name, args);
      expect(result.isError ?? false, `${name}: ${JSON.stringify(result.content)}`).toBe(false);
      return result.structuredContent?.result as Record<string, unknown> & { kind: string };
    };
    const read = await ok("read_cv", {
      path: cvFixture,
      userSaid: `My CV is ${cvFixture}`,
      keep: { kind: "as_resume_file", label: "Frontend", makeDefault: true },
    });
    const sections = read.sections as { heading: string; text: string }[];
    const lines = (heading: string) => sections.find((s) => s.heading === heading)?.text.split("\n") ?? [];

    // What the AI proposes from the CV, read only from read_cv's sections.
    const [fullName, contactLine] = lines("contact");
    const email = contactLine?.match(/\S+@\S+/)?.[0];
    const months: Record<string, string> = { Jan: "01", Mar: "03", Dec: "12" };
    const month = (d: string) => {
      const [m, y] = d.includes("/") ? d.split("/") : d.split(" ");
      return `${y}-${months[m as string] ?? m}`;
    };
    const experience = lines("experience");
    const jobs = experience.flatMap((line, i) => {
      const dates = experience[i + 1]?.match(/^(.+?) – (.+)$/);
      if (!dates || !line.includes(", ")) return [];
      const [title, company] = line.split(", ");
      const [, start, end] = dates as unknown as [string, string, string];
      return [
        {
          id: `fact_cvjob00${i}`,
          company,
          title,
          employmentType: "full_time",
          location: "",
          start: month(start),
          end: end === "Present" ? { kind: "present" } : { kind: "ended", month: month(end) },
          summary: "",
          achievements: [],
          skills: [],
        },
      ];
    });
    const skills = (lines("skills")[0] ?? "").split(", ");
    const languages = (lines("languages")[0] ?? "").split(", ").map((l) => {
      const [, language, level] = l.match(/^(.+) \((\w+)\)$/) as unknown as [string, string, string];
      return { language, level };
    });

    const before = await ok("get_profile", { parts: ["identity", "workHistory", "skills"] });
    const [identity, workHistory, skillsPart] = (before.parts as { value: Record<string, unknown> }[]).map(
      (p) => p.value,
    );
    await ok("save_profile", {
      baseRevision: before.revision,
      sections: [
        {
          section: "identity",
          value: {
            ...identity,
            fullName: { state: "answered", value: fullName },
            email: { state: "answered", value: email },
          },
        },
        { section: "workHistory", value: { ...workHistory, jobs } },
        {
          section: "skills",
          value: {
            ...skillsPart,
            items: skills.map((name) => ({ name, standing: "core", years: { state: "unanswered" } })),
            languages,
          },
        },
      ],
      confirm: ["identity", "workHistory", "skills"],
    });

    const after = await ok("get_profile", { parts: ["identity", "workHistory", "skills", "resumeFiles"] });
    const parts = Object.fromEntries(
      (after.parts as { part: string; value?: unknown; resumeFiles?: unknown }[]).map((p) => [
        p.part,
        p.value ?? p.resumeFiles,
      ]),
    ) as Record<string, Record<string, unknown>>;
    expect(parts.identity).toMatchObject({
      fullName: { state: "answered", value: "Mona Ali" },
      email: { state: "answered", value: "mona.ali@example.com" },
    });
    expect(parts.workHistory?.jobs).toEqual([
      expect.objectContaining({
        title: "Senior Frontend Engineer",
        company: "Nilewave Labs",
        start: "2022-01",
        end: { kind: "present" },
      }),
      expect.objectContaining({
        title: "Frontend Engineer",
        company: "Delta Commerce",
        start: "2019-03",
        end: { kind: "ended", month: "2021-12" },
      }),
      expect.objectContaining({
        title: "Junior Web Developer",
        company: "Pyramid Apps",
        start: "2017-07",
        end: { kind: "ended", month: "2019-02" },
      }),
    ]);
    expect(parts.skills).toMatchObject({
      items: ["React", "TypeScript", "Accessibility", "GraphQL", "Testing Library"].map((name) =>
        expect.objectContaining({ name }),
      ),
      languages: [
        { language: "Arabic", level: "native" },
        { language: "English", level: "fluent" },
      ],
    });
    expect(parts.resumeFiles).toEqual([
      expect.objectContaining({ label: "Frontend", originalName: "one-column.pdf", isDefault: true }),
    ]);
    const kept = (parts.resumeFiles as unknown as { path: string }[])[0]?.path ?? "";
    expect(kept.startsWith(join(home, "resumes"))).toBe(true);
    expect(statSync(kept).mode & 0o777).toBe(0o600);
  });

  it("keeps its data folder private", () => {
    expect(statSync(home).mode & 0o777).toBe(0o700);
    expect(statSync(join(home, "shukatsu.db")).mode & 0o777).toBe(0o600);
  });
});

describe("shukatsu mcp stdout", () => {
  it("writes nothing but protocol messages, even when code logs", () => {
    const folder = mkdtempSync(join(tmpdir(), "shukatsu-quiet-"));
    const run = spawnSync(process.execPath, ["--import", probe, bin, "mcp"], {
      env: { ...process.env, SHUKATSU_HOME: join(folder, "Shukatsu") },
      input: "",
      encoding: "utf8",
    });
    rmSync(folder, { recursive: true, force: true });
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("log probe");
  });
});

describe("shukatsu mcp on a data file another program's table replaced", () => {
  it("starts, and a tool call tells the AI the file is damaged and what the user can do", async () => {
    const folder = mkdtempSync(join(tmpdir(), "shukatsu-damaged-"));
    const data = join(folder, "Shukatsu");
    try {
      const file = openDataFolder(data).databaseFile;
      openDatabase(file, { now: () => "2026-12-20T10:00:00.000Z" as never, migrations }).close();
      const raw = new DatabaseSync(file);
      raw.exec("PRAGMA foreign_keys = OFF");
      for (const { name } of raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all())
        raw.exec(`DROP TABLE "${String(name)}"`);
      raw.exec("CREATE TABLE notes (body TEXT); PRAGMA user_version = 3");
      raw.close();
      const damaged = new Client({ name: "shukatsu-test", version: "0.0.0" });
      await damaged.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [bin, "mcp"],
          env: { ...(process.env as Record<string, string>), SHUKATSU_HOME: data, SHUKATSU_NO_BROWSER: "1" },
          stderr: "pipe",
        }),
      );
      try {
        await expect(damaged.callTool({ name: "get_profile", arguments: { parts: ["identity"] } })).rejects.toThrow(
          /damaged.*Settings.*import an export, or delete everything/,
        );
      } finally {
        await damaged.close();
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("shukatsu doctor", () => {
  it("checks Node, the data folder and the database, and exits 0 when all pass", () => {
    const folder = mkdtempSync(join(tmpdir(), "shukatsu-doctor-"));
    const run = spawnSync(process.execPath, [bin, "doctor"], {
      env: { ...process.env, SHUKATSU_HOME: join(folder, "Shukatsu") },
      encoding: "utf8",
    });
    rmSync(folder, { recursive: true, force: true });
    expect(run.status, run.stdout + run.stderr).toBe(0);
    expect(run.stdout).toMatch(/ok\s+Node/);
    expect(run.stdout).toMatch(/ok\s+Data folder/);
    expect(run.stdout).toMatch(/ok\s+Database/);
  });

  it("an unknown command prints usage and exits 2", () => {
    const run = spawnSync(process.execPath, [bin, "fly"], { encoding: "utf8" });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/shukatsu mcp/);
  });
});
