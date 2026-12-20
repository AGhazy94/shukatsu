import { callTool, expect, goTo, launch, settle, skipOnboarding } from "./app.ts";
import { FIRST_RULES, ok, test } from "./mcp.ts";

test("writing permissions and the letter limit are saved as a new rules version", async ({ page, app, mcp }, info) => {
  ok(await mcp.call("save_rules", FIRST_RULES));
  await launch(page, app);
  await expect(page.locator("main h1")).toHaveText("Today");
  await settle(page);
  await goTo(page, "Settings");
  const letters = page.getByRole("group", { name: "Cover letters" });
  await letters.getByRole("radio", { name: "Never" }).click();
  await expect(page.getByText("Saved as rules version 2.")).toBeVisible();

  const limit = page.getByLabel("Longest cover letter, in words");
  await limit.fill("20");
  await page.getByRole("button", { name: "Save limit" }).click();
  await expect(page.getByText("Enter a whole number from 50 to 500.")).toBeVisible();
  await limit.fill("60");
  await page.getByRole("button", { name: "Save limit" }).click();
  await expect(page.getByText("Saved as rules version 3.")).toBeVisible();

  const rules = ok(await mcp.call("get_profile", { parts: ["rules"] }));
  const part = (rules.parts as { part: string; rules?: { rules: { writing: unknown } } }[]).find(
    (p) => p.part === "rules",
  );
  expect(part?.rules?.rules.writing).toEqual({
    coverLetters: "never",
    essayAnswers: "ask_each_time",
    maxLetterWords: 60,
  });
  await settle(page);
  await page.screenshot({ path: info.outputPath("settings-writing.png"), fullPage: true });
});

test("editing a saved answer marks each phrase the writing check flags, and saves once it passes", async ({
  page,
  app,
}, info) => {
  await launch(page, app);
  await skipOnboarding(page);
  const question = "Why do you want this job?";
  const saved = await callTool(page, "save_answer", {
    question,
    answer: { kind: "long_text", text: "Your team runs the payments API I used at Delta." },
    onExisting: { kind: "fail" },
  });
  expect(saved.result?.kind).toBe("saved");
  await goTo(page, "Answers");

  await page.getByRole("button", { name: `Replace the answer to ${question}` }).click();
  const field = page.getByLabel("New answer");
  await field.fill("I leveraged Redis to cut response times!");
  const status = page.getByRole("status").filter({ hasText: "of 99 words" });
  await expect(status).toHaveText(/7 of 99 words · 2 phrases to rewrite/);
  await expect(page.getByText("Inflated verb", { exact: true })).toBeVisible();
  await expect(page.getByText("Exclamation mark", { exact: true })).toBeVisible();
  await expect(page.locator(".decoration-wavy", { hasText: "leveraged" })).toBeVisible();
  await settle(page);
  await page.screenshot({ path: info.outputPath("answers-marks.png"), fullPage: true });

  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(page.getByText("Rewrite what is marked below first.")).toBeVisible();

  await field.fill("I used Redis to cut response times.");
  await expect(status).toHaveText("7 of 99 words");
  await expect(page.getByText("Inflated verb", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(
    page.getByRole("article", { name: question }).getByText("I used Redis to cut response times."),
  ).toBeVisible();
});
