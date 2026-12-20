import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { chromeCandidates, findChrome, printPdf } from "./render-pdf";

const chrome = findChrome(chromeCandidates());
const hasLsof = (() => {
  try {
    execFileSync("lsof", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/** Remote addresses of internet sockets held by this process or anything it started, that are not loopback. */
function externalSockets(): string[] {
  const rows = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number) as [number, number]);
  const mine = new Set([process.pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of rows)
      if (mine.has(ppid) && !mine.has(pid)) {
        mine.add(pid);
        grew = true;
      }
  }
  const out: string[] = [];
  let pid = 0;
  let command = "";
  const listing = execFileSync("lsof", ["-nP", "-i", "-F", "pcn"], { encoding: "utf8", maxBuffer: 1 << 26 });
  for (const line of listing.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("c")) command = line.slice(1);
    else if (line.startsWith("n") && mine.has(pid)) {
      const remote = line.slice(1).split("->")[1];
      if (remote && !/^(127\.|\[::1\]|localhost)/.test(remote)) out.push(`${command} -> ${remote}`);
    }
  }
  return out;
}

describe.skipIf(chrome.kind !== "found" || !hasLsof)("printing a CV", () => {
  it("opens no connection to anything but this computer", { timeout: 120_000 }, async () => {
    if (chrome.kind !== "found") return;
    const seen = new Set<string>();
    const poll = setInterval(() => {
      for (const socket of externalSockets()) seen.add(socket);
    }, 30);
    try {
      for (let i = 0; i < 3; i++) {
        const printed = await printPdf(chrome.path, "<html><body><h1>A local page</h1></body></html>");
        expect(printed).toHaveProperty("bytes");
      }
    } finally {
      clearInterval(poll);
    }
    expect([...seen]).toEqual([]);
  });
});
