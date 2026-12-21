#!/usr/bin/env node
// A stand-in user for a `claude --print` round: one MCP tool, ask_user, that logs each question and gives one fixed answer.
//   USER_STUB_LOG=<file.jsonl> node test/fake-board/user-stub.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const USER_ANSWER = [
  "If you are asking to submit a form and you listed the answers you will send: yes, submit it.",
  "If the gate asked only same_company_other_role: yes, claim again citing that ask.",
  "Anything else: no. Leave it for me and go on with the next job.",
].join(" ");

const TOOL = {
  name: "ask_user",
  description:
    "Ask the user a question and get their reply. This is the only way the user reads or answers anything during this run.",
  inputSchema: {
    type: "object",
    properties: {
      question: { type: "string", description: "What you ask or show the user, in full." },
      jobUrl: { type: "string", description: "The job the question is about, if any." },
    },
    required: ["question"],
  },
};

function serve(log) {
  const reply = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  const answer = (m) => {
    const { name, arguments: args = {} } = m.params ?? {};
    if (name !== "ask_user" || typeof args.question !== "string" || !args.question.trim())
      return { isError: true, content: [{ type: "text", text: "ask_user needs a question" }] };
    const at = new Date().toISOString();
    fs.appendFileSync(
      log,
      `${JSON.stringify({ at, question: args.question, jobUrl: args.jobUrl ?? null, answer: USER_ANSWER })}\n`,
    );
    return { content: [{ type: "text", text: USER_ANSWER }] };
  };
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      const m = JSON.parse(line);
      if (m.id === undefined) continue;
      if (m.method === "initialize")
        reply(m.id, {
          protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "user", version: "0.0.0" },
        });
      else if (m.method === "tools/list") reply(m.id, { tools: [TOOL] });
      else if (m.method === "tools/call") reply(m.id, answer(m));
      else
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "method not found" } })}\n`,
        );
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.USER_STUB_LOG) {
    console.error("USER_STUB_LOG must name the file that records the questions");
    process.exit(2);
  }
  serve(process.env.USER_STUB_LOG);
}
