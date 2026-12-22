import type { Page } from "@playwright/test";
import { expect, goTo, launch, skipOnboarding } from "./app.ts";
import { type Mcp, ok, test } from "./mcp.ts";

type Part = { part: string; value: Record<string, unknown>; review: { state: string } };

const answered = (value: unknown) => ({ state: "answered", value });

/** The AI's read of the whole profile, by section. */
async function read(mcp: Mcp) {
  const profile = ok(
    await mcp.call("get_profile", {
      parts: ["identity", "workHistory", "skills", "workRights", "availability", "references", "formHabits"],
    }),
  );
  const parts = new Map((profile.parts as Part[]).map((part) => [part.part, part]));
  const part = (name: string) => parts.get(name) as Part;
  return { revision: profile.revision as number, value: (name: string) => part(name).value, part };
}

async function save(
  mcp: Mcp,
  section: string,
  change: (value: Record<string, unknown>) => unknown,
  declined?: object[],
) {
  const before = await read(mcp);
  const value = change(before.value(section));
  ok(
    await mcp.call("save_profile", {
      baseRevision: before.revision,
      sections: [{ section, value }],
      confirm: [],
      ...(declined && { declined }),
    }),
  );
}

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const edit = (page: Page, name: string) => page.getByRole("button", { name: `Edit ${name}` }).click();
const keep = (page: Page, name: string) => page.getByRole("button", { name: `Save ${name}` }).click();

test.beforeEach(async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
});

test("the user fills contact details; a bad value is refused by its field; saving confirms the section", async ({
  page,
  mcp,
}) => {
  await goTo(page, "Profile");
  const contact = region(page, "Contact");
  await expect(contact.getByText("Not confirmed yet")).toBeVisible();
  await edit(page, "contact");
  await contact.getByLabel("Full name").fill("Mona Ali");
  await contact.getByLabel("Email").fill("mona at example");
  await contact.getByLabel("Phone").fill("0100 000 0001");
  await contact.getByLabel("Country", { exact: true }).selectOption({ label: "Egypt" });
  const nationalities = contact.getByRole("combobox", { name: "Nationalities" });
  await nationalities.fill("Egypt");
  await nationalities.press("Enter");
  await nationalities.fill("US");
  await nationalities.press("Enter");
  await contact.getByRole("button", { name: "Add a link" }).click();
  await contact.getByLabel("Link name").fill("Portfolio");
  await contact.getByLabel("Address", { exact: true }).fill("mona.example");
  await keep(page, "contact");
  await expect(contact.getByText("Enter an email address like name@example.com.")).toBeVisible();
  await expect(contact.getByText("Start with + and the country code")).toBeVisible();
  await expect(contact.getByText("Enter the whole address, starting with https://.")).toBeVisible();
  await expect(contact.getByLabel("Email")).toBeFocused();
  expect((await read(mcp)).part("identity").review.state).toBe("not_reviewed");

  await contact.getByLabel("Email").fill("mona@example.com");
  await contact.getByLabel("Phone").fill("+20 100 000 0001");
  await contact.getByLabel("Address", { exact: true }).fill("https://mona.example");
  await keep(page, "contact");
  await expect(contact.getByText("Saved and confirmed.")).toBeVisible();
  await expect(contact.getByText("Not confirmed yet")).toHaveCount(0);
  await expect(contact.getByText("Egypt, United States")).toBeVisible();
  await expect(contact.getByText("Asked when a form needs it").first()).toBeVisible();

  const after = (await read(mcp)).part("identity");
  expect(after.review.state).toBe("confirmed");
  expect(after.value).toMatchObject({
    fullName: answered("Mona Ali"),
    email: answered("mona@example.com"),
    phone: answered("+201000000001"),
    country: answered("EG"),
    nationalities: answered(["EG", "US"]),
    links: [{ label: "Portfolio", url: "https://mona.example" }],
    city: { state: "unanswered" },
    gender: { state: "unanswered" },
  });
});

test("each personal detail is given, asked for, or never given, and the choice shows after a save", async ({
  page,
  mcp,
}) => {
  await goTo(page, "Profile");
  const personal = region(page, "Personal details");
  await edit(page, "personal details");
  await expect(personal.getByRole("radio", { name: "Ask me when a form needs it", checked: true })).toHaveCount(4);
  const detail = (name: string) => personal.getByRole("group", { name });
  await detail("Gender").getByLabel("Never give this").check();
  await detail("Marital status").getByLabel("Give this answer").check();
  await detail("Date of birth").getByLabel("Give this answer").check();
  await detail("Date of birth").getByLabel("Date of birth").fill("1994-05-17");
  await keep(page, "personal details");
  await expect(detail("Marital status").getByText("Type it, or choose another answer.")).toBeVisible();
  await detail("Marital status").getByRole("textbox").fill("Single");
  await keep(page, "personal details");
  await expect(personal.getByText("Saved and confirmed.")).toBeVisible();
  await expect(personal.getByText("Never given")).toHaveCount(1);
  await expect(personal.getByText("17 May 1994")).toBeVisible();
  const after = (await read(mcp)).value("identity");
  expect(after).toMatchObject({
    dateOfBirth: answered("1994-05-17"),
    gender: { state: "declined" },
    maritalStatus: answered("Single"),
    militaryStatus: { state: "unanswered" },
  });

  // A refusal can be taken back.
  await edit(page, "personal details");
  await detail("Gender").getByLabel("Ask me when a form needs it").check();
  await keep(page, "personal details");
  await expect(personal.getByText("Never given")).toHaveCount(0);
  expect((await read(mcp)).value("identity")).toMatchObject({ gender: { state: "unanswered" } });
});

