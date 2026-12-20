import { expect, launch, test } from "./app.ts";

const fixture = (name: string) => new URL(`../../apps/api/test/fixtures/cv/${name}.pdf`, import.meta.url).pathname;

test("a CV that is not a PDF is refused with a reason, and nothing moves on", async ({ page, app }) => {
  await launch(page, app, "onboarding");
  await page.getByLabel("Choose a PDF").setInputFiles({
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("Mona Ali\nFrontend Engineer\n"),
  });
  await expect(page.getByRole("alert")).toContainText("not a PDF");
  await expect(page.locator("main h1")).toHaveText("Start from your CV");
});

test("onboarding reads a CV, confirms identity and skills into the profile, then sets up the AI", async ({
  page,
  app,
}) => {
  await launch(page, app, "onboarding");
  await page.getByLabel("Choose a PDF").setInputFiles(fixture("one-column"));
  await expect(page.locator("main h1")).toHaveText("Confirm what we read");
  await expect(page.getByLabel("Full name")).toHaveValue("Mona Ali");
  await expect(page.getByLabel("Phone")).toHaveValue("+201000000001");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("2 of 2 confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Next: set up your AI" }).click();
  await expect(page.locator("main h1")).toHaveText("Set up your AI");
  await page.locator("main").getByRole("link", { name: "Go to Today" }).click();
  await expect(page.locator("main h1")).toHaveText("Today");
  await page.goto(`${app.origin}/`);
  await expect(page).toHaveURL(`${app.origin}/today`);
});
