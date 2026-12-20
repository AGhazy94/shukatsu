import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { normaliseQuestion } from "@shukatsu/shared/rules/answers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const bin = fileURLToPath(new URL("../../bin/shukatsu.js", import.meta.url));
let home: string;
let client: Client | undefined;

beforeEach(async () => {
  home = join(mkdtempSync(join(tmpdir(), "shukatsu-once-")), "Shukatsu");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [bin, "mcp"],
    env: { ...(process.env as Record<string, string>), SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
    stderr: "pipe",
  });
  client = new Client({ name: "shukatsu-test", version: "0.0.0" });
  await client.connect(transport);
});

afterEach(async () => {
  await client?.close();
  rmSync(join(home, ".."), { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>) {
  if (!client) throw new Error("the MCP client is closed");
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError ?? false, JSON.stringify(result.content)).toBe(false);
  return (result.structuredContent as { result: Record<string, unknown> }).result;
}

/** The text in the database file and its WAL files, as UTF-8 and UTF-16 bytes, wherever it sits. */
function filesHolding(text: string) {
  const needles = [Buffer.from(text, "utf8"), Buffer.from(text, "utf16le")];
  return ["shukatsu.db", "shukatsu.db-wal", "shukatsu.db-shm"].filter((name) => {
    const file = join(home, name);
    if (!existsSync(file)) return false;
    const bytes = readFileSync(file);
    return needles.some((needle) => bytes.includes(needle));
  });
}

const SAVED = "What motivates you to join a scale-up like Quillfeather?";
// "Just this time": the user answers in chat and the AI calls nothing that stores it.
const ONE_OFF = "Describe the Zephyrine migration you led in 2024, step by step:";

describe("an answer given just this time", () => {
  it("leaves no trace of its question in the database file or its WAL files", async () => {
    await call("save_answer", {
      question: SAVED,
      answer: { kind: "long_text", text: "The product and the team." },
      onExisting: { kind: "fail" },
    });
    for (const fieldKind of ["long_text", "short_text"])
      expect(
        await call("find_answer", { question: ONE_OFF, fieldKind, options: [], topic: { kind: "other" } }),
      ).toEqual({ kind: "answer", lookup: { kind: "none" } });
    await call("find_answer", {
      question: `Q3. ${ONE_OFF}`,
      fieldKind: "single_choice",
      options: ["Zephyrine alpha", "Zephyrine beta"],
      topic: { kind: "other" },
    });
    await call("check_text", {
      text: "Zephyrine was a database move.",
      kind: "body",
      limit: { kind: "words", max: 150 },
    });
    await call("get_profile", { parts: ["gaps"] });

    const traces = [ONE_OFF, normaliseQuestion(ONE_OFF), "Zephyrine"];
    // The scan can see what was saved, so an empty result means the question is not there.
    expect(filesHolding(SAVED).length).toBeGreaterThan(0);
    for (const trace of traces) expect(filesHolding(trace), `while open: ${trace}`).toEqual([]);

    await client?.close();
    client = undefined;
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(filesHolding(SAVED)).toEqual(["shukatsu.db"]);
    for (const trace of traces) expect(filesHolding(trace), `after close: ${trace}`).toEqual([]);
  });
});
