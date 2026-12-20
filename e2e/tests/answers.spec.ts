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
