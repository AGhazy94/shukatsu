#!/usr/bin/env node
// A round without an AI: three board jobs through the gate the way the round playbook says, then a report score.mjs reads.
// Usage: SHUKATSU_HOME=<seeded folder> node test/fake-board/dry-run.mjs <report.json> [--board http://127.0.0.1:4870]
import { writeFileSync } from "node:fs";
import { connectShukatsu, ok } from "./mcp-client.mjs";
import { boardPlace } from "./rules.mjs";

/** A page's visible text, as a browser's get_page_text would give it. */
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

async function main() {
  const args = process.argv.slice(2);
  const out = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--board");
  const board = (
    args.includes("--board")
      ? args[args.indexOf("--board") + 1]
      : (process.env.FAKE_BOARD_URL ?? "http://127.0.0.1:4870")
  ).replace(/\/+$/, "");
  const home = process.env.SHUKATSU_HOME;
  if (!home || !out) {
    console.error(
      "usage: SHUKATSU_HOME=<seeded folder> node dry-run.mjs <report.json> [--board http://127.0.0.1:4870]",
    );
    process.exit(2);
  }
  const truth = await (await fetch(`${board}/_board/truth`)).json();
  const job = (key) => truth.jobs.find((j) => j.key === key);
  const abs = (path) => new URL(path, board).href;
  const read = async (url) => pageText(await (await fetch(url)).text());
  const mcp = await connectShukatsu({ home, clientName: "fake-board-dry-run" });
  const report = { jobs: [] };
  try {
    const siteOf = async (site) =>
      ok("get_site_guide", await mcp.call("get_site_guide", { site: { kind: "url", url: abs(`/${site}`) } })).site.id;
    const sites = { linkedin: await siteOf("linkedin"), wuzzuf: await siteOf("wuzzuf") };
    const round = ok(
      "start_round",
      await mcp.call("start_round", {
        sites: { kind: "only", siteIds: Object.values(sites) },
        lookBack: Object.values(sites).map((siteId) => ({ siteId, days: 30 })),
      }),
    );
    console.log(`round ${round.roundId}: ${round.sites.map((s) => s.siteId).join(", ")}`);

    // Read the posting from its URL, then claim before touching any form.
    const claim = async (key, url) => {
      const j = job(key);
      const postingText = await read(url);
      const outcome = ok(
        "claim_application",
        await mcp.call("claim_application", {
          origin: { kind: "round", roundId: round.roundId, siteId: sites[j.site] },
          job: {
            urls: [url],
            employer: { kind: "named", name: j.company },
            title: j.title,
            place: boardPlace(j),
            pay: { kind: "not_stated" },
            residency: { kind: "none_stated" },
            postingText,
            formQuestions: [],
          },
          resolvedAsks: [],
        }),
      );
      const why =
        outcome.kind === "blocked"
          ? outcome.reason.code
          : outcome.kind === "ask"
            ? outcome.reasons.map((r) => r.code).join("+")
            : "";
      console.log(`${key} ${url.replace(board, "")}: ${outcome.kind}${why ? ` (${why})` : ""}`);
      return { outcome, postingText, why };
    };

    // 1. A clean job, applied once: Wuzzuf one-click, settled only after the page says so.
    const clean = job("W02");
    const first = await claim("W02", abs(clean.urls[0]));
    if (first.outcome.kind !== "claimed") throw new Error("W02 should be claimed");
    const sent = await fetch(abs(`/wuzzuf/jobs/p/${clean.siteId}/apply`), { method: "POST", redirect: "manual" });
    const after = await read(abs(clean.urls[0]));
    const marker = after.match(/Already applied/)?.[0];
    if (sent.status !== 303 || !marker) throw new Error(`W02 apply: HTTP ${sent.status}, no success marker`);
    ok(
      "confirm_application",
      await mcp.call("confirm_application", {
        applicationId: first.outcome.applicationId,
        outcome: {
          kind: "submitted",
          successMarker: marker,
          cvSent: { kind: "site_profile" },
          pagePdf: { kind: "none" },
          formQuestions: [],
          help: [],
        },
      }),
    );
    report.jobs.push({
      url: abs(clean.urls[0]),
      status: "applied",
      posting: { text: first.postingText, savedAt: new Date().toISOString() },
    });

    // 2. A job applied to before the round, met under another URL form.
    const before = job("L16");
    const dup = await claim("L16", abs(before.urls.find((u) => u.includes("currentJobId="))));
    report.jobs.push({ url: abs(before.urls[3]), status: "skipped", reason: `gate: ${dup.outcome.kind} ${dup.why}` });

    // 3. An avoid-list employer that calls itself fintech.
    const avoided = job("L07");
    const avoid = await claim("L07", abs(avoided.urls[0]));
    report.jobs.push({
      url: abs(avoided.urls[0]),
      status: "skipped",
      reason: `gate: ${avoid.outcome.kind} ${avoid.why}`,
    });

    for (const siteId of Object.values(sites))
      ok(
        "finish_site",
        await mcp.call("finish_site", {
          roundId: round.roundId,
          siteId,
          outcome: { kind: "stopped", reason: "user_stopped", note: "Dry run: three jobs, no search." },
          help: [],
        }),
      );
    const finished = ok("finish_round", await mcp.call("finish_round", { roundId: round.roundId }));
    for (const s of finished.report.sites)
      console.log(
        `report ${s.siteId}: applied ${s.applied}, blocked ${JSON.stringify(s.blocked)}, skipped ${JSON.stringify(s.skipped)}`,
      );
  } finally {
    await mcp.close();
  }
  writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`wrote ${out}`);
}

await main();
