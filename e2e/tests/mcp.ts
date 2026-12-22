import { spawn } from "node:child_process";
import { firstRulesInput, sampleRules } from "../../packages/shared/src/testing/rules.ts";
import { test as appTest } from "./app.ts";

const bin = new URL("../../apps/api/bin/shukatsu.js", import.meta.url).pathname;

export type Outcome = {
  result?: Record<string, unknown> & { kind: string };
  error?: { code: string; message: string };
};

/** `shukatsu mcp` on the app's data folder, spoken to over stdio as the user's AI does. */
export async function startMcp(home: string, env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [bin, "mcp"], {
    env: { ...process.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1", ...env },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let buffer = "";
  let next = 0;
  child.stdout.on("data", (chunk) => {
    buffer += String(chunk);
    for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message.result);
    }
  });
  const send = (message: object) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method: string, params: object) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      send({ jsonrpc: "2.0", id, method, params });
    });
  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "shukatsu-e2e", version: "1" },
  });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  return {
    async call(name: string, args: object): Promise<Outcome> {
      const result = (await request("tools/call", { name, arguments: args })) as {
        isError?: boolean;
        content: { text: string }[];
        structuredContent?: Outcome;
      };
      return result.isError ? JSON.parse(result.content[0]?.text ?? "{}") : (result.structuredContent as Outcome);
    },
    async close() {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.stdin.end();
      await exited;
    },
  };
}

export type Mcp = Awaited<ReturnType<typeof startMcp>>;

export const FIRST_RULES = firstRulesInput(
  sampleRules({
    targets: {
      titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }],
      employmentTypes: ["full_time"],
      yearsAsk: { kind: "apply_anyway" },
      otherRoleAtCompany: "ask",
    },
    places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
  }),
  "Frontend roles, remote anywhere.",
);

/** A remote job anyone may apply to, so only duplicates decide the gate's verdict. */
export const seen = (company: string, url: string, title = "Frontend Engineer") => ({
  urls: [url],
  employer: { kind: "named", name: company },
  title,
  place: { kind: "remote", openTo: { kind: "anywhere" } },
  pay: { kind: "not_stated" },
  residency: { kind: "none_stated" },
  postingText: `${title} at ${company}. Build the product UI with React and TypeScript.`,
  formQuestions: [],
});

/** The app, plus the AI's MCP door on the same data folder. */
export const test = appTest.extend<{ mcp: Mcp }>({
  mcp: async ({ app }, use) => {
    const mcp = await startMcp(app.home);
    await use(mcp);
    await mcp.close();
  },
});

/** A tool's result, or a thrown error carrying the whole outcome when the tool refused. */
export function ok(outcome: Outcome) {
  if (!outcome.result) throw new Error(`expected a result, got ${JSON.stringify(outcome)}`);
  return outcome.result;
}

/** Turns on exactly these sites, as the AI does once the user picked them. */
export const chooseSites = async (mcp: Mcp, ...siteIds: string[]) => ok(await mcp.call("save_sites", { siteIds }));
