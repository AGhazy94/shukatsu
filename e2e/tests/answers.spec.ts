import { callTool, expect, goTo, launch, skipOnboarding, test } from "./app.ts";

test("saved answers can be replaced and deleted; nothing says a one-off answer is kept", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await goTo(page, "Answers");
  await expect(page.getByRole("heading", { name: "No saved answers yet" })).toBeVisible();
  await expect(page.getByText("are never saved, here or anywhere else")).toBeVisible();

  for (const [question, answer] of [
    ["How many people have you managed directly?", { kind: "number", value: 3 }],
    ["Why do you want to leave your current role?", { kind: "long_text", text: "A larger team to learn from." }],
  ] as const) {
    const saved = await callTool(page, "save_answer", { question, answer, onExisting: { kind: "fail" } });
    expect(saved.result?.kind).toBe("saved");
  }
  await page.reload();
  await expect(page.getByText("2 saved answers")).toBeVisible();

  const managed = page.getByRole("article", { name: "How many people have you managed directly?" });
  await page.getByRole("button", { name: "Replace the answer to How many people have you managed directly?" }).click();
  await page.getByLabel("New answer").fill("5");
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(managed.getByText("5", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Delete the answer to Why do you want to leave your current role?" }).click();
  await expect(page.getByText("Deleted the answer to")).toBeVisible();
  await expect(page.getByText("1 saved answer", { exact: true })).toBeVisible();
});

test("a matched wording sits under its original and a worked-out answer names its quote; each can be removed or changed", async ({
  page,
  app,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  const save = async (input: Record<string, unknown>) => {
    const saved = await callTool(page, "save_answer", { onExisting: { kind: "fail" }, ...input });
    expect(saved.result?.kind).toBe("saved");
    return (saved.result as unknown as { answer: { id: string } }).answer.id;
  };
  const tools = "Which AI tools do you use at work?";
  const wording = "Name the AI tools you use at work";
  const worked = "Have you used an AI coding assistant?";
  const answerId = await save({ question: tools, answer: { kind: "short_text", text: "Claude Code and Codex" } });
  await save({ question: wording, source: { kind: "same_question", answerId } });
  const facts = [{ where: { kind: "answer", answerId }, quote: "Claude Code" }];
  await save({ question: worked, answer: { kind: "yes_no", yes: true }, source: { kind: "from_facts", facts } });
  await goTo(page, "Answers");
  await expect(page.getByText("2 saved answers")).toBeVisible();

  const original = page.getByRole("article", { name: tools });
  await expect(original.getByText(wording)).toBeVisible();
  await expect(original.getByText("Your AI matched this wording")).toBeVisible();
  const derived = page.getByRole("article", { name: worked });
  await expect(derived.getByText("Your AI worked this out from: “Claude Code”")).toBeVisible();

  await page.getByRole("button", { name: `Remove the wording ${wording}` }).click();
  await expect(original.getByText("Removed the wording")).toBeVisible();
  await expect(original.getByText("Your AI matched this wording")).toBeHidden();
  await original.getByRole("button", { name: "Undo" }).click();
  await expect(original.getByText("Your AI matched this wording")).toBeVisible();

  await page.getByRole("button", { name: `Replace the answer to ${worked}` }).click();
  await derived.getByRole("radio", { name: "No" }).check();
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(derived.getByText("No", { exact: true })).toBeVisible();
  await expect(derived.getByText("Your AI worked this out from")).toBeHidden();

  await page.getByRole("button", { name: `Delete the answer to ${tools}` }).click();
  await expect(page.getByText("1 saved answer", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(original.getByText(wording)).toBeVisible();
});
