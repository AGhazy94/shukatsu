import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { expect } from "./app.ts";
import { chooseSites, FIRST_RULES, type Mcp, ok, startMcp, test } from "./mcp.ts";

const guide = {
  searchUrl: "https://board.jobs.example/search?q={q}",
  querySyntax: { booleanOr: "not_supported", quotedPhrases: "works", notes: "" },
  parameters: [{ name: "q", does: "Search words.", example: "q=react", works: "yes", lastVerified: "2026-12-19" }],
  dateFilters: [],
  postedDateShownOn: "result_card",
  pagination: "20 a page.",
  jobId: {
    hosts: ["board.jobs.example"],
    extractors: [{ kind: "path_pattern", pattern: "/jobs/(\\d+)" }],
    examples: [{ url: "https://board.jobs.example/jobs/314", siteJobId: "314" }],
  },
  userSteps: [],
  notes: "",
  sources: [{ url: "https://board.jobs.example/help", title: "Searching for jobs", readOn: "2026-12-19" }],
  tested: { kind: "tested", on: "2026-12-19", query: "frontend engineer", resultsSeen: 20 },
};

/** The AI's MCP door with an opener that only records the launch file it is handed, as the user's browser would get it. */
async function aiWithOpener(home: string) {
  const dir = mkdtempSync(join(tmpdir(), "shukatsu-opener-"));
  const log = join(dir, "opened.log");
  const opener = join(dir, "fake-open");
  writeFileSync(opener, `#!/bin/sh\nprintf '%s\\n' "$1" >> '${log}'\n`);
  chmodSync(opener, 0o755);
  const ai = await startMcp(home, { SHUKATSU_NO_BROWSER: "", SHUKATSU_OPENER: opener });
  const opened = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
  return {
    ai,
    /** Calls open_app, then follows the launch file's refresh in a new tab, as the OS opener and the browser do. */
    async openApp(context: BrowserContext, view: object) {
      const before = opened().length;
      expect((await ai.call("open_app", { view })).result?.kind).toBe("opened");
      await expect.poll(() => opened().length).toBeGreaterThan(before);
      const html = readFileSync(opened().at(-1) ?? "", "utf8");
      const link = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(html)?.[1]?.replaceAll("&amp;", "&");
      const page = await context.newPage();
      await page.goto(link ?? "about:blank");
      await expect(page.locator("main h1")).toBeVisible();
      return page;
    },
    async close() {
      await ai.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const siteItem = (page: Page, name: string) =>
  page.locator("main details").filter({ has: page.locator("summary", { hasText: name }) });

test("open_app on a site guide lands on Sites with that site's guide open", async ({ context, app, mcp }) => {
  const door = await aiWithOpener(app.home);
  try {
    const saved = await mcp.call("save_site_guide", {
      site: { kind: "new", name: "Gulf Talent Board", homeUrl: "https://board.jobs.example/" },
      origin: "researched",
      content: guide,
    });
    const siteId = ok(saved).siteId as string;

    const page = await door.openApp(context, { kind: "site_guide", siteId });
    await expect(page).toHaveURL(new RegExp(`/sites\\?site=${siteId}$`));
    await expect(page.locator("main h1")).toHaveText("Sites");
    const gulf = siteItem(page, "Gulf Talent Board");
    await expect(gulf).toHaveAttribute("open", "");
    await expect(gulf.locator("summary")).toBeInViewport();
    await expect(gulf.getByRole("button", { name: "Approve this guide" })).toBeVisible();

    // A site whose guide is approved is folded on Sites, so only the view opens it.
    const bayt = siteItem(await door.openApp(context, { kind: "site_guide", siteId: "bayt" }), "Bayt");
    await expect(bayt).toHaveAttribute("open", "");
    await expect(bayt.locator("summary")).toBeInViewport();
  } finally {
    await door.close();
  }
});

async function finishedRound(mcp: Mcp) {
  await chooseSites(mcp, "linkedin");
  const round = await mcp.call("start_round", {
    sites: { kind: "only", siteIds: ["linkedin"] },
    lookBack: [{ siteId: "linkedin", days: 7 }],
  });
  const roundId = ok(round).roundId as string;
  const searched = { kind: "searched", reachedBackTo: { kind: "whole_window" } };
  await mcp.call("finish_site", { roundId, siteId: "linkedin", outcome: searched, help: [] });
  ok(await mcp.call("finish_round", { roundId }));
  return roundId;
}

test("open_app on a round lands on Today's rounds with that round's report open", async ({ context, app, mcp }) => {
  const door = await aiWithOpener(app.home);
  try {
    await mcp.call("save_rules", FIRST_RULES);
    const older = await finishedRound(mcp);
    await finishedRound(mcp);

    const page = await door.openApp(context, { kind: "round", roundId: older });
    await expect(page).toHaveURL(new RegExp(`/today\\?round=${older}$`));
    await expect(page.locator("main h1")).toHaveText("Today");
    const rounds = page.getByRole("region", { name: "Rounds" });
    await expect(rounds.getByText("Last round")).toBeVisible();
    // The older round is folded to its tally unless the view names it.
    const folded = rounds.locator("details");
    await expect(folded).toHaveCount(1);
    await expect(folded).toHaveAttribute("open", "");
    await expect(folded.getByText("LinkedIn")).toBeInViewport();
  } finally {
    await door.close();
  }
});

test("open_app on rules history lands on Rules with the history of changes in view", async ({ context, app, mcp }) => {
  const door = await aiWithOpener(app.home);
  try {
    await mcp.call("save_rules", FIRST_RULES);

    const page = await door.openApp(context, { kind: "rules_history" });
    await expect(page).toHaveURL(/\/rules\?show=history$/);
    await expect(page.locator("main h1")).toHaveText("Rules");
    const history = page.getByRole("region", { name: /History of changes/ });
    await expect(history.getByText("v1")).toBeInViewport();
  } finally {
    await door.close();
  }
});

test("open_app lands on the four setup screens", async ({ context, app }) => {
  const door = await aiWithOpener(app.home);
  try {
    for (const [kind, h1] of [
      ["profile", "Profile"],
      ["rules", "Rules"],
      ["sites", "Sites"],
      ["cvs", "CVs"],
    ]) {
      const page = await door.openApp(context, { kind });
      await expect(page).toHaveURL(new RegExp(`/${kind}$`));
      await expect(page.locator("main h1")).toHaveText(h1);
      await page.close();
    }
  } finally {
    await door.close();
  }
});
