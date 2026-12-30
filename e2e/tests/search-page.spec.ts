import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

const scripts = (playbook: string) =>
  [
    ...readFileSync(new URL(`../../packages/shared/playbooks/${playbook}.md`, import.meta.url), "utf8").matchAll(
      /```js\n([\s\S]*?)```/g,
    ),
  ].map((m) => m[1]);
const [resultPageScript = "", cardsScript = ""] = scripts("search");
const [jobPageScript = ""] = scripts("round");
// Chrome's page-script tool allows `await` at the top level; Playwright's `evaluate` does not.
const run = (script: string) => `(async () => { return ${script.trim()} })()`;
const cards = run(cardsScript.replace("CARDS", "li.card"));

let server: Server;
let host: string;
const page = (script: string) => `<!doctype html><ul id="list"></ul><script>${script}</script>`;
const add = (n: number) =>
  `for (let i = 0; i < ${n}; i++) list.insertAdjacentHTML("beforeend", '<li class="card">job</li>');`;
const pages: Record<string, string> = {
  "/ready": page(add(3)),
  "/late": page(`setTimeout(() => { ${add(2)} }, 700); setTimeout(() => { ${add(3)} }, 1000);`),
  "/none": page("document.body.append('No jobs match')"),
};

test.beforeAll(async () => {
  server = createServer((req, res) => res.setHeader("content-type", "text/html").end(pages[req.url ?? ""] ?? ""));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => server.close());

const timed = async (work: () => Promise<unknown>) => {
  const from = Date.now();
  const value = await work();
  return { value, ms: Date.now() - from };
};

test("cards already on the page are read at once", async ({ page }) => {
  await page.goto(`${host}/ready`);
  const { value, ms } = await timed(() => page.evaluate(cards));
  expect(value).toBe(3);
  expect(ms).toBeLessThan(1500);
});

test("cards that arrive late and in parts are all counted", async ({ page }) => {
  await page.goto(`${host}/late`);
  expect(await page.evaluate(cards)).toBe(5);
});

test("a page with no cards answers 0 after a short wait", async ({ page }) => {
  await page.goto(`${host}/none`);
  const { value, ms } = await timed(() => page.evaluate(cards));
  expect(value).toBe(0);
  expect(ms).toBeGreaterThan(3000);
  expect(ms).toBeLessThan(6000);
});

/** Every wait lies between 1 and 3 seconds, and no two are the same. */
const expectRandom = (waits: number[]) => {
  for (const ms of waits) {
    expect(ms).toBeGreaterThan(990);
    expect(ms).toBeLessThan(3400);
  }
  expect(Math.max(...waits) - Math.min(...waits)).toBeGreaterThan(20);
};

const gap = (seconds: number) => run(resultPageScript.replace("GAP", String(seconds)));

for (const [what, script] of [
  ["a result page on a site with no gap", gap(0)],
  ["a job page or a form", run(jobPageScript)],
])
  test(`${what} waits a random 1 to 3 seconds`, async ({ page }) => {
    await page.goto(`${host}/ready`);
    const waits = await Promise.all([1, 2, 3, 4, 5].map(() => timed(() => page.evaluate(script))));
    expectRandom(waits.map((w) => w.ms));
  });

test("a gap counts from when the last page opened, with the random wait on top", async ({ page }) => {
  const opened = Date.now();
  await page.goto(`${host}/ready`);
  await page.waitForTimeout(1500);
  await page.evaluate(gap(4));
  expect(Date.now() - opened).toBeGreaterThan(4900);
  expect(Date.now() - opened).toBeLessThan(8000);
});
