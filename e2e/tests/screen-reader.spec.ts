import { reportProblemUrl } from "../../apps/web/src/config/app.ts";
import { expect, goTo, launch, skipOnboarding } from "./app.ts";
import { ok, test } from "./mcp.ts";

const job = (company: string, title: string, url: string) => ({
  job: {
    urls: [url],
    employer: { kind: "named", name: company },
    title,
    place: { kind: "remote", openTo: { kind: "anywhere" } },
    pay: { kind: "not_stated" },
    residency: { kind: "none_stated" },
    postingText: `${title} at ${company}.`,
    formQuestions: [],
  },
  as: { kind: "to_apply_later" },
  deadline: { kind: "none" },
});

test("Arabic data is isolated in <bdi> with lang, so a screen reader switches voice; English data is not tagged", async ({
  page,
  app,
  mcp,
}) => {
  ok(await mcp.call("save_job", job("شركة الواحة", "مطور واجهات أمامية", "https://jobs.example/waha/1")));
  ok(await mcp.call("save_job", job("Lumen Grid", "Frontend Engineer", "https://jobs.example/lumen/1")));
  await launch(page, app);
  await skipOnboarding(page);
  await goTo(page, "Tracker");
  const arabic = page.locator("main bdi", { hasText: "شركة الواحة" }).filter({ visible: true }).first();
  await expect(arabic).toHaveAttribute("lang", "ar");
  await expect(
    page.locator("main bdi", { hasText: "مطور واجهات أمامية" }).filter({ visible: true }).first(),
  ).toHaveAttribute("lang", "ar");
  const english = page.locator("main bdi", { hasText: "Lumen Grid" }).filter({ visible: true }).first();
  await expect(english).toBeVisible();
  expect(await english.getAttribute("lang")).toBeNull();
});

test("every screen has one banner, one main and one h1, and a dialog is named by its title", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  for (const [screen, h1] of [
    ["Today", "Today"],
    ["Tracker", "Tracker"],
    ["Profile", "Profile"],
    ["Rules", "Rules"],
    ["Answers", "Answer bank"],
    ["CVs", "CVs"],
    ["Sites", "Sites"],
    ["Settings", "Settings"],
  ]) {
    await goTo(page, screen);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    await expect(page.getByRole("banner")).toHaveCount(1);
    await expect(page.getByRole("main")).toHaveCount(1);
  }
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByRole("dialog", { name: "Delete everything?" })).toBeVisible();
});

test("Report a problem opens the repository's bug form from the one config constant", async ({ page, app }) => {
  expect(reportProblemUrl).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/new\?template=bug_report\.md$/);
  await launch(page, app);
  await skipOnboarding(page);
  await goTo(page, "Settings");
  const link = page.getByRole("link", { name: "Report a problem on GitHub" });
  await expect(link).toHaveAttribute("href", reportProblemUrl);
  await expect(link).toHaveAttribute("target", "_blank");
});
