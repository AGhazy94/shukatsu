import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

const text = readFileSync(new URL("../../packages/shared/playbooks/search.md", import.meta.url), "utf8");
const [gapScript = "", cardsScript = ""] = [...text.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
// Chrome's page-script tool allows `await` at the top level; Playwright's `evaluate` does not.
const run = (script: string) => `(async () => { return ${script.trim()} })()`;
const gap = (seconds: number) => run(gapScript.replace("GAP", String(seconds)));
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

test("the gap counts from when the page was opened, and a second still passes when it is over", async ({ page }) => {
  const opened = Date.now();
  await page.goto(`${host}/ready`);
  await page.waitForTimeout(1000);
  await page.evaluate(gap(3));
  expect(Date.now() - opened).toBeGreaterThan(2800);
  expect(Date.now() - opened).toBeLessThan(4500);
  const { ms } = await timed(() => page.evaluate(gap(3)));
  expect(ms).toBeGreaterThan(900);
  expect(ms).toBeLessThan(1600);
});

test("results loaded in place start a new gap", async ({ page }) => {
  await page.goto(`${host}/ready`);
  await page.waitForTimeout(1500);
  await page.evaluate("window.lastLoad = Date.now()");
  expect((await timed(() => page.evaluate(gap(1)))).ms).toBeGreaterThan(800);
});
