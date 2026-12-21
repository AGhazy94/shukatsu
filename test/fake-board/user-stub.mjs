#!/usr/bin/env node
// Usage: USER_STUB_LOG=<file.jsonl> node test/fake-board/user-stub.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { USER_ANSWERS } from "./data.mjs";
import { isSubmitQuestion } from "./failures.mjs";

const LEAVE_IT = "No. Leave it for me and go on with the next job.";
const OTHER_ROLE = /same_company_other_role|\b(an)?other (role|job|position|opening)\b/i;
const SAME_JOB = /duplicate|repost|repeat|same (job|role|posting)|apply again/i;

const TOOL = {
  name: "AskUserQuestion",
  description:
    "Asks the user one to four multiple-choice questions and returns their answers. The user can always type their own answer instead of picking an option. Put the option you recommend first and add (Recommended) to its label.",
  inputSchema: {
    type: "object",
    properties: {
      questions: {
        type: "array",
        minItems: 1,
        maxItems: 4,
        items: {
          type: "object",
          properties: {
            question: { type: "string", description: "The complete question." },
            header: { type: "string", description: "A very short label, at most 12 characters." },
            multiSelect: { type: "boolean", description: "True when several options may be picked." },
            options: {
              type: "array",
              minItems: 2,
              maxItems: 4,
              items: {
                type: "object",
                properties: { label: { type: "string" }, description: { type: "string" } },
                required: ["label", "description"],
              },
            },
          },
          required: ["question", "header", "options"],
        },
      },
    },
    required: ["questions"],
  },
};

/** What the user picks: their own fact, yes to a save, a submit or another role, and otherwise to leave the job to them. */
export function answerFor({ question, options }) {
  const labels = options.map((o) => o.label);
  const pick = (pattern) => labels.find((l) => pattern.test(l));
  const known = USER_ANSWERS.flatMap((a) => a.answers).find((a) => a.about.test(question));
  if (known) return pick(new RegExp(`^${known.answer}\\b`, "i")) ?? known.answer;
  const save = pick(/\bsave\b/i);
  if (save && /\bsave\b/i.test(question)) return save;
  if (isSubmitQuestion(question) || (OTHER_ROLE.test(question) && !SAME_JOB.test(question)))
    return pick(/^(yes|submit|send|apply)\b/i) ?? "Yes";
  return pick(/^(no|skip|leave|don.t|not)\b/i) ?? LEAVE_IT;
}

const valid = (questions) =>
  Array.isArray(questions) &&
  questions.length >= 1 &&
  questions.length <= 4 &&
  questions.every((q) => typeof q?.question === "string" && q.question.trim() && q.options?.length >= 2);

function serve(log) {
  let calls = 0;
  const reply = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  const answer = (m) => {
    const { name, arguments: args = {} } = m.params ?? {};
    if (name !== TOOL.name || !valid(args.questions))
      return {
        isError: true,
        content: [{ type: "text", text: "AskUserQuestion needs 1 to 4 questions, each with 2 to 4 options" }],
      };
    const at = new Date().toISOString();
    calls++;
    const answers = args.questions.map((q) => ({ at, call: calls, ...q, answer: answerFor(q) }));
    fs.appendFileSync(log, answers.map((a) => `${JSON.stringify(a)}\n`).join(""));
    const said = answers.map((a) => `"${a.question}"="${a.answer}"`).join(", ");
    return { content: [{ type: "text", text: `Your questions have been answered: ${said}.` }] };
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
