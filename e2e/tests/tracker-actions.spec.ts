import { expect, goTo, launch, saveJob, skipOnboarding, test } from "./app.ts";

test("tracker rows show Posting and Move on hover: the posting opens as text, Move changes the stage", async ({
  page,
  app,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  await saveJob(page, "Lumen Grid", "https://jobs.example/lumen/1");
  await goTo(page, "Tracker");
  const posting = page
    .getByRole("button", { name: "Posting: Frontend Engineer, Lumen Grid" })
    .filter({ visible: true });
  const shown = () => posting.evaluate((el) => getComputedStyle(el.parentElement as Element).opacity);
  await expect(posting).toHaveCount(1);
  expect(await shown()).toBe("0");
  const row = page
    .locator("tr, main .group")
    .filter({ has: page.getByRole("link", { name: "Frontend Engineer" }) })
    .filter({ visible: true })
    .first();
  await row.hover();
  await expect.poll(shown).toBe("1");

  await posting.click();
  const dialog = page.getByRole("dialog", { name: "Frontend Engineer" });
  await expect(dialog.getByText("Frontend Engineer at Lumen Grid. Build the UI.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  await row.hover();
  await page.getByRole("button", { name: "Move: Frontend Engineer, Lumen Grid" }).filter({ visible: true }).click();
  const move = page.getByRole("dialog", { name: "Move Frontend Engineer" });
  await move.getByLabel("Move to").selectOption({ label: "Applied" });
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move).toBeHidden();
  await expect(page.getByText("Moved to applied.")).toBeVisible();
  await expect(row.getByText("Applied", { exact: true })).toBeVisible();
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("row actions are always shown", async ({ page, app }) => {
    await launch(page, app);
    await skipOnboarding(page);
    await saveJob(page, "Lumen Grid", "https://jobs.example/lumen/1");
    await goTo(page, "Tracker");
    const posting = page
      .getByRole("button", { name: "Posting: Frontend Engineer, Lumen Grid" })
      .filter({ visible: true });
    await expect.poll(() => posting.evaluate((el) => getComputedStyle(el.parentElement as Element).opacity)).toBe("1");
  });
});

for (const timezoneId of ["America/Los_Angeles", "Asia/Tokyo"])
  test.describe(`in ${timezoneId}`, () => {
    test.use({ timezoneId });

    test("a past application shows the day the person applied, newest first; a saved job shows its last change", async ({
      page,
      app,
    }) => {
      await launch(page, app);
      await skipOnboarding(page);
      await saveJob(page, "Lumen Grid", "https://jobs.example/lumen/1");
      await saveJob(page, "Nile Cloud", "https://jobs.example/nile/1", "2026-03-14");
      await saveJob(page, "Marsa Digital", "https://jobs.example/marsa/1", "2025-11-03");
      await goTo(page, "Tracker");
      const rows = page
        .locator("tr, main .group")
        .filter({ has: page.getByRole("link", { name: "Frontend Engineer" }) })
        .filter({ visible: true });
      const today = await page.evaluate(() =>
        new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
      );
      await expect(rows).toContainText(["Lumen Grid", "Nile Cloud", "Marsa Digital"]);
      await expect(rows).toContainText([`Updated ${today}`, "Applied 14 Mar 2026", "Applied 3 Nov 2025"]);

      await rows.nth(1).getByRole("link", { name: "Frontend Engineer" }).click();
      await expect(page.locator("main h1")).toHaveText("Frontend Engineer");
      await expect(page.getByText("Applied 14 Mar 2026")).toBeVisible();
    });
  });
