import { join } from "node:path";
import { expect, goTo, launch, saveJob, skipOnboarding, test } from "./app.ts";

test("export then import round-trips the data", async ({ page, app }, testInfo) => {
  await launch(page, app);
  await skipOnboarding(page);
  await saveJob(page, "Acme", "https://jobs.example/acme");
  await goTo(page, "Settings");
  await expect(page.locator("main h1")).toHaveText("Settings");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export to a file" }).click();
  const file = join(testInfo.outputDir, (await download).suggestedFilename());
  await (await download).saveAs(file);
  expect(file).toMatch(/shukatsu-export-\d{4}-\d{2}-\d{2}\.db$/);
  await expect(page.getByText(/Saved shukatsu-export-.*\.db to Downloads/).first()).toBeVisible();

  await saveJob(page, "Globex", "https://jobs.example/globex");
  await goTo(page, "Tracker");
  await expect(page.locator("main").getByText("Globex").filter({ visible: true }).first()).toBeVisible();

  await goTo(page, "Settings");
  await page.getByRole("button", { name: "Import a file" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Import replaces your data" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Choose a file and replace" }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByText(/^Imported shukatsu-export-/)).toBeVisible();
  await expect(dialog).toBeHidden();

  await goTo(page, "Tracker");
  await expect(page.locator("main").getByText("Acme").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("Globex")).toHaveCount(0);
});

test("import refuses a file that is not an export and keeps the data", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await saveJob(page, "Acme", "https://jobs.example/acme");
  await goTo(page, "Settings");
  await page.getByRole("button", { name: "Import a file" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("dialog").getByRole("button", { name: "Choose a file and replace" }).click();
  await (await chooser).setFiles({
    name: "notes.db",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("hello"),
  });
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(/not a Shukatsu export/i);
  await page.keyboard.press("Escape");
  await goTo(page, "Tracker");
  await expect(page.locator("main").getByText("Acme").filter({ visible: true }).first()).toBeVisible();
});

test("delete everything, after the typed confirmation, leaves an empty app", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await saveJob(page, "Acme", "https://jobs.example/acme");
  await goTo(page, "Settings");
  await page.getByRole("button", { name: "Delete everything" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Delete everything" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/to confirm/).fill("delete");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/to confirm/).fill("delete everything");
  await confirm.click();

  await expect(page).toHaveURL(`${app.origin}/onboarding`);
  await skipOnboarding(page);
  await goTo(page, "Tracker");
  await expect(page.getByText("Acme")).toHaveCount(0);
  await goTo(page, "Settings");
  await expect(
    page
      .locator("main")
      .getByText(/\b0 applications\b/)
      .first(),
  ).toBeVisible();
});
