import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

const bin = new URL("../../apps/api/bin/shukatsu.js", import.meta.url).pathname;

export type App = {
  origin: string;
  home: string;
  /** The link `shukatsu open` would hand the browser: the key in the fragment. */
  launchUrl(to?: string): string;
  key: string;
};

async function waitForRunFile(path: string, child: ChildProcess) {
  for (let i = 0; i < 200; i++) {
    if (child.exitCode !== null) throw new Error(`shukatsu open exited with ${child.exitCode}`);
    if (existsSync(path)) {
      try {
        return JSON.parse(readFileSync(path, "utf8")) as { port: number; key: string; pid: number };
      } catch {
        // Created but not written yet.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("run.json never appeared");
}

/** A real `shukatsu open` in the foreground with a scratch SHUKATSU_HOME, stopped with Ctrl+C after the test. */
export const test = base.extend<{ app: App }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright fixtures take their dependencies as a pattern.
  app: async ({}, use) => {
    const home = mkdtempSync(join(tmpdir(), "shukatsu-e2e-"));
    const child = spawn(process.execPath, [bin, "open"], {
      env: { ...process.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1", SHUKATSU_PORT: "" },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    try {
      const run = await waitForRunFile(join(home, "run.json"), child);
      const origin = `http://127.0.0.1:${run.port}`;
      await use({ origin, home, key: run.key, launchUrl: (to = "today") => `${origin}/#k=${run.key}&to=${to}` });
    } finally {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill("SIGINT");
      await exited;
      expect(existsSync(join(home, "run.json")), `run.json left behind\n${stderr}`).toBe(false);
      rmSync(home, { recursive: true, force: true });
    }
  },
});

export { expect };

/** Opens the app the way the browser does after `shukatsu open`, and waits for the first screen. */
export async function launch(page: Page, app: App, to?: string) {
  await page.goto(app.launchUrl(to));
  await expect(page.locator("main h1")).toBeVisible();
}

/** A first run opens on onboarding; this leaves it the way a person without a CV who picks nothing does. */
export async function skipOnboarding(page: Page) {
  await page.getByRole("button", { name: "I have no CV, skip" }).click();
  await expect(page.locator("main h1")).toHaveText("Choose your job sites");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.locator("main h1")).toHaveText("Set up your AI");
  await page.locator("main").getByRole("link", { name: "Go to Today" }).click();
  await expect(page.locator("main h1")).toHaveText("Today");
}

/** Lets the screen cross-fade and the nav indicator finish, so boxes are measured at rest. */
export async function settle(page: Page) {
  await page.evaluate(() => {
    for (const animation of document.getAnimations())
      if (animation.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) animation.finish();
  });
}

/** Saves a job through the app's own tool door, as the user; `appliedOn` is a day they applied themselves. */
export async function saveJob(page: Page, company: string, url: string, appliedOn?: string) {
  const status = await page.evaluate(
    async ({ company, url, appliedOn }) => {
      const res = await fetch("/api/tools/save_job", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionStorage.getItem("shukatsu.key")}`,
        },
        body: JSON.stringify({
          job: {
            urls: [url],
            employer: { kind: "named", name: company },
            title: "Frontend Engineer",
            place: { kind: "remote", openTo: { kind: "anywhere" } },
            pay: { kind: "not_stated" },
            residency: { kind: "none_stated" },
            postingText: `Frontend Engineer at ${company}. Build the UI.`,
            formQuestions: [],
          },
          as: appliedOn
            ? { kind: "applied_by_user", appliedOn, cvSent: { kind: "not_recorded" } }
            : { kind: "to_apply_later" },
          deadline: { kind: "none" },
        }),
      });
      const body = await res.json();
      return body.result?.kind ?? JSON.stringify(body);
    },
    { company, url, appliedOn },
  );
  expect(status).toBe("saved");
}

/** Opens a screen the way a person does: the nav from 960 px, the Menu below it. */
export async function goTo(page: Page, name: string) {
  const nav = page.getByRole("navigation", { name: "Main" });
  if (name !== "Settings" && (await nav.isVisible())) await nav.getByRole("link", { name, exact: true }).click();
  else if (name === "Settings" && (await nav.isVisible())) await page.getByRole("link", { name: "Settings" }).click();
  else {
    await page.getByText("Menu", { exact: true }).click();
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name, exact: true }).click();
  }
}

/** Calls one tool through the app's own tool door, as the user, and returns its `{ result }` or `{ error }`. */
export async function callTool(page: Page, name: string, input: unknown) {
  return page.evaluate(
    async ({ name, input }) => {
      const res = await fetch(`/api/tools/${name}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${sessionStorage.getItem("shukatsu.key")}`,
        },
        body: JSON.stringify(input),
      });
      return res.json();
    },
    { name, input },
  );
}
