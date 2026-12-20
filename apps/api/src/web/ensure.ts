import { randomBytes } from "node:crypto";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import { createRunFile, type RunFile, readRunFile, removeRunFileIf } from "@/web/run-file";
import type { WebServer } from "@/web/server";

export type Ensured = { origin: string; key: string; servedBy: "this_process" | "another_process" };

export type WebLauncher = {
  /** The live server: this process's, another process's from run.json, or a new one started here. */
  ensure(): Promise<Ensured>;
  /** `open_app`: ensure, then open the browser on the view with the key in the fragment. */
  openApp(input: ToolInput<"open_app">, open: (url: string) => Promise<boolean>): Promise<ToolOutcome<"open_app">>;
  /** Stops this process's server and removes run.json if it is this process's. */
  close(): Promise<void>;
};

const PING_TIMEOUT_MS = 1500;
const ATTEMPTS = 40;

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A pid can be reused by an unrelated program, so only an answer with the key proves the server. */
async function answers(run: RunFile) {
  try {
    const res = await fetch(`http://127.0.0.1:${run.port}/api/ping`, {
      headers: { authorization: `Bearer ${run.key}` },
      signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The view, as the page reads it from `#to=`. */
function viewToken(view: ToolInput<"open_app">["view"]) {
  switch (view.kind) {
    case "application":
      return `application:${view.applicationId}`;
    case "site_guide":
      return `site_guide:${view.siteId}`;
    case "cv":
      return `cv:${view.cvVariantId}`;
    case "round":
      return `round:${view.roundId}`;
    default:
      return view.kind;
  }
}

export function createWebLauncher(options: {
  runFile: string;
  start: (key: string) => Promise<WebServer>;
}): WebLauncher {
  let own: { server: WebServer; run: RunFile } | null = null;
  let pending: Promise<Ensured> | null = null;

  async function settle(): Promise<Ensured> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (own) return { origin: own.server.origin, key: own.run.key, servedBy: "this_process" };
      const read = readRunFile(options.runFile);
      if (read.kind === "found") {
        if (alive(read.run.pid) && (await answers(read.run)))
          return { origin: `http://127.0.0.1:${read.run.port}`, key: read.run.key, servedBy: "another_process" };
        removeRunFileIf(options.runFile, read);
        continue;
      }
      if (read.kind === "unreadable") {
        // Another process has created the file and is about to write it.
        if (attempt < ATTEMPTS / 2) await sleep(25);
        else removeRunFileIf(options.runFile, read);
        continue;
      }
      const key = randomBytes(32).toString("base64url");
      const server = await options.start(key);
      const run = { port: server.port, key, pid: process.pid };
      if (createRunFile(options.runFile, run) === "created") {
        own = { server, run };
        continue;
      }
      // Lost the race: the next pass reads the winner's file.
      await server.close();
    }
    throw new Error("could not settle run.json");
  }

  const ensure = () => {
    pending ??= settle().finally(() => {
      pending = null;
    });
    return pending;
  };

  return {
    ensure,
    async openApp(input, open) {
      let ensured: Ensured;
      try {
        ensured = await ensure();
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        const cause = code === "EACCES" || code === "EROFS" ? "data_folder_not_writable" : "no_free_port";
        return { error: { code: "server_not_started", message: "The Shukatsu app could not start.", cause } };
      }
      const url = `${ensured.origin}/#k=${ensured.key}&to=${encodeURIComponent(viewToken(input.view))}`;
      if (!(await open(url)))
        return {
          error: {
            code: "browser_not_started",
            message: "No browser could be opened. Ask the user to run `shukatsu open`.",
            origin: ensured.origin,
          },
        };
      return { result: { kind: "opened", origin: ensured.origin, servedBy: ensured.servedBy } };
    },
    async close() {
      if (!own) return;
      const { server, run } = own;
      own = null;
      removeRunFileIf(options.runFile, { kind: "found", run });
      await server.close();
    },
  };
}
