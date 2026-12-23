// node site/test/browser.mjs [url]: tests the site in Chromium, built here or at the url. AXE=<axe.min.js> adds axe.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSite } from "../build.ts";
import { BASE } from "../facts.ts";
import { serve } from "./serve.mjs";

const { chromium } = createRequire(new URL("../../e2e/package.json", import.meta.url))("@playwright/test");
const WIDTHS = [320, 375, 768, 1024, 1440];
const DESKTOP = { width: 1440, height: 900 };

let failures = 0;
async function check(name, run) {
  const started = performance.now();
  const problems = await run().catch((error) => [error.message.split("\n")[0]]);
  const unique = [...new Set(problems)];
  if (unique.length) failures++;
  const took = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`${unique.length ? "FAIL" : "PASS"} ${name} (${took} s)${unique.map((p) => `\n     ${p}`).join("")}`);
}

const given = process.argv[2];
const folder = given ? null : mkdtempSync(join(tmpdir(), "shukatsu-site-"));
if (folder) await buildSite(folder);
const server = folder ? await serve(folder, BASE) : null;
const base = server?.url ?? new URL(given.endsWith("/") ? given : `${given}/`).href;
const origin = new URL(base).origin;
const missing = `${base}no-such/page/`;
const browser = await chromium.launch();

