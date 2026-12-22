import { readFileSync } from "node:fs";
import { callTool, expect, launch, test } from "./app.ts";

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

/** The one-column CV with its own bytes, as a second file of the user's would be. */
const otherCv = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.concat([readFileSync(fixture("one-column")), Buffer.from(`\n% ${name}\n`)]),
});

test("onboarding reads a CV, keeps other CVs for their job titles, turns on the chosen sites, then sets up the AI", async ({
  page,
  app,
}) => {
  const h1 = page.locator("main h1");
  await launch(page, app, "onboarding");
  await page.getByLabel("Choose a PDF").setInputFiles(fixture("one-column"));
  await expect(h1).toHaveText("Confirm what we read");
  await expect(page.getByLabel("Full name")).toHaveValue("Mona Ali");
  await expect(page.getByLabel("Phone")).toHaveValue("+201000000001");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("2 of 2 confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Next: other CVs" }).click();

  await expect(h1).toHaveText("Do you have other CVs?");
  const add = page.getByRole("button", { name: "Add this CV" });
  await add.click();
  await expect(page.getByText("Choose the PDF first.")).toBeVisible();
  await page.getByLabel("Choose a PDF").setInputFiles(otherCv("Mona AI.pdf"));
  await add.click();
  await expect(page.getByText("Add at least one job title, so your AI knows when to send it.")).toBeVisible();
  const titles = page.getByRole("textbox", { name: "Job titles this CV is for" });
  await titles.fill("AI Engineer");
  await titles.press("Enter");
  // A title typed and not entered counts too.
  await titles.fill("LLM");
  await add.click();
  await expect(page.getByRole("listitem").filter({ hasText: "Mona AI.pdf" })).toContainText("AI Engineer, LLM");
  const files = (await callTool(page, "get_profile", { parts: ["resumeFiles"] })).result.parts[0].resumeFiles;
  expect(
    files.map((f: { originalName: string; titles: string[]; isDefault: boolean }) => [
      f.originalName,
      f.titles,
      f.isDefault,
    ]),
  ).toEqual([
    ["one-column.pdf", [], true],
    ["Mona AI.pdf", ["AI Engineer", "LLM"], false],
  ]);
  await page.getByRole("button", { name: "Next: choose your job sites" }).click();

  await expect(h1).toHaveText("Choose your job sites");
  await expect(page.getByRole("checkbox")).toHaveCount(6);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(page.getByText("Add this job site to Shukatsu: https://")).toBeVisible();
  await page.getByRole("button", { name: "Save and go on" }).click();
  await expect(page.getByText("Tick at least one site")).toBeVisible();
  await page.getByRole("checkbox", { name: "LinkedIn" }).check();
  await page.getByRole("checkbox", { name: "Bayt" }).check();
  await page.getByRole("button", { name: "Save and go on" }).click();

  await expect(h1).toHaveText("Set up your AI");
  const sites = (await callTool(page, "get_profile", { parts: ["sites"] })).result.parts[0].sites;
  expect(sites.filter((s: { enabled: boolean }) => s.enabled).map((s: { name: string }) => s.name)).toEqual([
    "Bayt",
    "LinkedIn",
  ]);
  const here = page.getByRole("region", { name: "Here or in chat" });
  for (const name of ["Profile", "Rules", "Sites"]) await expect(here.getByRole("link", { name })).toBeVisible();
  await page.locator("main").getByRole("link", { name: "Go to Today" }).click();
  await expect(h1).toHaveText("Today");
  await page.goto(`${app.origin}/`);
  await expect(page).toHaveURL(`${app.origin}/today`);
});

test("someone with no CV still chooses sites, and each step can be left unfinished", async ({ page, app }) => {
  const h1 = page.locator("main h1");
  await launch(page, app, "onboarding");
  await page.getByRole("button", { name: "I have no CV, skip" }).click();
  await expect(h1).toHaveText("Choose your job sites");
  await expect(h1).toBeFocused();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(h1).toHaveText("Set up your AI");
  await page.getByRole("region", { name: "Here or in chat" }).getByRole("link", { name: "Profile" }).click();
  await expect(h1).toHaveText("Profile");

  await page.goto(`${app.origin}/onboarding`);
  await page.getByLabel("Choose a PDF").setInputFiles(fixture("one-column"));
  await page.getByRole("button", { name: "Next: other CVs" }).click();
  await page.getByRole("button", { name: "Next: choose your job sites" }).click();
  await expect(h1).toHaveText("Choose your job sites");
});
