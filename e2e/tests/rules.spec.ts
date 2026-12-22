import { firstRulesInput, sampleRules } from "../../packages/shared/src/testing/rules.ts";
import { callTool, expect, goTo, launch, skipOnboarding, test } from "./app.ts";

const rules = sampleRules({
  targets: {
    titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }],
    employmentTypes: ["full_time"],
    yearsAsk: { kind: "apply_anyway" },
    otherRoleAtCompany: "ask",
  },
  places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
});

test("the user edits the avoid list, checks a posting against it, and sees the change in the history", async ({
  page,
  app,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  const first = await callTool(page, "save_rules", firstRulesInput(rules));
  expect(first.result?.version).toBe(1);
  await goTo(page, "Rules");
  await expect(page.locator("main").getByText("version 1").first()).toBeVisible();

  await page.getByRole("button", { name: "Edit avoid list" }).click();
  const avoid = page.getByRole("region", { name: "Avoid list" });
  const fields = avoid.getByRole("textbox", { name: "Avoided fields and industries" });
  await fields.fill("casino");
  await fields.press("Enter");
  await page.getByRole("button", { name: "Save avoid list" }).click();
  await expect(page.getByText("Saved as rules version 2.")).toBeVisible();

  const checker = page.getByRole("region", { name: "Check a posting" });
  await checker.getByLabel("Posting text").fill("A fintech whose partners include an online casino.");
  await expect(checker.getByText("This posting would be blocked by: casino")).toBeVisible();

  const history = page.getByRole("region", { name: /History of changes/ });
  await expect(history.getByText("“casino” added to avoided fields and industries")).toBeVisible();
  await expect(history.getByText("Changed by you in the app")).toHaveCount(2);
});

test("the user lets a round apply to another role at a company without asking, and back", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await callTool(page, "save_rules", firstRulesInput(rules));
  await goTo(page, "Rules");
  const section = page.getByRole("region", { name: "Repeat companies" });
  const history = page.getByRole("region", { name: /History of changes/ });
  await expect(section.getByText("Ask me once per company in a round.")).toBeVisible();

  await page.getByRole("button", { name: "Edit repeat companies" }).click();
  await section.getByLabel("Apply without asking").check();
  await page.getByRole("button", { name: "Save repeat companies" }).click();
  await expect(page.getByText("Saved as rules version 2.")).toBeVisible();
  await expect(section.getByText("Apply without asking.")).toBeVisible();
  await expect(history.getByText("Another role at a company you applied to: apply without asking")).toBeVisible();
  await expect(history.getByText("loosens the rules")).toHaveCount(1);

  await page.getByRole("button", { name: "Edit repeat companies" }).click();
  await section.getByLabel("Ask me once per company in a round").check();
  await page.getByRole("button", { name: "Save repeat companies" }).click();
  await expect(page.getByText("Saved as rules version 3.")).toBeVisible();
  await expect(history.getByText("loosens the rules")).toHaveCount(1);
});

test("the user sets years asked, stacks and posting languages, each a new version with its history line", async ({
  page,
  app,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  await callTool(page, "save_rules", firstRulesInput(rules));
  await goTo(page, "Rules");
  const history = page.getByRole("region", { name: /History of changes/ });

  await page.getByRole("button", { name: "Edit years asked" }).click();
  await page.getByLabel("Skip it when it asks for over a number of years").check();
  await page.getByLabel("Most years a posting may ask for").fill("8");
  await page.getByRole("button", { name: "Save years asked" }).click();
  await expect(page.getByText("Saved as rules version 2.")).toBeVisible();
  await expect(history.getByText("Jobs asking for over 8 years: skip")).toBeVisible();

  await page.getByRole("button", { name: "Edit stack" }).click();
  for (const [name, value] of [
    ["Wanted stacks", "React"],
    ["Refused stacks", "PHP"],
  ] as const) {
    await page.getByRole("textbox", { name }).fill(value);
    await page.getByRole("textbox", { name }).press("Enter");
  }
  await page.getByRole("button", { name: "Save stack" }).click();
  await expect(page.getByText("Saved as rules version 3.")).toBeVisible();
  await expect(history.getByText("“PHP” added to refused stacks")).toBeVisible();

  await page.getByRole("button", { name: "Edit posting language" }).click();
  await page.getByLabel("Only these languages").check();
  const languages = page.getByRole("textbox", { name: "Languages you work in" });
  await languages.fill("Arabic");
  await languages.press("Enter");
  await page.getByRole("button", { name: "Save posting language" }).click();
  await expect(page.getByText("Saved as rules version 4.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Posting language" }).getByText("Arabic (ar)")).toBeVisible();
  await expect(history.getByText("Posting languages changed to ar")).toBeVisible();
});

test("the controls that add a place never cover each other", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await callTool(page, "save_rules", firstRulesInput(rules));
  await goTo(page, "Rules");
  await page.getByRole("button", { name: "Edit places and work modes" }).click();
  const places = page.getByRole("region", { name: "Places and work modes" });
  const controls = {
    country: places.getByRole("textbox", { name: "Country", exact: true }),
    hybrid: places.locator("label").filter({ has: page.getByRole("checkbox", { name: "Hybrid" }) }),
    onSite: places.locator("label").filter({ has: page.getByRole("checkbox", { name: "On-site" }) }),
    add: places.getByRole("button", { name: "Add place" }),
  };
  const boxes = await Promise.all(
    Object.entries(controls).map(async ([name, control]) => {
      const box = await control.boundingBox();
      if (!box) throw new Error(`${name} is not on screen`);
      return { name, ...box };
    }),
  );
  const covered = boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)
      .map((b) => `${a.name} and ${b.name}`),
  );
  expect(covered).toEqual([]);
});
