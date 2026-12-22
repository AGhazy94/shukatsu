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

test("a company typed and not added is saved with the section, and Cancel drops it", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await callTool(page, "save_rules", firstRulesInput(rules));
  await goTo(page, "Rules");
  const avoid = page.getByRole("region", { name: "Avoid list" });
  const company = avoid.getByLabel("Company", { exact: true });
  await page.getByRole("button", { name: "Edit avoid list" }).click();
  await company.fill("Cedar Analytics");
  await avoid.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Edit avoid list" }).click();
  await expect(company).toHaveValue("");
  await company.fill("Harbor Labs");
  await page.getByRole("button", { name: "Save avoid list" }).click();
  await expect(page.getByText("Saved as rules version 2.")).toBeVisible();
  await expect(avoid.getByRole("cell", { name: "Harbor Labs" })).toBeVisible();
  await expect(avoid.getByText("Cedar Analytics")).toHaveCount(0);
});

test("the controls that add a place never cover each other", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await callTool(page, "save_rules", firstRulesInput(rules));
  await goTo(page, "Rules");
  await page.getByRole("button", { name: "Edit places and work modes" }).click();
  const places = page.getByRole("region", { name: "Places and work modes" });
  const controls = {
    country: places.getByRole("combobox", { name: "Country", exact: true }),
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

test("the user sets the first rules in the app: every real choice is theirs, and one save stores them all", async ({
  page,
  app,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  await goTo(page, "Rules");
  const region = (name: string) => page.getByRole("region", { name, exact: true });
  const save = region("Save").getByRole("button", { name: "Save my rules" });
  const left = region("Save").getByRole("list", { name: "Still to answer" }).getByRole("button");
  await expect(left).toHaveText([
    "Titles",
    "Job types",
    "Places and work modes",
    "Pay floors",
    "Apply mode",
    "Writing",
  ]);
  await expect(save).toBeDisabled();
  // Nothing with a real choice is picked for the user.
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Submit when every rule matches (recommended)" })).toBeVisible();

  await page.getByRole("button", { name: "Keep titles" }).click();
  await expect(region("Titles").getByRole("alert")).toContainText("Add at least one job title.");
  const titles = region("Titles").getByRole("textbox", { name: "Job titles you want" });
  await titles.fill("Frontend Engineer");
  await titles.press("Enter");
  await page.getByRole("button", { name: "Keep titles" }).click();
  await expect(region("Titles").getByRole("list", { name: "Titles" })).toContainText("Frontend Engineer");
  await expect(left).toHaveCount(5);

  await region("Job types").getByLabel("Full-time").check();
  await page.getByRole("button", { name: "Keep job types" }).click();

  const places = region("Places and work modes");
  await page.getByRole("button", { name: "Keep places and work modes" }).click();
  await expect(places.getByRole("alert")).toContainText("Choose whether you want remote jobs.");
  await places.getByLabel("Not wanted").check();
  await places.getByLabel("Skip them").check();
  await page.getByRole("button", { name: "Keep places and work modes" }).click();
  await expect(places.getByRole("alert")).toContainText("Add a country for hybrid or on-site work, or choose remote.");
  // A country typed by name and not added counts too.
  await places.getByRole("combobox", { name: "Country", exact: true }).fill("Egypt");
  await page.getByRole("button", { name: "Keep places and work modes" }).click();
  await expect(places.getByText("Egypt (EG): hybrid")).toBeVisible();

  const pay = region("Pay floors");
  await pay.getByLabel("Currency").fill("egp");
  await pay.getByLabel("Floor", { exact: true }).fill("60000");
  await page.getByRole("button", { name: "Add floor" }).click();
  await page.getByRole("button", { name: "Keep pay floors" }).click();
  await expect(pay.getByRole("alert")).toContainText("Choose what to do with a posting below the floor.");
  await pay.getByLabel("Ask me").check();
  await pay.getByLabel("Leave it blank").check();
  await page.getByRole("button", { name: "Keep pay floors" }).click();

  // The draft is the page's own: another screen and back keeps it, and nothing is stored.
  await goTo(page, "Sites");
  await goTo(page, "Rules");
  await expect(left).toHaveText(["Apply mode", "Writing"]);
  expect((await callTool(page, "get_profile", { parts: ["rules"] })).result.parts[0].rules.state).toBe("not_set");

  await page.getByRole("radio", { name: "Submit when every rule matches (recommended)" }).check();
  await region("Writing").getByRole("group", { name: "Cover letters" }).getByLabel("Always").check();
  await expect(left).toHaveText(["Writing"]);
  await region("Writing").getByRole("group", { name: "Essay answers" }).getByLabel("Never").check();
  await expect(save).toBeEnabled();

  // An open section would be lost without a word, so it holds the save.
  await page.getByRole("button", { name: "Edit avoid list" }).click();
  await expect(save).toBeDisabled();
  const fields = page.getByRole("textbox", { name: "Avoided fields and industries" });
  await fields.fill("casino");
  await page.getByRole("button", { name: "Keep avoid list" }).click();

  await save.click();
  await expect(page.locator("main").getByText("version 1", { exact: true })).toBeVisible();
  await expect(page.locator("main h1")).toBeFocused();
  const stored = (await callTool(page, "get_profile", { parts: ["rules"] })).result.parts[0].rules.rules;
  expect(stored).toMatchObject({
    targets: { titles: [{ name: "Frontend Engineer" }], employmentTypes: ["full_time"], otherRoleAtCompany: "ask" },
    places: {
      remote: { kind: "not_wanted" },
      inPerson: [{ country: "EG", modes: ["hybrid"] }],
      residencyLocked: "block",
    },
    pay: { floors: [{ currency: "EGP", floor: 60000 }], belowFloor: "ask", optionalSalaryFields: "leave_blank" },
    avoid: { fields: [{ text: "casino" }] },
    writing: { coverLetters: "always", essayAnswers: "never" },
    applyMode: "submit_when_rules_match",
  });
  await expect(page.getByRole("region", { name: /History of changes/ }).getByText("First rules saved")).toBeVisible();
});

test("rules the AI saved first are not written over by the app's draft", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await goTo(page, "Rules");
  await expect(page.getByRole("button", { name: "Keep titles" })).toBeVisible();
  await callTool(page, "save_rules", firstRulesInput(rules));
  // Coming back to the window reads the rules again.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByText("version 1", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save my rules" })).toHaveCount(0);
});