const short = (url) => url.replace(base, "/") || "/";
const noise = [];
async function open(options = {}) {
  const context = await browser.newContext({ viewport: DESKTOP, reducedMotion: "reduce", ...options });
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  const note = (what) => noise.push(`${short(page.url())}: ${what}`);
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (/^https?:$/.test(url.protocol) && url.origin !== origin) note(`asks another site for ${url.href}`);
  });
  context.on("requestfailed", (request) => {
    const why = request.failure()?.errorText;
    // Going to the next page aborts what the last one was still loading.
    if (why !== "net::ERR_ABORTED") note(`${request.url()} failed: ${why}`);
  });
  context.on("response", (response) => {
    if (response.status() >= 400 && response.url() !== missing) note(`${response.status()} for ${response.url()}`);
  });
  page.on("pageerror", (error) => note(`throws ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && message.location().url.replace(/#.*/, "") !== missing)
      note(`console error: ${message.text()}`);
  });
  return { context, page };
}

const sitemap = await fetch(`${base}sitemap.xml`).then((r) => r.text());
const paths = [...sitemap.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(([, url]) =>
  new URL(url).pathname.replace(BASE, ""),
);
const pages = [...paths.map((path) => base + path), missing];

const inEveryPage = (page, run) => async () => {
  const problems = [];
  for (const url of pages) {
    await page.goto(url);
    problems.push(...(await run(url)).map((problem) => `${short(url)}: ${problem}`));
  }
  return problems;
};

/** Presses Tab, or Shift+Tab when the element is behind, until the element has focus. */
async function tabTo(page, selector) {
  const target = page.locator(selector).first();
  for (let i = 0; i < 150; i++) {
    const way = await target.evaluate((el) => {
      if (el === document.activeElement) return "there";
      const behind = document.activeElement.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING;
      return behind ? "Shift+Tab" : "Tab";
    });
    if (way === "there") return;
    await page.keyboard.press(way);
  }
  throw new Error(`the keyboard does not reach ${selector}`);
}

const desk = await open();
const { page } = desk;

await check(`${pages.length} pages answer, with no cookies`, async () => {
  const problems = paths.length ? [] : ["sitemap.xml lists no pages"];
  for (const url of pages) {
    const status = (await page.goto(url))?.status();
    const right = url === missing ? 404 : 200;
    if (status !== right) problems.push(`${short(url)}: status ${status}, not ${right}`);
    if ((await page.locator("h1").count()) !== 1) problems.push(`${short(url)}: does not have one h1`);
    // Lazy pictures load only when they come near the screen.
    for (const image of await page.locator("img").all()) {
      await image.scrollIntoViewIfNeeded();
      const drawn = await image.evaluate((el) =>
        el.decode().then(
          () => el.naturalWidth > 0,
          () => false,
        ),
      );
      if (!drawn) problems.push(`${short(url)}: the picture ${await image.getAttribute("src")} does not show`);
    }
    const cookies = await desk.context.cookies();
    if (cookies.length) problems.push(`${short(url)}: sets ${cookies.map((c) => c.name)}`);
  }
  return problems;
});

let outside = 0;
await check("every link and anchor inside the site works", async () => {
  const links = new Map();
  for (const url of pages) {
    await page.goto(url);
    for (const href of await page.locator("a[href]").evaluateAll((all) => all.map((a) => a.href)))
      if (!links.has(href)) links.set(href, short(url));
  }
  const problems = [];
  outside = [...links.keys()].filter((href) => new URL(href).origin !== origin).length;
  for (const [href, from] of links) {
    const { origin: site, hash } = new URL(href);
    if (site !== origin) continue;
    if (!hash) {
      const status = (await desk.context.request.get(href)).status();
      if (status !== 200) problems.push(`${from}: ${short(href)} answers ${status}`);
      continue;
    }
    // A fresh load, so the browser itself has to find the anchor.
    await page.goto("about:blank");
    await page.goto(href);
    const seen = await page.evaluate(
      (id) => {
        const box = document.getElementById(id)?.getBoundingClientRect();
        return box ? box.top < innerHeight && box.bottom > 0 : null;
      },
      decodeURIComponent(hash.slice(1)),
    );
    if (seen === null) problems.push(`${from}: ${short(href)} has no such anchor`);
    else if (!seen) problems.push(`${from}: ${short(href)} does not scroll to its anchor`);
  }
  return problems;
});

await desk.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
await check(
  "every copy button copies its command and says so",
  inEveryPage(page, async (url) => {
    const problems = [];
    const source = await (await desk.context.request.get(url)).text();
    const commands = await page.evaluate(
      (html) =>
        [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("pre.cmd")].map((pre) =>
          pre.textContent.trim(),
        ),
      source,
    );
    const buttons = page.locator(".copy");
    if ((await buttons.count()) !== commands.length)
      problems.push(`${commands.length} commands, ${await buttons.count()} copy buttons`);
    for (const [i, command] of commands.entries()) {
      const button = buttons.nth(i);
      const tab = await button.evaluate((el) => {
        document.getElementById("spoken").textContent = "";
        return el.closest("[role=tabpanel]")?.getAttribute("aria-labelledby");
      });
      if (tab) await page.locator(`[id="${tab}"]`).click();
      await page.evaluate(() => navigator.clipboard.writeText("nothing copied"));
      await button.click();
      const spoken = await page
        .waitForFunction(() => document.getElementById("spoken").textContent, null, { timeout: 2000 })
        .then((handle) => handle.jsonValue())
        .catch(() => "nothing");
      if (!/^Copied/.test(spoken)) problems.push(`copying "${command.split("\n")[0]}" announces "${spoken}"`);
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      if (copied !== command) problems.push(`the button for "${command}" copies "${copied}"`);
    }
    return problems;
  }),
);

await check("the home page shows every client's commands at once", async () => {
  await page.goto(base);
  const text = await page.locator("#install").innerText();
  return ["claude plugin install", "codex plugin add", "download the extension", "mcpServers"]
    .filter((words) => !text.includes(words))
    .map((words) => `the install section does not show "${words}"`);
});

await check("the gate demo works by keyboard", async () => {
  const problems = [];
  await page.goto(base);
  const answer = page.locator("[data-stamp]");
  const reason = page.locator("[data-reason]");
  const recorded = await reason.textContent();
  const expect = async (kind, after, words) => {
    const right = await page
      .waitForFunction(
        ([kind, words]) =>
          document.querySelector("[data-stamp]").dataset.kind === kind &&
          document.querySelector("[data-reason]").textContent.includes(words),
        [kind, words],
        { timeout: 3000 },
      )
      .then(() => true)
      .catch(() => false);
    if (!right)
      problems.push(
        `${after}: expected ${kind} with "${words}", got ${await answer.getAttribute("data-kind")}, "${await reason.textContent()}"`,
      );
  };
  const press = async (selector) => {
    await tabTo(page, selector);
    await page.keyboard.press("Enter");
  };
  const remove = (word) => press(`[data-words] button[aria-label*="${word}"]`);

  await press('[data-pick="blocked-avoid-list"]');
  await page.waitForFunction(() => performance.getEntriesByName(new URL("gate.js", location.href).href).length);
  await expect("blocked", "the casino job", "gambling");
  if ((await reason.textContent()) !== recorded)
    problems.push(`the page is served with "${recorded}", the demo answers "${await reason.textContent()}"`);
  await remove("gambling");
  await expect("blocked", 'without "gambling"', "casino");
  await remove("casino");
  await expect("claimed", 'without "gambling" and "casino"', "Claimed.");
  if (await page.evaluate(() => document.activeElement === document.body))
    problems.push("taking a word off the list loses the focus");
  await press("[data-reset]");
  await expect("blocked", "after reset", "gambling");
  if ((await page.locator("[data-words] li").count()) !== 3) problems.push("reset does not bring the words back");

  await press('[data-pick="blocked-pay"]');
  await expect("blocked", "the low pay job", "2,400");
  await tabTo(page, "[data-floor]");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("2000");
  await expect("claimed", "with a floor of 2000", "Claimed.");
  await press("[data-reset]");
  await expect("blocked", "the low pay job after reset", "2,400");
  if ((await page.locator("[data-floor]").inputValue()) !== "3500")
    problems.push("reset does not bring the floor back");
  if (await page.locator("[data-reset]").isVisible()) problems.push("the reset button stays after a reset");
  return problems;
});

await check(
  "keyboard focus is always visible",
  inEveryPage(page, async () => {
    const problems = [];
    const stops = new Set();
    for (let i = 0; i < 200; i++) {
      await page.keyboard.press("Tab");
      const stop = await page.evaluate(() => {
        const el = document.activeElement;
        if (el === document.body) return null;
        window.stops ??= [];
        if (window.stops.includes(el)) return null;
        window.stops.push(el);
        const rgb = (colour) => (colour.match(/[\d.]+/g) ?? []).map(Number);
        const light = (colour) => {
          const [r, g, b] = rgb(colour).map((c) =>
            c / 255 <= 0.04045 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4,
          );
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        let around = el.parentElement;
        while (around.parentElement && rgb(getComputedStyle(around).backgroundColor)[3] === 0)
          around = around.parentElement;
        const style = getComputedStyle(el);
        const [low, high] = [light(style.outlineColor), light(getComputedStyle(around).backgroundColor)].sort(
          (a, b) => a - b,
        );
        const box = el.getBoundingClientRect();
        return {
          name: el.getAttribute("aria-label") ?? (el.textContent.trim().slice(0, 40) || el.id),
          ring: style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2,
          contrast: (high + 0.05) / (low + 0.05),
          onScreen: box.width > 1 && box.height > 1 && box.bottom > 0 && box.top < innerHeight && box.right > 0,
        };
      });
      if (!stop) break;
      stops.add(stop.name);
      if (!stop.ring) problems.push(`"${stop.name}" has no focus ring`);
      else if (stop.contrast < 3) problems.push(`"${stop.name}" has a focus ring at ${stop.contrast.toFixed(1)}:1`);
      if (!stop.onScreen) problems.push(`"${stop.name}" takes the focus out of sight`);
    }
    if (stops.size < 5) problems.push(`Tab reaches only ${stops.size} parts`);
    return problems;
  }),
);

await check(
  "reduced motion runs no animation",
  inEveryPage(page, async (url) => {
    const moving = () =>
      page.evaluate(() => {
        const names = document
          .getAnimations()
          .filter((animation) => animation.playState !== "finished")
          .map((animation) => `${animation.animationName ?? animation.transitionProperty} runs`);
        if (getComputedStyle(document.documentElement).scrollBehavior !== "auto") names.push("scrolling is smooth");
        return names;
      });
    const problems = await moving();
    if (url === base) {
      await page.locator('[data-pick="claimed-remote"]').click();
      await page.locator('[data-stamp][data-kind="claimed"]').first().waitFor();
      problems.push(...(await moving()));
    }
    return problems;
  }),
);

const plain = await open({ javaScriptEnabled: false });
await check(
  "without JavaScript everything to read is there",
  inEveryPage(plain.page, (url) =>
    plain.page.evaluate((home) => {
      const problems = [];
      const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const name = (el) => `${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 50)}"`;
      const reading = "h1,h2,h3,h4,p,li,dt,dd,pre,td,th,figcaption,.client,.nojs-only";
      for (const el of document.querySelectorAll(reading)) {
        const folded = el.closest("details:not([open])");
        if (el.closest(".js-only") || el.id === "spoken" || (folded && !el.closest("summary"))) continue;
        if (!seen(el)) problems.push(`${name(el)} is hidden`);
      }
      for (const el of document.querySelectorAll(".js-only"))
        if (seen(el)) problems.push(`${name(el)} shows, but needs JavaScript`);
      if (home && document.querySelectorAll(".client pre.cmd").length < 3) problems.push("has no commands per client");
      return problems;
    }, url === base),
  ),
);

