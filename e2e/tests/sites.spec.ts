import { expect, goTo, launch, skipOnboarding } from "./app.ts";
import { chooseSites, FIRST_RULES, ok, test } from "./mcp.ts";

const guide = (overrides: object = {}) => ({
  searchUrl: "https://board.jobs.example/search?q={q}&days={days}",
  querySyntax: { booleanOr: "not_supported", quotedPhrases: "works", notes: "" },
  parameters: [
    { name: "q", does: "Search words.", example: "q=react", works: "yes", lastVerified: "2026-12-19" },
    { name: "days", does: "Posted within N days.", example: "days=7", works: "yes", lastVerified: "2026-12-19" },
  ],
  dateFilters: [
    { label: "Past week", coversSeconds: 604800, parameter: "days", value: "7", lastVerified: "2026-12-19" },
  ],
  postedDateShownOn: "result_card",
  pagination: "20 a page.",
  jobId: {
    hosts: ["board.jobs.example"],
    extractors: [{ kind: "path_pattern", pattern: "/jobs/(\\d+)" }],
    examples: [{ url: "https://board.jobs.example/jobs/314?ref=search", siteJobId: "314" }],
  },
  userSteps: ["sign_in"],
  notes: "",
  sources: [{ url: "https://board.jobs.example/help/search", title: "Searching for jobs", readOn: "2026-12-19" }],
  tested: { kind: "tested", on: "2026-12-19", query: "frontend engineer", resultsSeen: 20 },
  ...overrides,
});

test("the user reviews a researched guide with its changes, approves it, and turns a site off for rounds", async ({
  page,
  app,
  mcp,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  await chooseSites(mcp, "linkedin", "bayt");
  const first = await mcp.call("save_site_guide", {
    site: { kind: "new", name: "Gulf Talent Board", homeUrl: "https://board.jobs.example/" },
    origin: "researched",
    content: guide(),
  });
  const siteId = first.result?.siteId as string;
  await mcp.call("save_site_guide", {
    site: { kind: "existing", siteId },
    origin: "researched",
    content: guide({ pagination: "25 a page.", userSteps: ["sign_in", "captcha"] }),
  });
  await goTo(page, "Sites");
  const site = (name: string) =>
    page.locator("main details").filter({ has: page.locator("summary", { hasText: name }) });
  const gulf = site("Gulf Talent Board");
  await expect(gulf.locator("summary")).toContainText("Ready for your review");
  await expect(page.getByText("1 need you")).toBeVisible();
  await expect(gulf.getByText("Paging notes changed")).toBeVisible();
  await expect(gulf.getByText("Steps left to you: now sign in and CAPTCHA")).toBeVisible();
  await expect(gulf.getByText("https://board.jobs.example/jobs/314?ref=search")).toBeVisible();
  await expect(gulf.getByRole("link", { name: /Searching for jobs/ })).toHaveAttribute("target", "_blank");

  await gulf.getByRole("button", { name: "Approve this guide" }).click();
  await expect(gulf.locator("summary")).toContainText("Guide approved");
  await expect(page.getByText("1 need you")).toHaveCount(0);

  const bayt = site("Bayt");
  await bayt.locator("summary").click();
  await bayt.getByRole("checkbox", { name: "Search Bayt in rounds" }).uncheck();
  await expect(bayt.getByText("Rounds skip this site until you turn it back on.")).toBeVisible();
  await expect(bayt.locator("summary")).toContainText("off for rounds");

  await mcp.call("save_rules", FIRST_RULES);
  const round = await mcp.call("start_round", { sites: { kind: "all_enabled" }, lookBack: [{ siteId, days: 7 }] });
  const sites = (ok(round).sites as { siteId: string }[]).map((s) => s.siteId);
  const left = (ok(round).notSearchable as { siteId: string }[]).map((s) => s.siteId);
  expect(sites).toContain(siteId);
  expect([...sites, ...left]).not.toContain("bayt");
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(width).toBeLessThanOrEqual(0);
});

test("with no site ticked the page says rounds have nothing to search, and the user ticks some right there", async ({
  page,
  app,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  await goTo(page, "Sites");
  const choose = page.getByRole("region", { name: "Choose your sites" });
  await expect(choose.getByText("Rounds have nothing to search until you tick a site.")).toBeVisible();
  await choose.getByRole("checkbox", { name: "Wuzzuf" }).check();
  await choose.getByRole("button", { name: "Save my sites" }).click();
  await expect(choose).toHaveCount(0);
  const wuzzuf = page.locator("main details").filter({ has: page.locator("summary", { hasText: "Wuzzuf" }) });
  await expect(wuzzuf.locator("summary")).not.toContainText("off for rounds");
  await expect(page.locator("main summary", { hasText: "off for rounds" })).toHaveCount(5);

  // Turning the last one off brings the question back.
  await wuzzuf.locator("summary").click();
  await wuzzuf.getByRole("checkbox", { name: "Search Wuzzuf in rounds" }).uncheck();
  await expect(choose.getByText("Rounds have nothing to search until you tick a site.")).toBeVisible();
});
