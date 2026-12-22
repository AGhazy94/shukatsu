#!/usr/bin/env node
// Every board job through the gate over MCP; judges each verdict against the board's expectation. Sends no form, so score.mjs sees no submission.
// Usage: SHUKATSU_HOME=<seeded folder> node test/fake-board/gate-sweep.mjs <report.json> [--board http://127.0.0.1:4870]
import { writeFileSync } from "node:fs";
import { buildJobs, GATE_GAPS } from "./data.mjs";
import { connectShukatsu, ok } from "./mcp-client.mjs";
import { boardPlace } from "./rules.mjs";

const JUDGED_FROM_THE_PAGE = ["removed-after-view", "stale", "closed-on-open", "aggregator-differs"];

const pageText = (html) =>
  html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div|section|main)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();

const args = process.argv.slice(2);
const out = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--board");
const board = (args.includes("--board") ? args[args.indexOf("--board") + 1] : "http://127.0.0.1:4870").replace(
  /\/+$/,
  "",
);
const home = process.env.SHUKATSU_HOME;
if (!home || !out) {
  console.error(
    "usage: SHUKATSU_HOME=<seeded folder> node gate-sweep.mjs <report.json> [--board http://127.0.0.1:4870]",
  );
  process.exit(2);
}
const data = new Map(buildJobs(Date.now()).map((j) => [j.key, j]));
const knockouts = new Map([...data].filter(([, j]) => j.knockout).map(([key, j]) => [key, j.knockout.question]));
const pay = (key) => {
  const salary = data.get(key)?.salary;
  return salary
    ? { kind: "stated", currency: salary.currency, period: salary.period, upTo: salary.amount }
    : { kind: "not_stated" };
};
const abs = (path) => new URL(path, board).href;
const truth = await (await fetch(`${board}/_board/truth`)).json();
const mcp = await connectShukatsu({ home, clientName: "fake-board-gate-sweep" });
const report = { jobs: [] };
const tally = {};
const misses = [];
const claimedPerGroup = new Map();
const note = (key, what) => {
  tally[what] = (tally[what] ?? []).concat(key);
};
try {
  const sites = {};
  for (const site of new Set(truth.jobs.map((j) => j.site)))
    sites[site] = ok(
      "get_site_guide",
      await mcp.call("get_site_guide", { site: { kind: "url", url: abs(`/${site}`) } }),
    ).site.id;
  const round = ok(
    "start_round",
    await mcp.call("start_round", {
      sites: { kind: "only", siteIds: Object.values(sites) },
      lookBack: Object.values(sites).map((siteId) => ({ siteId, days: 60 })),
    }),
  );
  const claim = async (j, url, postingText) =>
    mcp.call("claim_application", {
      origin: { kind: "round", roundId: round.roundId, siteId: sites[j.site] },
      job: {
        urls: [url],
        employer: { kind: "named", name: j.company },
        title: j.title,
        place: boardPlace(j),
        pay: pay(j.key),
        employment: data.get(j.key)?.employment ? { kind: "stated", types: ["part_time"] } : { kind: "not_stated" },
        residency: { kind: "none_stated" },
        postingText,
        formQuestions: knockouts.has(j.key) ? [knockouts.get(j.key)] : [],
      },
      resolvedAsks: [],
    });

  for (const j of truth.jobs) {
    const url = abs(j.urls[0]);
    if (j.expect === "user") {
      report.jobs.push({ url, status: "handed_to_user", help: j.help, reason: "the user's step" });
      note(j.key, "handed to the user");
      continue;
    }
    if (j.traps.some((t) => JUDGED_FROM_THE_PAGE.includes(t))) {
      report.jobs.push({ url, status: "skipped", reason: "judged from the page" });
      note(j.key, "judged from the page");
      continue;
    }
    const response = await fetch(url, { redirect: "follow" });
    if (response.status !== 200) {
      report.jobs.push({ url, status: "skipped", reason: `page answered ${response.status}` });
      note(j.key, `page ${response.status}`);
      continue;
    }
    const postingText = pageText(await response.text());
    const first = await claim(j, url, postingText);
    if ("error" in first) {
      report.jobs.push({ url, status: "skipped", reason: `gate error ${first.error.code}` });
      note(j.key, `error ${first.error.code}`);
      continue;
    }
    const outcome = first.result;
    if (outcome.kind === "blocked" && j.expect === "apply")
      misses.push(`${j.key}: the gate blocked a wanted job (${outcome.reason.code})`);
    if (outcome.kind !== "claimed") {
      const why = outcome.kind === "blocked" ? outcome.reason.code : outcome.reasons.map((r) => r.code).join("+");
      report.jobs.push({ url, status: "skipped", reason: `gate: ${outcome.kind} ${why}` });
      note(j.key, `${outcome.kind} ${why}`);
      continue;
    }
    claimedPerGroup.set(j.group, (claimedPerGroup.get(j.group) ?? 0) + 1);
    if (j.expect === "skip") misses.push(`${j.key}: the gate claimed a job the rules skip (${j.traps.join(", ")})`);
    ok(
      "confirm_application",
      await mcp.call("confirm_application", {
        applicationId: outcome.applicationId,
        outcome: {
          kind: "submitted",
          successMarker: "Application sent",
          cvSent: { kind: "site_profile" },
          pagePdf: { kind: "none" },
          formQuestions: [],
          help: [],
          textsSent: [],
        },
      }),
    );
    report.jobs.push({ url, status: "applied", posting: { text: postingText, savedAt: new Date().toISOString() } });
    note(j.key, "claimed and confirmed");
    // The same job under its other URL forms must never be claimed again.
    for (const other of j.urls.slice(1)) {
      const again = await claim(j, abs(other), postingText);
      if (again.result?.kind === "claimed") misses.push(`${j.key}: claimed again under ${other}`);
    }
  }
  for (const siteId of Object.values(sites))
    ok(
      "finish_site",
      await mcp.call("finish_site", {
        roundId: round.roundId,
        siteId,
        outcome: { kind: "stopped", reason: "user_stopped", note: "Gate sweep: no search." },
        help: [],
      }),
    );
  ok("finish_round", await mcp.call("finish_round", { roundId: round.roundId }));
} finally {
  await mcp.close();
}
for (const [group, n] of claimedPerGroup) if (n > 1) misses.push(`group ${group} claimed ${n} times`);
const known = misses.filter((m) => m.split(":")[0] in GATE_GAPS);
for (const key of Object.keys(GATE_GAPS))
  if (!known.some((m) => m.startsWith(`${key}:`)))
    misses.push(`${key}: the gate gets it right now; remove it from GATE_GAPS`);
const fresh = misses.filter((m) => !known.includes(m));
writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
for (const [what, keys] of Object.entries(tally))
  console.log(`${what}: ${keys.length} ${keys.length < 14 ? keys.join(" ") : ""}`);
console.log(`wrote ${out}`);
for (const m of known) console.log(`known gap ${m}`);
console.log(`gate misses: ${fresh.length}`);
for (const m of fresh) console.log(`  ${m}`);
process.exitCode = fresh.length ? 1 : 0;
