import { readFileSync, writeFileSync } from "node:fs";
import { SYNTHETIC_PROFILES } from "../../packages/shared/src/testing/profiles.ts";
import { expect, goTo, launch, settle, skipOnboarding } from "./app.ts";
import { type Mcp, ok, test } from "./mcp.ts";

const [mona] = SYNTHETIC_PROFILES;
if (!mona) throw new Error("no synthetic profile");
const REWORDED = "Moved checkout jobs to a queue, and failed orders fell to 0.3%.";

/** The profile and a CV draft, written through the AI's MCP door as a round would. */
async function draftCv(mcp: Mcp) {
  const { revision } = ok(await mcp.call("get_profile", { parts: ["identity"] }));
  ok(
    await mcp.call("save_profile", {
      baseRevision: revision,
      sections: [
        { section: "identity", value: mona?.facts.identity },
        { section: "workHistory", value: mona?.facts.workHistory },
        { section: "skills", value: mona?.facts.skills },
      ],
      confirm: [],
    }),
  );
  const [first, ...rest] = mona?.selection.facts ?? [];
  return mcp.call("make_cv", {
    targetTitle: mona?.targetTitle,
    language: mona?.language,
    selection: {
      ...mona?.selection,
      facts: [{ factId: first?.factId, wording: { kind: "reworded", text: REWORDED } }, ...rest],
    },
  });
}

const PDF = readFileSync(new URL("../../apps/api/test/fixtures/cv/one-column.pdf", import.meta.url));

/** Keeps a résumé file as the user's AI does; a trailing PDF comment makes each file's bytes its own. */
async function keepResume(mcp: Mcp, path: string, label: string, titles: string[], makeDefault = false) {
  writeFileSync(path, Buffer.concat([PDF, Buffer.from(`\n% ${label}\n`)]));
  ok(await mcp.call("read_cv", { path, userSaid: path, keep: { kind: "as_resume_file", label, makeDefault, titles } }));
}

