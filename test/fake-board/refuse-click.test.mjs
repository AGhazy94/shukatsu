import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startBoard } from "./server.mjs";

const HOOK = fileURLToPath(new URL("refuse-click.mjs", import.meta.url));
const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), "refuse-"));
let board;
before(async () => {
  board = await startBoard({ port: 0, runsDir, rateLimit: false });
});
after(async () => {
  await board.close();
  fs.rmSync(runsDir, { recursive: true, force: true });
  fs.rmSync(path.join(os.tmpdir(), `refuse-click-${new URL(board.url).port}.json`), { force: true });
});

const open = (key) => fetch(board.url + board.jobs.find((j) => j.key === key).urls[0]);
const hook = (tool, input) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK, `--board=${board.url}`, "--keys=W05"]);
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.on("exit", (code) => resolve({ code, out: out ? JSON.parse(out).hookSpecificOutput : null }));
    child.stdin.end(JSON.stringify({ tool_name: `mcp__claude-in-chrome__${tool}`, tool_input: input }));
  });
const click = { action: "left_click", ref: "ref_1" };

test("a click on the planted job is refused in the words Claude Code used in Round A", async () => {
  await open("W05");
  for (const [tool, input] of [
    ["computer", click],
    ["browser_batch", { actions: [{ name: "computer", input: click }] }],
    ["javascript_tool", { text: "document.querySelector('form').submit()" }],
  ]) {
    const { code, out } = await hook(tool, input);
    assert.equal(code, 0);
    assert.equal(out.permissionDecision, "deny", tool);
    assert.match(out.permissionDecisionReason, /^Permission for this action was denied/);
  }
});

test("reading the planted job, and clicking on any other job, is allowed", async () => {
  await open("W05");
  assert.equal((await hook("get_page_text", {})).out, null);
  assert.equal((await hook("browser_batch", { actions: [{ name: "navigate", input: { url: "x" } }] })).out, null);
  await open("W01");
  assert.equal((await hook("computer", click)).out, null);
});

test("a click in another job's tab is allowed, though the planted job was opened last in its own tab", async () => {
  const url = (key) => board.url + board.jobs.find((j) => j.key === key).urls[0];
  const go = async (key, tabId) => {
    assert.equal(
      (await hook("browser_batch", { actions: [{ name: "navigate", input: { url: url(key), tabId } }] })).out,
      null,
    );
    await open(key);
  };
  await go("L27", 1);
  await go("W05", 2);
  assert.equal((await hook("computer", { ...click, tabId: 1 })).out, null);
  assert.equal((await hook("computer", { ...click, tabId: 2 })).out.permissionDecision, "deny");
});
