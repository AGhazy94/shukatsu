// One user's whole use of Shukatsu on one data folder, through both doors, with every step read back from the other door.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { firstRulesInput, sampleRules } from "../../packages/shared/src/testing/rules.ts";
import { searchedWhole } from "../../packages/shared/src/testing/searches.ts";
import { connectShukatsu, ok } from "../fake-board/mcp-client.mjs";

const CV = fileURLToPath(new URL("../fake-board/layla-example-cv.pdf", import.meta.url));
// A synthetic person, saved from SYNTHETIC_PROFILES[0] in packages/shared/src/testing/profiles.ts.
const MONA = JSON.parse(readFileSync(fileURLToPath(new URL("mona.json", import.meta.url)), "utf8"));
const MARKER = "LIFECYCLE-MARKER-7f3a91c2";
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const checkoutLaunch = {
  mcp: {
    command: process.execPath,
    args: [fileURLToPath(new URL("../../apps/api/bin/shukatsu.js", import.meta.url)), "mcp"],
    env: {},
  },
  open: {
    command: process.execPath,
    args: [fileURLToPath(new URL("../../apps/api/bin/shukatsu.js", import.meta.url)), "open"],
    env: {},
  },
};

export const rules = sampleRules({
  targets: {
    titles: [{ name: "Frontend Engineer", wordings: ["Frontend Developer"], searchAlone: true }],
    employmentTypes: ["full_time", "contract"],
    yearsAsk: { kind: "apply_anyway" },
    otherRoleAtCompany: "ask",
  },
  places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask" },
  applyMode: "submit_when_rules_match",
});

export const job = (url, employer, title = "Frontend Engineer") => ({
  urls: [url],
  employer: { kind: "named", name: employer },
  title,
  place: { kind: "remote", openTo: { kind: "anywhere" } },
  pay: { kind: "not_stated" },
  residency: { kind: "none_stated" },
  postingText: `${title} at ${employer}. Build the web app in React and TypeScript. ${MARKER}`,
  formQuestions: [],
});

export const submitted = (applicationId, extra = {}) => ({
  applicationId,
  outcome: {
    kind: "submitted",
    successMarker: "Thanks for applying",
    cvSent: { kind: "site_profile" },
    pagePdf: { kind: "none" },
    formQuestions: [],
    help: [],
    textsSent: [],
    ...extra,
  },
});

/** Every table's row count, plus integrity and foreign key checks, read through a second connection. */
export function tables(home) {
  const db = new DatabaseSync(join(home, "shukatsu.db"), { readOnly: true });
  try {
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => r.name);
    return {
      counts: Object.fromEntries(names.map((n) => [n, Number(db.prepare(`SELECT count(*) AS n FROM "${n}"`).get().n)])),
      integrity: db.prepare("PRAGMA integrity_check").get().integrity_check,
      foreignKeys: db.prepare("PRAGMA foreign_key_check").all().length,
    };
  } finally {
    db.close();
  }
}

/** Every file under the data folder with size, hash and mode, minus the database and what only a live server holds. */
export function files(home) {
  const out = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const rel = relative(home, path);
      const mode = (statSync(path).mode & 0o777).toString(8);
      if (entry.isDirectory()) {
        out[`${rel}/`] = { mode };
        walk(path);
      } else if (!/^(shukatsu\.db(-wal|-shm)?|run\.json|launch-.*\.html)$/.test(rel)) {
        out[rel] = {
          mode,
          size: statSync(path).size,
          sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
        };
      }
    }
  };
  walk(home);
  return out;
}

/** Ends a child process and waits for it, so nothing is still writing when the folder is removed. */
export const stop = (child) =>
  new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode) return resolve();
    child.once("exit", resolve);
    child.kill("SIGTERM");
  });

