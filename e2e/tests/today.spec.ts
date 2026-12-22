import { expect, goTo, launch, skipOnboarding } from "./app.ts";
import { chooseSites, FIRST_RULES, ok, test } from "./mcp.ts";

test("Today says what still stops a round, with a way to each page, until both are done", async ({
  page,
  app,
  mcp,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  const needs = page.getByRole("region", { name: /Needs you/ });
  await expect(needs.getByText("No rules yet")).toBeVisible();
  await expect(needs.getByText("No job sites chosen")).toBeVisible();
  await expect(needs.getByRole("heading", { name: "Needs you 2" })).toBeVisible();
  await needs.getByRole("link", { name: "Set your rules" }).click();
  await expect(page.locator("main h1")).toHaveText("Rules");
  await goTo(page, "Today");
  await needs.getByRole("link", { name: "Choose your sites" }).click();
  await expect(page.locator("main h1")).toHaveText("Sites");

  ok(await mcp.call("save_rules", FIRST_RULES));
  await goTo(page, "Today");
  await expect(needs.getByText("No rules yet")).toHaveCount(0);
  await expect(needs.getByText("No job sites chosen")).toBeVisible();
  await chooseSites(mcp, "bayt");
  await page.reload();
  await expect(page.getByText("Nothing needs you right now.")).toBeVisible();
});