test("every uploaded résumé shows the job titles it is sent for", async ({ page, app, mcp }, info) => {
  await launch(page, app);
  await skipOnboarding(page);
  const long = `Mona-Ali-${"Machine-Learning-and-Data-Platform-".repeat(4)}2026.pdf`;
  await keepResume(mcp, info.outputPath("Mona-Ali-Frontend.pdf"), "Frontend", ["Frontend", "React"], true);
  await keepResume(mcp, info.outputPath("Mona-Ali-AI.pdf"), "AI", ["AI", "LLM"]);
  await keepResume(mcp, info.outputPath(long), "السيرة الذاتية", ["مهندس بيانات", "AI"]);
  await keepResume(mcp, info.outputPath("Mona-Ali-Old.pdf"), "Old", []);
  await goTo(page, "CVs");

  const files = page.getByRole("region", { name: "Résumé files" });
  await expect(files.getByRole("article")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "No CVs yet" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Variants" })).toHaveCount(0);

  const words = (label: string) =>
    files.getByRole("article", { name: label, exact: true }).getByRole("list").getByRole("listitem");
  const front = files.getByRole("article", { name: "Frontend", exact: true });
  await expect(front.getByText("Mona-Ali-Frontend.pdf")).toBeVisible();
  await expect(words("Frontend")).toHaveText(["Frontend", "React"]);
  await expect(front.getByText("Default, also sent when no title matches")).toBeVisible();
  await expect(files.getByText(/^Default/)).toHaveCount(1);
  await expect(words("AI")).toHaveText(["LLM"]);

  // Two files hold "AI": only the one a round would send, the newer, lists it.
  const arabic = files.getByRole("article", { name: "السيرة الذاتية" });
  await expect(words("السيرة الذاتية")).toHaveText(["مهندس بيانات", "AI"]);
  await expect(
    files.getByRole("article", { name: "AI", exact: true }).getByText("“AI” jobs get the résumé"),
  ).toBeVisible();
  await expect(arabic.locator("bdi", { hasText: "السيرة الذاتية" })).toHaveAttribute("lang", "ar");
  await expect(arabic.getByText(long)).toBeVisible();

  const old = files.getByRole("article", { name: "Old" });
  await expect(old.getByText("Never sent")).toBeVisible();
  await expect(old.getByText("No title words are linked to it, and it is not the default.")).toBeVisible();
  await expect(files.getByText("To change which titles a résumé is sent for, tell your AI")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await settle(page);
  await page.screenshot({ path: info.outputPath("cvs-files.png"), fullPage: true });
});

test("with no default, the CVs screen says a title that matches nothing gets no résumé", async ({
  page,
  app,
  mcp,
}, info) => {
  await launch(page, app);
  await skipOnboarding(page);
  await keepResume(mcp, info.outputPath("Mona-Ali-AI.pdf"), "AI", ["AI"]);
  await goTo(page, "CVs");
  await expect(page.getByText("No résumé is the default", { exact: false })).toBeVisible();
});

test("a CV draft shows its facts and its PDF, and only the app approves it", async ({ page, app, mcp }, info) => {
  await launch(page, app);
  await skipOnboarding(page);
  await goTo(page, "CVs");
  await expect(page.getByRole("heading", { name: "No CVs yet" })).toBeVisible();

  const drafted = await draftCv(mcp);
  test.skip(drafted.error?.code === "chrome_not_found", "make_cv prints with Chrome, which this machine lacks");
  const cv = ok(drafted).cv as { id: string };

  // open_app's `cv` view lands on this CV with its facts open.
  await launch(page, app, `cv:${cv.id}`);
  await expect(page).toHaveURL(new RegExp(`/cvs\\?cv=${cv.id}$`));
  const row = page.getByRole("article", { name: mona.targetTitle });
  await expect(row.getByText("Draft, waiting for your review")).toBeVisible();
  await expect(row.getByText(`Prints ${mona.selection.facts.length} facts from your profile`)).toBeVisible();
  await expect(row.getByText(REWORDED)).toBeVisible();
  await expect(row.getByText("Reworded by your AI. Your profile says:")).toBeVisible();
  await expect(row.getByText("Led a team of four engineers.")).toBeVisible();
  await expect(row.getByText("Profile · work history").first()).toBeVisible();
  await settle(page);
  await page.screenshot({ path: info.outputPath("cvs-draft.png"), fullPage: true });

  // The PDF route needs the key in a header, so a plain link (no header) is refused.
  expect(await page.evaluate(async (id) => (await fetch(`/api/cvs/${id}/pdf`)).status, cv.id)).toBe(401);

  await row.getByRole("button", { name: "Preview" }).click();
  const dialog = page.getByRole("dialog", { name: `Preview · ${mona.targetTitle}` });
  const frame = dialog.locator("iframe");
  await expect(frame).toHaveAttribute("src", /^blob:/);
  const head = await frame.evaluate(async (f: HTMLIFrameElement) => (await (await fetch(f.src)).text()).slice(0, 5));
  expect(head).toBe("%PDF-");
  await settle(page);
  await page.screenshot({ path: info.outputPath("cvs-preview.png") });

  await dialog.getByRole("button", { name: "Approve" }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByText("Approved", { exact: true })).toBeVisible();
  await expect(row.getByText("your AI can now send it with applications")).toBeVisible();
  await expect(row.getByRole("button", { name: "Approve" })).toHaveCount(0);
  const after = ok(await mcp.call("get_profile", { parts: ["cvVariants"] }));
  const variants = (after.parts as { part: string; cvVariants?: { review: { state: string } }[] }[]).find(
    (p) => p.part === "cvVariants",
  )?.cvVariants;
  expect(variants?.map((v) => v.review.state)).toEqual(["approved"]);
  await page.screenshot({ path: info.outputPath("cvs-approved.png"), fullPage: true });
});

test("the CVs screen says so when it cannot load", async ({ page, app }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await page.route("**/api/tools/get_profile", (route) => route.fulfill({ status: 500, body: "" }));
  await goTo(page, "CVs");
  await expect(page.getByText("Your CVs could not be loaded. Reload the page to try again.")).toBeVisible();
});
