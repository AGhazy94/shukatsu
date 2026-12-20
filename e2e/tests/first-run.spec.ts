import { expect, launch, test } from "./app.ts";

test("a first run opens on onboarding, swaps the key out of the address bar, and can skip to Today", async ({
  page,
  app,
}) => {
  await launch(page, app);
  await expect(page).toHaveURL(`${app.origin}/onboarding`);
  await expect(page.locator("main h1")).toHaveText("Start from your CV");
  await expect(page.getByText("Runs on this computer only")).toBeVisible();
  expect(page.url()).not.toContain(app.key);
  expect(await page.content()).not.toContain(app.key);

  await page.getByRole("link", { name: "I have no CV, skip" }).click();
  await expect(page.locator("main h1")).toHaveText("Today");
  await expect(page.getByRole("heading", { name: "No rounds yet" })).toBeVisible();

  // sessionStorage keeps the key through a reload, with no key in the address.
  await page.reload();
  await expect(page.locator("main h1")).toHaveText("Today");
});

test("a window without the key says how to open Shukatsu", async ({ page, app }) => {
  await page.goto(`${app.origin}/today`);
  await expect(page.getByText("shukatsu open")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});
