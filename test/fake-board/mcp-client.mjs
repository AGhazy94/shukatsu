// A small stdio MCP client for `shukatsu mcp`, so the board's scripts need no dependency.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../../apps/api/bin/shukatsu.js", import.meta.url));

// `call` returns `{ result }` or `{ error }` as the tools do; `launch` runs another build of the server the same way.
export async function connectShukatsu({ home, clientName, launch }) {
  const { command, args, env } = launch ?? { command: process.execPath, args: [BIN, "mcp"], env: {} };
  const child = spawn(command, args, {
    env: { ...process.env, ...env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
    stdio: ["pipe", "pipe", process.env.SHUKATSU_LOG ? "inherit" : "ignore"],
  });
  const pending = new Map();
  let next = 1;
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  });
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = next++;
      pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
      send({ id, method, params });
    });

  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: clientName, version: "0.0.0" },
  });
  send({ method: "notifications/initialized" });

  return {
    pid: child.pid,
    tools: async () => (await request("tools/list", {})).tools,
    async call(name, args) {
      const r = await request("tools/call", { name, arguments: args });
      if (!r.isError) return { result: r.structuredContent.result };
      const text = r.content?.[0]?.text ?? "";
      try {
        return JSON.parse(text);
      } catch {
        return { error: { code: "not_an_envelope", message: text } };
      }
    },
    close: () =>
      new Promise((resolve) => {
        child.on("exit", resolve);
        child.stdin.end();
      }),
  };
}

/** The result of a call, or a thrown error naming the tool and its error. */
export function ok(name, outcome) {
  if ("error" in outcome) throw new Error(`${name}: ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}
