import type { Page } from "@playwright/test";
import { expect, launch, skipOnboarding } from "./app.ts";
import { FIRST_RULES, type Mcp, ok, seen, test } from "./mcp.ts";

type Stop = { name: string; body: boolean; ring: boolean; underHeader: boolean; opacity: number };

/** The focused element as a keyboard user meets it: its name, a visible ring, clear of the sticky header, fully shown. */
function focused(page: Page) {
  return page.evaluate((): Stop => {
    const el = document.activeElement as HTMLElement;
    const style = getComputedStyle(el);
    const header = document.querySelector("header");
    const top = el.getBoundingClientRect().top;
    let opacity = 1;
    for (let node: HTMLElement | null = el; node; node = node.parentElement)
      opacity *= Number(getComputedStyle(node).opacity);
    const label = el.getAttribute("aria-label") ?? (el as HTMLInputElement).labels?.[0]?.textContent ?? el.textContent;
    return {
      name: (label ?? "").trim().replace(/\s+/g, " "),
      body: el === document.body,
      // A 2px outline, or a field's doubled ink edge (its border plus an inset ring).
      ring:
        (style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2) ||
        (style.boxShadow.includes("inset") && style.borderColor === getComputedStyle(document.body).color),
      underHeader: Boolean(header && !header.contains(el) && top < header.getBoundingClientRect().bottom - 1),
      opacity,
    };
  });
}

async function tab(page: Page, key = "Tab") {
  await page.keyboard.press(key);
  return focused(page);
}

/** Tabs through the whole page: the skip link comes first, and every stop shows its ring clear of the header. */
async function walk(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const first = await tab(page);
  expect(first.name).toBe("Skip to content");
  const names = [first.name];
  for (let i = 0; i < 60; i++) {
    const stop = await tab(page);
    if (stop.body || stop.name === first.name) break;
    expect(stop.ring, `ring on "${stop.name}"`).toBe(true);
    expect(stop.underHeader, `"${stop.name}" hidden under the header`).toBe(false);
    expect(stop.opacity, `"${stop.name}" is see-through`).toBe(1);
    names.push(stop.name);
  }
  return names;
}

async function tabTo(page: Page, name: string) {
  for (let i = 0; i < 60; i++) if ((await tab(page)).name.startsWith(name)) return;
  throw new Error(`Tab never reached "${name}"`);
}

async function open(page: Page, app: { origin: string }, path: string) {
  await page.goto(`${app.origin}${path}`);
  await expect(page.locator("main h1")).toBeVisible();
}

async function claimElsewhere(mcp: Mcp, company: string, url: string) {
  const outcome = await mcp.call("claim_application", {
    origin: { kind: "elsewhere" },
    job: seen(company, url),
    resolvedAsks: [],
  });
  expect(outcome.result?.kind).toBe("claimed");
}

// Reduced motion ends every fade at once, so a ring or a row's actions are read in their final state.
test.use({ reducedMotion: "reduce" });

test.beforeEach(async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
});

test("Today: settle a claim by keyboard; focus follows the swapped controls", async ({ page, app, mcp }) => {
  ok(await mcp.call("save_rules", FIRST_RULES));
  await claimElsewhere(mcp, "Qamar Health", "https://jobs.example/qamar/1");
  await claimElsewhere(mcp, "Lumen Grid", "https://jobs.example/lumen/1");
  await open(page, app, "/today");
  await walk(page);
  await open(page, app, "/today");
  await tabTo(page, "No");
  await page.keyboard.press("Enter");
  expect((await focused(page)).name).toBe("Why was nothing sent?");
  await tabTo(page, "Back");
  await page.keyboard.press("Enter");
  expect((await focused(page)).name).toBe("No");
  await tab(page, "Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Marked as applied.")).toBeVisible();
  expect((await focused(page)).name).toMatch(/^Marked as applied\./);
});

test("Tracker: open a posting and its application by keyboard; the move dialog returns focus", async ({
  page,
  app,
  mcp,
}) => {
  ok(
    await mcp.call("save_job", {
      job: seen("Nile Cloud", "https://jobs.example/nile/1", "React Developer"),
      as: { kind: "to_apply_later" },
      deadline: { kind: "none" },
    }),
  );
  await open(page, app, "/tracker");
  const stops = await walk(page);
  expect(stops).toContain("Search company or title");
  await open(page, app, "/tracker");
  await tabTo(page, "Move: React Developer, Nile Cloud");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Move React Developer" })).toBeVisible();
  expect((await focused(page)).name).toBe("Move to");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect((await focused(page)).name).toBe("Move: React Developer, Nile Cloud");
  await tab(page, "Shift+Tab");
  await page.keyboard.press("Enter");
  const posting = page.getByRole("dialog", { name: "React Developer" });
  await expect(posting).toBeVisible();
  await tabTo(page, "Open the application");
  await page.keyboard.press("Enter");
  await expect(page.locator("main h1")).toHaveText("React Developer");
  await expect.poll(async () => (await focused(page)).name).toBe("React Developer");
  await expect(page).toHaveTitle("React Developer · Shukatsu");
  await page.reload();
  await expect(page.locator("main h1")).toHaveText("React Developer");
  await walk(page);
});