await check(`no sideways scroll at ${WIDTHS.join(", ")} px`, async () => {
  const problems = [];
  for (const [mode, at] of [
    ["", page],
    [" without JavaScript", plain.page],
  ])
    for (const url of pages) {
      await at.goto(url);
      for (const width of WIDTHS) {
        await at.setViewportSize({ width, height: 800 });
        const wide = await at.evaluate(() => {
          const root = document.documentElement;
          const cut = [root, document.body].some((el) => /hidden|clip/.test(getComputedStyle(el).overflowX));
          return cut ? "the page cuts off what does not fit" : root.scrollWidth - root.clientWidth;
        });
        if (wide) problems.push(`${short(url)}${mode}: at ${width} px, ${wide > 0 ? `${wide} px too wide` : wide}`);
      }
    }
  await page.setViewportSize(DESKTOP);
  return problems;
});

if (process.env.AXE) {
  const axe = readFileSync(process.env.AXE, "utf8");
  for (const colorScheme of ["light", "dark"]) {
    const { context, page } = await open({ colorScheme });
    await check(
      `axe finds nothing in ${colorScheme}`,
      inEveryPage(page, async () => {
        const problems = [];
        await page.evaluate(axe);
        for (const width of [375, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          const found = await page.evaluate(async () => {
            const { violations } = await window.axe.run();
            return violations.map((v) => `${v.id} x${v.nodes.length}, first at ${v.nodes[0].target}`);
          });
          problems.push(...found.map((violation) => `at ${width} px, ${violation}`));
        }
        return problems;
      }),
    );
    await context.close();
  }
}

await check("no console errors, failed requests or requests to other sites", async () => noise);

await browser.close();
server?.close();
if (folder) rmSync(folder, { recursive: true, force: true });
console.log(
  `${failures ? `${failures} failed` : "All passed"} at ${base}. ${outside} links to other sites were not opened.`,
);
process.exitCode = failures ? 1 : 0;
