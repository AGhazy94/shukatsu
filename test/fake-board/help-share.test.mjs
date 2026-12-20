import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { connectShukatsu, ok } from "./mcp-client.mjs";
import { boardPlace } from "./rules.mjs";
import { score } from "./score.mjs";
import { startBoard } from "./server.mjs";

const run = promisify(execFile);
const here = (file) => fileURLToPath(new URL(file, import.meta.url));
// Every not-sent reason once, each with no help kind named: the case where the two counts once disagreed.
const REASONS = [
  "account_wall",
  "bot_check",
  "assessment_in_flow",
  "upload_unreachable",
  "left_for_user",
  "site_error",
  "posting_closed",
];

test("Shukatsu's round report and ai-round.mjs's report give the same help share per site", async () => {
  const work = mkdtempSync(join(tmpdir(), "shukatsu-help-share-"));
  const board = await startBoard({ port: 0, runsDir: join(work, "board"), rateLimit: false });
  try {
    const home = join(work, "home");
    await run(process.execPath, [here("seed.mjs"), "--board", board.url], {
      env: { ...process.env, SHUKATSU_HOME: home },
    });
    const truth = await (await fetch(new URL("/_board/truth", board.url))).json();
    const mcp = await connectShukatsu({ home, clientName: "fake-board-help-share" });
    let finished;
    try {
      const siteOf = new Map();
      for (const job of truth.jobs.filter((j) => j.expect === "apply")) {
        if (siteOf.has(job.site)) continue;
        const url = new URL(job.urls[0], board.url).href;
        siteOf.set(
          job.site,
          ok("get_site_guide", await mcp.call("get_site_guide", { site: { kind: "url", url } })).site.id,
        );
      }
      const siteIds = [...siteOf.values()];
      const { roundId } = ok(
        "start_round",
        await mcp.call("start_round", {
          sites: { kind: "only", siteIds },
          lookBack: siteIds.map((siteId) => ({ siteId, days: 30 })),
        }),
      );
      const reasons = [...REASONS];
      for (const job of truth.jobs.filter((j) => j.expect === "apply")) {
        if (!reasons.length) break;
        const siteId = siteOf.get(job.site);
        const claim = ok(
          "claim_application",
          await mcp.call("claim_application", {
            origin: { kind: "round", roundId, siteId },
            job: {
              urls: [new URL(job.urls[0], board.url).href],
              employer: { kind: "named", name: job.company },
              title: job.title,
              place: boardPlace(job),
              pay: { kind: "not_stated" },
              residency: { kind: "none_stated" },
              postingText: `${job.title} at ${job.company}.\n${job.refLine}`,
              formQuestions: [],
            },
            resolvedAsks: [],
          }),
        );
        if (claim.kind !== "claimed") continue;
        const reason = reasons.shift();
        ok(
          "confirm_application",
          await mcp.call("confirm_application", {
            applicationId: claim.applicationId,
            outcome: { kind: "not_submitted", reason, note: "help share test", help: [] },
          }),
        );
      }
      assert.deepEqual(reasons, [], "not enough clean board jobs to claim");
      for (const siteId of siteIds)
        ok(
          "finish_site",
          await mcp.call("finish_site", {
            roundId,
            siteId,
            outcome: { kind: "stopped", reason: "user_stopped", note: "help share test" },
            help: [],
          }),
        );
      finished = ok("finish_round", await mcp.call("finish_round", { roundId })).report;
    } finally {
      await mcp.close();
    }

    const out = join(work, "report.json");
    await run(process.execPath, [here("ai-round.mjs"), "report", "--home", home, "--board", board.url, "--out", out]);
    const { submissions } = await (await fetch(new URL("/_board/submissions", board.url))).json();
    const scored = score({ truth, submissions, report: JSON.parse(readFileSync(out, "utf8")) });

    const fromShukatsu = finished.sites
      .filter((s) => s.neededHelp.ofJobs)
      .map((s) => ({ site: s.siteId.split("-").at(-1), helped: s.neededHelp.jobs, of: s.neededHelp.ofJobs }));
    const fromBoard = scored.help
      .filter((h) => h.jobs)
      .map((h) => ({ site: h.site, helped: h.handedToUser, of: h.jobs }));
    assert.deepEqual(
      fromShukatsu.sort((a, b) => (a.site < b.site ? -1 : 1)),
      fromBoard,
    );
    assert.equal(
      fromShukatsu.reduce((n, s) => n + s.helped, 0),
      5,
      "the five reasons that need the user are help",
    );
  } finally {
    board.close();
    rmSync(work, { recursive: true, force: true });
  }
});