test("Rules: add a title by keyboard; focus returns to Edit after saving", async ({ page, app, mcp }) => {
  ok(await mcp.call("save_rules", FIRST_RULES));
  await open(page, app, "/rules");
  await walk(page);
  await open(page, app, "/rules");
  await tabTo(page, "Edit titles");
  await page.keyboard.press("Enter");
  await tabTo(page, "Job titles you want");
  await page.keyboard.type("React Engineer");
  await page.keyboard.press("Enter");
  await tabTo(page, "Save titles");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Saved as rules version 2." })).toBeVisible();
  expect((await focused(page)).name).toBe("Edit titles");
});

test("Answers: replace an answer by keyboard; Cancel returns focus to Replace", async ({ page, app, mcp }) => {
  const question = "How many people have you managed directly?";
  ok(await mcp.call("save_answer", { question, answer: { kind: "number", value: 3 }, onExisting: { kind: "fail" } }));
  await open(page, app, "/answers");
  await walk(page);
  await open(page, app, "/answers");
  await tabTo(page, `Replace the answer to ${question}`);
  await page.keyboard.press("Enter");
  expect((await focused(page)).name).toBe("New answer");
  await tabTo(page, "Cancel");
  await page.keyboard.press("Enter");
  expect((await focused(page)).name).toBe(`Replace the answer to ${question}`);
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("article", { name: question }).getByText("5", { exact: true })).toBeVisible();
});

test("Sites: approve a guide by keyboard; Enter and Space fold a site", async ({ page, app, mcp }) => {
  const saved = await mcp.call("save_site_guide", {
    site: { kind: "new", name: "Gulf Talent Board", homeUrl: "https://board.jobs.example/" },
    origin: "researched",
    content: {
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
      sources: [],
      tested: { kind: "tested", on: "2026-12-19", query: "frontend", resultsSeen: 20 },
    },
  });
  expect(saved.result?.review).toBe("needs_review");
  await open(page, app, "/sites");
  await walk(page);
  await open(page, app, "/sites");
  // A guide waiting for review opens by itself; Enter on its summary would close it.
  await expect(page.locator("main details", { hasText: "Gulf Talent Board" }).first()).toHaveAttribute("open", "");
  await tabTo(page, "Approve this guide");
  await page.keyboard.press("Enter");
  await expect(page.locator("main summary", { hasText: "Gulf Talent Board" })).toContainText("Guide approved");
  await tabTo(page, "Bayt");
  const bayt = page.locator("main details", { has: page.locator("summary", { hasText: "Bayt" }) });
  await page.keyboard.press("Enter");
  await expect(bayt).toHaveAttribute("open", "");
  await page.keyboard.press("Space");
  await expect(bayt).not.toHaveAttribute("open", "");
});

test("Settings: arrows choose the theme; the delete dialog traps focus and returns it", async ({ page, app }) => {
  await open(page, app, "/settings");
  await walk(page);
  await open(page, app, "/settings");
  await tabTo(page, "System");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await open(page, app, "/settings");
  await tabTo(page, "Delete everything");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Delete everything?" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(
        () => Boolean(document.activeElement?.closest("dialog[open]")) || document.activeElement === document.body,
      ),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect((await focused(page)).name).toBe("Delete everything");
});

test("Profile, first rules, CVs, onboarding and not found: every stop has a ring, and the not-found page leads home by keyboard", async ({
  page,
  app,
}) => {
  for (const path of ["/profile", "/rules", "/cvs", "/onboarding"]) {
    await open(page, app, path);
    await walk(page);
  }
  await open(page, app, "/no-such-page");
  await walk(page);
  await open(page, app, "/no-such-page");
  await tabTo(page, "Go to Today");
  await page.keyboard.press("Enter");
  await expect(page.locator("main h1")).toHaveText("Today");
});

test("the skip link moves focus past the header; a move by keyboard lands on the new title; below 960 px the Menu works", async ({
  page,
  app,
}) => {
  await open(page, app, "/tracker");
  await tab(page);
  await page.keyboard.press("Enter");
  expect((await tab(page)).name).toBe("Search company or title");
  if (await page.getByRole("navigation", { name: "Main" }).isVisible()) {
    await tabTo(page, "Rules");
    await page.keyboard.press("Enter");
    await expect(page.locator("main h1")).toHaveText("Rules");
    await expect.poll(async () => (await focused(page)).name).toBe("Rules");
    await expect(page).toHaveTitle("Rules · Shukatsu");
    return;
  }
  await open(page, app, "/today");
  await tabTo(page, "Menu");
  await page.keyboard.press("Enter");
  expect((await tab(page)).name).toBe("Today");
  await page.keyboard.press("Escape");
  expect((await focused(page)).name).toBe("Menu");
  await page.keyboard.press("Enter");
  await tabTo(page, "Tracker");
  await page.keyboard.press("Enter");
  await expect(page.locator("main h1")).toHaveText("Tracker");
  await expect.poll(async () => (await focused(page)).name).toBe("Tracker");
});