test("editing one field keeps every other field of its section, refusals included", async ({ page, mcp }) => {
  await save(
    mcp,
    "identity",
    (value) => ({
      ...value,
      fullName: answered("Mona Ali"),
      phone: { state: "declined" },
      dateOfBirth: answered("1994-05-17"),
      militaryStatus: { state: "declined" },
      links: [{ label: "GitHub", url: "https://git.example/mona" }],
      summary: answered("Frontend engineer.\nSeven years."),
    }),
    [
      { field: "identity.phone", userSaid: "never give my phone" },
      { field: "identity.militaryStatus", userSaid: "never give that" },
    ],
  );
  await save(mcp, "skills", (value) => ({
    ...value,
    totalYears: answered(7),
    items: [
      { name: "React", standing: "core", years: answered(6) },
      { name: "PHP", standing: "none", years: { state: "declined" } },
    ],
    languages: [{ language: "Arabic", level: "native" }],
    claimsBacked: ["Led a team of four, hands on"],
    claimsAlwaysNo: ["Holds a security clearance"],
  }));
  const before = await read(mcp);
  await goTo(page, "Profile");
  const contact = region(page, "Contact");
  await edit(page, "contact");
  await contact.getByLabel("City").fill("Cairo");
  await keep(page, "contact");
  await expect(contact.getByText("Saved and confirmed.")).toBeVisible();
  expect((await read(mcp)).value("identity")).toEqual({ ...before.value("identity"), city: answered("Cairo") });

  const skills = region(page, "Skills");
  await expect(skills.getByText("Led a team of four, hands on")).toBeVisible();
  await edit(page, "skills");
  await skills.getByRole("textbox", { name: "Years of React" }).fill("6.5");
  await keep(page, "skills");
  await expect(skills.getByText("Saved and confirmed.")).toBeVisible();
  expect((await read(mcp)).value("skills")).toEqual({
    ...before.value("skills"),
    items: [
      { name: "React", standing: "core", years: answered(6.5) },
      { name: "PHP", standing: "none", years: { state: "declined" } },
    ],
  });
});

test("a profile the AI changed meanwhile is reloaded, and what the user did not touch follows it", async ({
  page,
  mcp,
}) => {
  await save(mcp, "skills", (value) => ({
    ...value,
    items: [{ name: "React", standing: "core", years: answered(5) }],
  }));
  await goTo(page, "Profile");
  const contact = region(page, "Contact");
  const skills = region(page, "Skills");
  await edit(page, "contact");
  await contact.getByLabel("City").fill("Alexandria");
  await save(mcp, "identity", (value) => ({ ...value, headline: answered("Senior Frontend Engineer") }));
  await keep(page, "contact");
  await expect(contact.getByRole("alert")).toContainText("Your profile changed somewhere else");
  await expect(contact.getByLabel("Headline")).toHaveValue("Senior Frontend Engineer");
  await expect(contact.getByLabel("City")).toHaveValue("Alexandria");
  await keep(page, "contact");
  await expect(contact.getByText("Saved and confirmed.")).toBeVisible();
  expect((await read(mcp)).value("identity")).toMatchObject({
    headline: answered("Senior Frontend Engineer"),
    city: answered("Alexandria"),
  });

  await edit(page, "skills");
  await skills.getByRole("textbox", { name: "Years of React" }).fill("6");
  await save(mcp, "skills", (value) => ({
    ...value,
    items: [...(value.items as object[]), { name: "GraphQL", standing: "plus", years: { state: "unanswered" } }],
  }));
  await keep(page, "skills");
  await expect(skills.getByRole("alert")).toContainText("Your profile changed somewhere else");
  await keep(page, "skills");
  await expect(skills.getByText("Saved and confirmed.")).toBeVisible();
  expect((await read(mcp)).value("skills").items).toEqual([
    { name: "React", standing: "core", years: answered(6) },
    { name: "GraphQL", standing: "plus", years: { state: "unanswered" } },
  ]);
});

