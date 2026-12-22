import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const playbook = readFileSync(new URL("../../packages/shared/playbooks/round.md", import.meta.url), "utf8");
const board: string = new URL("../../test/fake-board/server.mjs", import.meta.url).href;

// The board imitates desktop LinkedIn.
test.use({ viewport: { width: 1440, height: 900 } });

test("the round playbook's script turns a file-picker button into an input an upload tool can reach", async ({
  page,
}) => {
  const { startBoard } = await import(board);
  const running = await startBoard({ port: 0 });
  try {
    const { jobs } = await (await fetch(`${running.url}/_board/truth`)).json();
    const job = jobs.find(
      (j: { site: string; applyMode: string; expect: string; traps: string[] }) =>
        j.site === "linkedin" && j.applyMode === "easy" && j.expect === "apply" && !j.traps.length,
    );
    await page.goto(running.url + job.urls[0]);
    await page.waitForTimeout(1600);
    await page.getByRole("button", { name: "Easy Apply" }).click();
    await page.getByLabel("Email address*").selectOption({ index: 1 });
    await page.getByLabel("Mobile phone number*").fill("100 000 0000");
    await page.getByRole("button", { name: "Continue to next step" }).click();

    const script = playbook.match(/```js\n([\s\S]*?)```/)?.[1];
    expect(script, "round.md holds the script").toBeTruthy();
    const held = page.getByLabel("Held file input");
    const pickers: unknown[] = [];
    page.on("filechooser", (chooser) => pickers.push(chooser));
    for (const [button, name] of [
      ["Upload resume", "cv.pdf"],
      ["Upload cover letter", "letter.pdf"],
    ] as const) {
      await expect(page.locator("input[type=file]")).toHaveCount(0);
      await page.evaluate(script as string);
      await page.getByRole("button", { name: button }).click();
      await expect(held).toBeVisible();
      await held.setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
      await expect(page.getByRole("dialog")).toContainText(name);
    }
    expect(pickers).toEqual([]);

    // The script holds one click only, then the page is as it was.
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload cover letter" }).click();
    await chooser;
  } finally {
    await running.close();
  }
});

test("the script reaches an input a site keeps inside a closed component", async ({ page }) => {
  await page.setContent(`<file-drop style="display:inline-block"></file-drop><p id="got"></p><script>
    customElements.define("file-drop", class extends HTMLElement {
      connectedCallback() {
        const root = this.attachShadow({ mode: "closed" });
        root.innerHTML = '<button type="button">Choose a file</button><input type="file" style="display:none">';
        const input = root.querySelector("input");
        root.querySelector("button").addEventListener("click", () => input.click());
        input.addEventListener("change", () => (document.getElementById("got").textContent = input.files[0].name));
      }
    });
  </script>`);
  await page.evaluate(playbook.match(/```js\n([\s\S]*?)```/)?.[1] as string);
  // No locator sees into a closed component, so click where it is drawn.
  await page.locator("file-drop").click();
  await page.getByLabel("Held file input").setInputFiles({
    name: "cv.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4"),
  });
  await expect(page.locator("#got")).toHaveText("cv.pdf");
  await expect(page.getByLabel("Held file input")).toHaveCount(0);
});
