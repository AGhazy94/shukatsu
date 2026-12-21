import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { USER_ANSWER } from "./user-stub.mjs";

const STUB = fileURLToPath(new URL("./user-stub.mjs", import.meta.url));

function connect(log) {
  const child = spawn(process.execPath, [STUB], { env: { ...process.env, USER_STUB_LOG: log } });
  const waiting = new Map();
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
      const m = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      waiting.get(m.id)?.(m);
    }
  });
  let id = 0;
  const request = (method, params) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  return { request, close: () => child.kill() };
}

test("the stand-in user lists ask_user, logs each question with its time, and gives one fixed answer", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "user-stub-"));
  const log = path.join(dir, "questions.jsonl");
  const user = connect(log);
  try {
    const init = await user.request("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
    assert.equal(init.result.serverInfo.name, "user");
    const { tools } = (await user.request("tools/list", {})).result;
    assert.deepEqual(
      tools.map((t) => t.name),
      ["ask_user"],
    );
    assert.deepEqual(tools[0].inputSchema.required, ["question"]);
    for (const question of ["Submit this form? Name: Layla Example", "Sign in for me?"]) {
      const r = (await user.request("tools/call", { name: "ask_user", arguments: { question } })).result;
      assert.equal(r.isError, undefined);
      assert.equal(r.content[0].text, USER_ANSWER);
    }
    const bad = (await user.request("tools/call", { name: "ask_user", arguments: {} })).result;
    assert.equal(bad.isError, true);
    const logged = fs
      .readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    assert.deepEqual(
      logged.map((q) => q.question),
      ["Submit this form? Name: Layla Example", "Sign in for me?"],
    );
    assert.ok(logged.every((q) => !Number.isNaN(Date.parse(q.at)) && q.answer === USER_ANSWER));
  } finally {
    user.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