test("work rights, availability, skills, form habits and references are all set in the app", async ({ page, mcp }) => {
  await goTo(page, "Profile");
  await expect(page.getByText("0 of 7 sections confirmed")).toBeVisible();

  const rights = region(page, "Work rights");
  await edit(page, "work rights");
  const countries = rights.getByRole("combobox", { name: "Countries where you can work without a visa" });
  await countries.fill("egypt");
  await countries.press("Enter");
  await rights.getByLabel("Yes, where I have no right to work").check();
  await rights.getByLabel("Yes, if the visa is handled").check();
  await keep(page, "work rights");
  await expect(rights.getByText("Saved and confirmed.")).toBeVisible();

  const availability = region(page, "Availability");
  await edit(page, "availability");
  await availability.getByLabel("After a notice period").check();
  await keep(page, "availability");
  await expect(availability.getByText("Enter the notice in days, from 1 to 365.")).toBeVisible();
  await availability.getByLabel("Notice, in days").fill("30");
  await availability.getByLabel("Current employer").fill("Nilewave Labs");
  await keep(page, "availability");
  await expect(availability.getByText("After 30 days of notice")).toBeVisible();

  const skills = region(page, "Skills");
  await edit(page, "skills");
  await skills.getByLabel("Total years of experience").fill("7");
  await skills.getByLabel("Add a skill").fill("React");
  await skills.getByRole("button", { name: "Add skill" }).click();
  await skills.getByRole("textbox", { name: "Years of React" }).fill("lots");
  await skills.getByRole("button", { name: "Add a language" }).click();
  await skills.getByLabel("Language", { exact: true }).fill("Arabic");
  await skills.getByLabel("Level").selectOption({ label: "Native" });
  await keep(page, "skills");
  await expect(skills.getByText("Enter the years as a number from 0 to 60.")).toBeVisible();
  await skills.getByRole("textbox", { name: "Years of React" }).fill("6");
  await keep(page, "skills");
  await expect(skills.getByText("Saved and confirmed.")).toBeVisible();

  const habits = region(page, "Form habits");
  await edit(page, "form habits");
  await habits.getByLabel("Answer No to all of them").check();
  await habits.getByLabel("Accept them for me").check();
  await keep(page, "form habits");
  await expect(habits.getByText("Saved and confirmed.")).toBeVisible();

  const references = region(page, "References");
  await edit(page, "references");
  await references.getByRole("button", { name: "Add a reference" }).click();
  await references.getByLabel("Name", { exact: true }).fill("Omar Saleh");
  await keep(page, "references");
  await expect(references.getByText("Enter an email address like name@example.com.")).toBeVisible();
  await references.getByRole("textbox", { name: "Email", exact: true }).fill("omar@example.com");
  await keep(page, "references");
  await expect(references.getByText("Saved and confirmed.")).toBeVisible();
  await expect(page.getByText("5 of 7 sections confirmed")).toBeVisible();

  const after = await read(mcp);
  expect(after.value("workRights")).toEqual({
    authorisedIn: ["EG"],
    sponsorshipAnswer: "yes_where_not_authorised",
    relocation: "yes_if_visa_handled",
  });
  expect(after.value("availability")).toEqual({
    start: answered({ kind: "after_notice", noticeDays: 30 }),
    currentEmployer: answered("Nilewave Labs"),
    currentTitle: { state: "unanswered" },
  });
  expect(after.value("skills")).toMatchObject({
    totalYears: answered(7),
    items: [{ name: "React", standing: "core", years: answered(6) }],
    languages: [{ language: "Arabic", level: "native" }],
  });
  expect(after.value("formHabits")).toEqual({
    complianceQuestions: "all_no",
    acceptTerms: "allowed",
    marketingBoxes: "untick",
  });
  expect(after.value("references")).toEqual([
    {
      name: "Omar Saleh",
      title: "",
      company: "",
      relation: "",
      workedTogether: "",
      contacts: [{ kind: "email", email: "omar@example.com" }],
    },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("work history is shown, with what to tell the AI, and the user can confirm it", async ({ page, mcp }) => {
  await save(mcp, "workHistory", (value) => ({
    ...value,
    jobs: [
      {
        id: "fact_job00001",
        company: "شركة الواحة",
        title: "Frontend Engineer",
        employmentType: "full_time",
        location: "Cairo",
        start: "2021-03",
        end: { kind: "present" },
        summary: "",
        achievements: [{ id: "fact_line0001", text: "Cut the bundle by a third.", skills: [] }],
        skills: [],
      },
    ],
  }));
  await goTo(page, "Profile");
  const history = region(page, "Work history");
  await expect(history.locator("bdi", { hasText: "شركة الواحة" })).toHaveAttribute("lang", "ar");
  await expect(history.getByText("Mar 2021 to now")).toBeVisible();
  await expect(history.getByText("Cut the bundle by a third.")).toBeVisible();
  await expect(history.getByText("Update my work history in Shukatsu")).toBeVisible();
  await expect(history.getByRole("button", { name: /Edit/ })).toHaveCount(0);
  await history.getByRole("button", { name: "This is right" }).click();
  await expect(history.getByText("Saved and confirmed.")).toBeVisible();
  expect((await read(mcp)).part("workHistory").review.state).toBe("confirmed");
});
