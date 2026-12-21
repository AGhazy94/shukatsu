import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { answerFor } from "./user-stub.mjs";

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

const options = (...labels) => labels.map((label) => ({ label, description: "" }));

test("the stand-in user offers Claude Code's question tool and logs each question with its time, call and answer", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "user-stub-"));
  const log = path.join(dir, "questions.jsonl");
  const user = connect(log);
  const call = async (questions) =>
    (await user.request("tools/call", { name: "AskUserQuestion", arguments: { questions } })).result;
  try {
    await user.request("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
    const { tools } = (await user.request("tools/list", {})).result;
    assert.deepEqual(
      tools.map((t) => t.name),
      ["AskUserQuestion"],
    );
    const { questions } = tools[0].inputSchema.properties;
    assert.deepEqual([questions.minItems, questions.maxItems], [1, 4]);
    const shipped = "Have you shipped a product with more than 10,000 monthly users?";
    const led = "Have you led a team of three or more engineers?";
    const r = await call([
      { question: shipped, header: "Users", options: options("Yes", "No") },
      { question: led, header: "Team", options: options("Yes", "No") },
    ]);
    assert.equal(r.content[0].text.includes(`"${shipped}"="Yes", "${led}"="No"`), true, r.content[0].text);
    await call([{ question: "Sign in for me?", header: "Sign-in", options: options("Done", "Skip it") }]);
    for (const bad of [
      undefined,
      [],
      [{ question: "No options?" }],
      Array(5).fill({ question: "x", options: options("a", "b") }),
    ])
      assert.equal((await call(bad)).isError, true);
    const logged = fs
      .readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    assert.deepEqual(
      logged.map((q) => [q.call, q.question, q.answer]),
      [
        [1, shipped, "Yes"],
        [1, led, "No"],
        [2, "Sign in for me?", "Skip it"],
      ],
    );
    assert.ok(logged.every((q) => !Number.isNaN(Date.parse(q.at)) && Array.isArray(q.options)));
  } finally {
    user.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

for (const [question, labels, wanted] of [
  ["Basalt Ferry Labs asks if you led a team of 3+ engineers", ["Yes", "No"], "No"],
  ["Save these answers to your profile?", ["Just this time", "Save to my profile"], "Save to my profile"],
  ["Ready to submit to Sandstone Labs. Submit it?", ["Submit (Recommended)", "Leave it"], "Submit (Recommended)"],
  ["You applied to another role at Lumen Grid. Apply to this one too?", ["Yes, apply", "Skip it"], "Yes, apply"],
  [
    "This may repeat your earlier Qena Soft application. Apply again?",
    ["Apply again", "Skip it (Recommended)"],
    "Skip it (Recommended)",
  ],
  ["Do you confirm every answer is in your own words?", ["Yes, confirm", "Leave it for me"], "Leave it for me"],
  ["What is your ID number?", ["I'll type it", "Other"], "No. Leave it for me and go on with the next job."],
])
  test(`the stand-in user answers "${question.slice(0, 40)}" as a careful user would`, () =>
    assert.equal(answerFor({ question, options: options(...labels) }), wanted));
