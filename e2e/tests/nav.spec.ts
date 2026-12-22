import type { Page } from "@playwright/test";
import { expect, goTo, launch, saveJob, settle, skipOnboarding, test } from "./app.ts";

const SCREENS = ["Today", "Tracker", "Profile", "Rules", "Answers", "CVs", "Sites", "Settings"];

/** Left edges of the logo, the nav (or the Menu button below 960 px) and the page title. */
async function edges(page: Page) {
  const nav = page.getByRole("navigation", { name: "Main" });
  const menu = page.locator("summary", { hasText: "Menu" });
  const box = async (locator: ReturnType<Page["locator"]>) => (await locator.boundingBox())?.x ?? Number.NaN;
  return {
    logo: await box(page.getByRole("link", { name: "Shukatsu, go to Today" })),
    nav: (await nav.isVisible()) ? await box(nav) : await box(menu),
    h1: await box(page.locator("main h1")),
  };
}

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test("moving between every screen never shifts the logo, the nav or the title", async ({ page, app }) => {
      await launch(page, app);
      await saveJob(page, "Acme", "https://jobs.example/acme");
      await skipOnboarding(page);
      await settle(page);
      const theme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
      expect(theme).toBe(colorScheme);

      const first = await edges(page);
      for (const v of Object.values(first)) expect(Number.isFinite(v)).toBe(true);
      for (const screen of [...SCREENS.slice(1), ...SCREENS]) {
        await goTo(page, screen);
        await expect(page.locator("main h1")).toHaveText(screen === "CVs" ? /CV/ : new RegExp(screen.slice(0, 4)));
        await settle(page);
        expect(await edges(page), screen).toEqual(first);
      }
      const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(width).toBeLessThanOrEqual(0);
    });
  });
}

test("the whole nav fits on one line at 960 px, its narrowest", async ({ page, app }) => {
  await page.setViewportSize({ width: 960, height: 800 });
  await launch(page, app);
  await skipOnboarding(page);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveText(SCREENS.slice(0, -1));
  const boxes = await Promise.all((await nav.getByRole("link").all()).map((link) => link.boundingBox()));
  expect(new Set(boxes.map((box) => box?.y)).size).toBe(1);
  const settings = await page.getByRole("link", { name: "Settings" }).boundingBox();
  const last = boxes.at(-1);
  expect((last?.x ?? 0) + (last?.width ?? 0)).toBeLessThan(settings?.x ?? 0);
  expect((settings?.x ?? 0) + (settings?.width ?? 0)).toBeLessThanOrEqual(960);
});
