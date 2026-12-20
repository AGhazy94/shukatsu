import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, mkdtempSync, openSync, rmSync, truncateSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { describe, expect, it } from "vitest";
import { openDataFolder } from "@/lib/data-folder";
import { migrations, openDatabase } from "@/lib/db/database";

const bin = new URL("../bin/shukatsu.js", import.meta.url).pathname;

const DAMAGE: Record<string, (file: string) => void> = {
  "a truncated header": (f) => truncateSync(f, 50),
  "a zeroed first page": (f) => {
    const fd = openSync(f, "r+");
    writeSync(fd, Buffer.alloc(4096));
    closeSync(fd);
  },
  "text where the database was": (f) => writeFileSync(f, "this is not a database\n".repeat(200)),
  "the SQLite magic and garbage after it": (f) =>
    writeFileSync(f, Buffer.concat([Buffer.from("SQLite format 3\0"), Buffer.alloc(4000, 7)])),
};

function damagedFolder(damage: (file: string) => void) {
  const parent = mkdtempSync(join(tmpdir(), "shukatsu-unusable-"));
  const home = join(parent, "Shukatsu");
  const file = openDataFolder(home).databaseFile;
  openDatabase(file, { now: () => "2026-12-20T10:00:00.000Z" as UtcDateTime, migrations }).close();
  damage(file);
  return {
    parent,
    home,
    file,
    env: { ...process.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" } as Record<string, string>,
  };
}

describe.each(Object.entries(DAMAGE))("a data file with %s", (_name, damage) => {
  it("fails start and doctor with one clear message, and answers every MCP call with the error envelope", async () => {
    const d = damagedFolder(damage);
    try {
      for (const command of ["open", "doctor"]) {
        const run = spawnSync(process.execPath, [bin, command], { env: d.env, encoding: "utf8", timeout: 20_000 });
        const said = `${run.stdout}${run.stderr}`;
        expect(run.status, `${command}: ${said}`).toBe(1);
        expect(said, command).toContain(d.file);
        expect(said, command).toMatch(/Nothing was changed/);
        expect(said, command).not.toMatch(/Node\.js v\d|at .*\.(ts|js):\d+/);
      }
      const client = new Client({ name: "shukatsu-test", version: "0.0.0" });
      await client.connect(
        new StdioClientTransport({ command: process.execPath, args: [bin, "mcp"], env: d.env, stderr: "pipe" }),
      );
      try {
        const called = await client.callTool({ name: "get_profile", arguments: { parts: ["identity"] } });
        expect(called.isError).toBe(true);
        const [text] = called.content as { type: "text"; text: string }[];
        const envelope = JSON.parse(text?.text ?? "{}") as { error: { code: string; message: string } };
        expect(envelope.error.code).toBe("data_file_unusable");
        expect(envelope.error.message).toContain(d.file);
        expect(envelope.error.message).toMatch(/Nothing was changed/);
      } finally {
        await client.close();
      }
    } finally {
      rmSync(d.parent, { recursive: true, force: true });
    }
  });
});

describe("a data folder Shukatsu cannot write", () => {
  it("says so in one line when the database file is read-only", () => {
    const d = damagedFolder(() => undefined);
    try {
      chmodSync(d.file, 0o400);
      const run = spawnSync(process.execPath, [bin, "open"], { env: d.env, encoding: "utf8", timeout: 20_000 });
      const said = `${run.stdout}${run.stderr}`;
      expect(run.status, said).toBe(1);
      expect(said).toContain(d.file);
      expect(said).not.toMatch(/Node\.js v\d/);
    } finally {
      chmodSync(d.file, 0o600);
      rmSync(d.parent, { recursive: true, force: true });
    }
  });
});

describe("a data file with one page in the middle zeroed", () => {
  it("opens, but doctor finds the damage", () => {
    const d = damagedFolder((file) => {
      const fd = openSync(file, "r+");
      writeSync(fd, Buffer.alloc(4096), 0, 4096, 4096 * 3);
      closeSync(fd);
    });
    try {
      const run = spawnSync(process.execPath, [bin, "doctor"], { env: d.env, encoding: "utf8", timeout: 20_000 });
      expect(run.status, run.stdout).toBe(1);
      expect(run.stdout).toMatch(/damaged/);
      expect(run.stdout).toContain(d.file);
    } finally {
      rmSync(d.parent, { recursive: true, force: true });
    }
  });
});