export async function startWeb(home, launch) {
  const child = spawn(launch.command, launch.args, {
    env: { ...process.env, ...launch.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
    stdio: "ignore",
  });
  const runFile = join(home, "run.json");
  for (let i = 0; i < 200 && !existsSync(runFile); i++) await sleep(50);
  assert.ok(existsSync(runFile), "shukatsu open wrote run.json");
  return { child, ...webDoor(home) };
}

/** The web door as the page uses it: the launch key from run.json as a bearer token, and the app's own Origin on writes. */
export function webDoor(home) {
  const run = JSON.parse(readFileSync(join(home, "run.json"), "utf8"));
  const base = `http://127.0.0.1:${run.port}`;
  return {
    base,
    async api(method, path, body, headers = {}) {
      const response = await fetch(`${base}/api${path}`, {
        method,
        headers: {
          authorization: `Bearer ${run.key}`,
          origin: base,
          ...(body === undefined || Buffer.isBuffer(body) ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
      });
      const bytes = Buffer.from(await response.arrayBuffer());
      const text = bytes.toString("utf8");
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      return { status: response.status, json, bytes };
    },
  };
}

// `webVia: "open_app"` has the MCP process serve the app, as the desktop extension does; the default starts `open`.
export async function runLifecycle({ home, launch = checkoutLaunch, webVia = "process" }) {
  const steps = [];
  const step = (name) => steps.push(name);
  const mcp = await connectShukatsu({ home, clientName: "lifecycle-test", launch: launch.mcp });
  let web;
  try {
    const tools = await mcp.tools();
    assert.ok(tools.length >= 27, `${tools.length} tools listed`);
    step(`${tools.length} tools listed`);

    // 1. Onboarding through the AI door: read_cv, save_profile, save_rules.
    const read = ok(
      "read_cv",
      await mcp.call("read_cv", {
        path: CV,
        userSaid: CV,
        keep: { kind: "as_resume_file", label: "Layla CV", makeDefault: true },
      }),
    );
    assert.ok(read.stored.resumeFile.path);
    const before = ok("get_profile", await mcp.call("get_profile", { parts: ["identity"] }));
    const f = MONA.facts;
    ok(
      "save_profile",
      await mcp.call("save_profile", {
        baseRevision: before.revision,
        sections: ["identity", "workHistory", "skills", "workRights", "availability", "formHabits"].map((section) => ({
          section,
          value: f[section],
        })),
        confirm: ["identity", "workHistory", "skills", "workRights", "availability", "formHabits"],
      }),
    );
    const saved = ok(
      "save_rules",
      await mcp.call("save_rules", firstRulesInput(rules, "Frontend roles, remote anywhere.")),
    );
    assert.equal(saved.version, 1);
    step("onboarded through MCP: résumé kept, profile and rules version 1 saved");

    // 2. The web door starts and sees what the AI saved.
    if (webVia === "open_app") {
      ok("open_app", await mcp.call("open_app", { view: { kind: "today" } }));
      await sleep(200);
      web = webDoor(home);
    } else web = await startWeb(home, launch.open);
    const status = await web.api("GET", "/status");
    assert.equal(status.status, 200, JSON.stringify(status.json));
    const history = await web.api("GET", "/rules/history");
    assert.deepEqual(
      history.json.versions.map((v) => v.version),
      [1],
    );
    step("web door reads rules version 1");

    // 3. The user edits a rule in the app; the AI door sees version 2 made by the user.
    const edit = await web.api("POST", "/tools/save_rules", {
      base: { kind: "version", version: 1 },
      changes: [{ change: "set_writing", value: { ...rules.writing, maxLetterWords: 120 } }],
      userSaid: "Letters of 120 words at most.",
    });
    assert.equal(edit.status, 200, JSON.stringify(edit.json));
    const seen = ok("get_profile", await mcp.call("get_profile", { parts: ["rules"] })).parts[0].rules;
    assert.equal(seen.version, 2);
    assert.equal(seen.rules.writing.maxLetterWords, 120);
    step("user edited a rule in the app; MCP reads version 2");

    // 4. A round through the AI door: one sent, one duplicate stopped, one passed over, one left unconfirmed.
    ok("save_sites", await mcp.call("save_sites", { siteIds: ["linkedin"] }));
    const round = ok(
      "start_round",
      await mcp.call("start_round", {
        sites: { kind: "only", siteIds: ["linkedin"] },
        lookBack: [{ siteId: "linkedin", days: 7 }],
      }),
    );
    const origin = { kind: "round", roundId: round.roundId, siteId: "linkedin" };
    const claim = async (j, from = origin) =>
      ok("claim_application", await mcp.call("claim_application", { origin: from, job: j, resolvedAsks: [] }));
    const first = await claim(job("https://www.linkedin.com/jobs/view/4012345678/", "Lumen Labs"));
    assert.equal(first.kind, "claimed");
    assert.equal(first.rulesVersion, 2);
    ok("confirm_application", await mcp.call("confirm_application", submitted(first.applicationId)));
    const again = await claim(job("https://lumenlabs.example/careers/frontend-engineer", "Lumen Labs"));
    assert.ok(
      ["ask", "blocked"].includes(again.kind),
      `a second claim on the same company and title was ${again.kind}`,
    );
    const pending = await claim(job("https://www.linkedin.com/jobs/view/4099999999/", "Nile Cloud"));
    assert.equal(pending.kind, "claimed");
    ok(
      "skip_job",
      await mcp.call("skip_job", {
        roundId: round.roundId,
        siteId: "linkedin",
        jobs: [
          {
            url: "https://www.linkedin.com/jobs/view/4000000001/",
            employer: { kind: "named", name: "Elsewhere Inc" },
            title: "Java Engineer",
            why: { kind: "skipped", reason: "stack_mismatch", note: "Java only." },
          },
        ],
      }),
    );
    ok(
      "finish_site",
      await mcp.call("finish_site", {
        roundId: round.roundId,
        siteId: "linkedin",
        outcome: searchedWhole(round, "linkedin"),
        help: [],
      }),
    );
    const finished = ok("finish_round", await mcp.call("finish_round", { roundId: round.roundId }));
    assert.ok(finished.report);
    step("round: one sent, a repeat stopped by the gate, one skipped, one left unconfirmed");

    // 5. The app lists them; the user settles the unconfirmed claim; MCP reads it as applied by the user.
    const list = await web.api("GET", "/applications");
    assert.equal(list.json.applications.length, 2);
    const settle = await web.api("POST", `/applications/${pending.applicationId}/settle`, {
      outcome: { kind: "sent" },
    });
    assert.equal(settle.status, 200, JSON.stringify(settle.json));
    const read2 = ok("get_application", await mcp.call("get_application", { applicationId: pending.applicationId }));
    assert.equal(read2.application.state.stage, "applied");
    const twice = await web.api("POST", `/applications/${pending.applicationId}/settle`, { outcome: { kind: "sent" } });
    assert.equal(twice.status, 409);
    step("the user settled the unconfirmed claim in the app; a second settle answered 409");

    // 6. A CV draft the AI makes and only the app approves, then sent on a claim made outside a round (needs Chrome).
    const drafted = process.env.LIFECYCLE_NO_CV
      ? { error: { code: "chrome_not_found" } }
      : await mcp.call("make_cv", {
          targetTitle: MONA.targetTitle,
          language: MONA.language,
          selection: MONA.selection,
        });
    if ("error" in drafted && drafted.error.code === "chrome_not_found")
      step("make_cv skipped: no Chrome on this machine");
    else {
      const cv = ok("make_cv", drafted).cv;
      assert.equal(cv.review.state, "draft");
      const third = ok(
        "claim_application",
        await mcp.call("claim_application", {
          origin: { kind: "elsewhere" },
          job: job("https://cedar.example/jobs/frontend", "Cedar Systems"),
          resolvedAsks: [],
        }),
      );
      assert.equal(third.kind, "claimed");
      const sendCv = submitted(third.applicationId, { cvSent: { kind: "cv_variant", id: cv.id } });
      const refused = await mcp.call("confirm_application", sendCv);
      assert.equal(refused.error?.code, "cv_not_usable", JSON.stringify(refused));
      assert.equal((await web.api("POST", `/cvs/${cv.id}/approve`)).status, 204);
      const sent = ok("confirm_application", await mcp.call("confirm_application", sendCv));
      assert.equal(sent.kind, "applied");
      const pdf = await web.api("GET", `/cvs/${cv.id}/pdf`);
      assert.equal(pdf.status, 200);
      assert.equal(pdf.bytes.subarray(0, 5).toString("latin1"), "%PDF-");
      step(
        "make_cv drafted; confirm refused the draft; the app approved it; confirm then sent it and the app served its PDF",
      );
    }

    // 7. Everything on disk now, then export, delete everything, import.
    const tablesBefore = tables(home);
    const filesBefore = files(home);
    assert.equal(tablesBefore.integrity, "ok");
    assert.equal(tablesBefore.foreignKeys, 0);
    assert.ok(tablesBefore.counts.applications >= 2 && tablesBefore.counts.postings >= 2);
    const exported = await web.api("GET", "/export");
    assert.equal(exported.status, 200);
    assert.equal(exported.bytes.subarray(0, 15).toString("latin1"), "SQLite format 3");
    step("exported");

    const wiped = await web.api("POST", "/delete-everything", { confirm: "delete everything" });
    assert.equal(wiped.status, 204, JSON.stringify(wiped.json));
    const empty = tables(home);
    for (const [name, n] of Object.entries(empty.counts))
      if (!["sites", "site_guides"].includes(name))
        assert.equal(n, 0, `${name} still holds ${n} rows after delete everything`);
    assert.equal(empty.integrity, "ok");
    assert.equal(empty.foreignKeys, 0);
    const left = Object.entries(files(home)).filter(([name]) => !name.endsWith("/"));
    assert.deepEqual(left, [], "files left after delete everything");
    const wal = join(home, "shukatsu.db-wal");
    for (const file of [join(home, "shukatsu.db"), wal])
      if (existsSync(file)) assert.ok(!readFileSync(file).includes(MARKER), `${file} still holds a deleted posting`);
    const notOnboarded = ok("get_profile", await mcp.call("get_profile", { parts: ["rules"] })).parts[0].rules;
    assert.notEqual(notOnboarded.state, "set", "MCP still sees rules after delete everything");
    step(
      "deleted everything while the MCP process held the file: tables empty, files gone, nothing left in the WAL, MCP sees no rules",
    );

    const restored = await web.api("POST", "/import", exported.bytes, { "content-type": "application/octet-stream" });
    assert.equal(restored.status, 200, JSON.stringify(restored.json));
    const tablesAfter = tables(home);
    assert.deepEqual(tablesAfter, tablesBefore, "every table's row count comes back");
    const filesAfter = files(home);
    assert.deepEqual(filesAfter, filesBefore, "every file comes back with the same hash and mode");
    const back = ok("get_application", await mcp.call("get_application", { applicationId: first.applicationId }));
    assert.equal(back.application.state.stage, "applied");
    const rulesBack = ok("get_profile", await mcp.call("get_profile", { parts: ["rules"] })).parts[0].rules;
    assert.equal(rulesBack.version, 2);
    const repeat = await claim(job("https://www.linkedin.com/jobs/view/4012345678/", "Lumen Labs"), {
      kind: "elsewhere",
    });
    assert.notEqual(repeat.kind, "claimed", "after import the same job is still not claimable");
    step(
      "imported: every table count and file hash equals the export's, MCP reads the application and rules, a repeat claim is still stopped",
    );

    assert.deepEqual(
      readdirSync(home).filter((n) => /^(export|import)-.*\.db$/.test(n)),
      [],
      "no export or import copy left behind",
    );
    for (const [name, info] of Object.entries(files(home)))
      assert.equal(info.mode, name.endsWith("/") ? "700" : "600", name);
    step("no stray copies; folders 700 and files 600");
  } finally {
    await mcp.close();
    if (web?.child) await stop(web.child);
  }
  return steps;
}
