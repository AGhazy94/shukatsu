// Starts one round-child.ts process on a harness's data folder and waits until it is ready.
import { type ChildProcess, fork } from "node:child_process";
import type { RoundChildJob, RoundChildReport } from "./round-child";
import type { Harness } from "./round-fixtures";

export async function spawnRoundChild(h: Harness, job: RoundChildJob) {
  const child = fork(new URL("./round-child.ts", import.meta.url), [h.root, JSON.stringify(job)], {
    execArgv: ["--import", import.meta.resolve("tsx")],
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  await new Promise<void>((resolve, reject) => {
    child.once("message", () => resolve());
    child.once("exit", (code) => reject(new Error(`child exited ${code} before it was ready`)));
  });
  const report = new Promise<RoundChildReport>((resolve) =>
    child.once("message", (m) => resolve(m as RoundChildReport)),
  );
  return { child, go: () => child.send("go"), report };
}

export const killChild = (child: ChildProcess) =>
  new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode) return resolve();
    child.once("exit", () => resolve());
    child.kill("SIGKILL");
  });
