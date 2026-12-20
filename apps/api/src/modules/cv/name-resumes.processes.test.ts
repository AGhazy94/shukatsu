import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { afterEach, describe, expect, it } from "vitest";
import { openDataFolder } from "@/lib/data-folder";
import { migrations, openDatabase } from "@/lib/db/database";

const bin = fileURLToPath(new URL("../../../bin/shukatsu.js", import.meta.url));
const NOW = "2026-12-20T10:00:00.000Z" as UtcDateTime;
const work: string[] = [];

afterEach(() => {
  for (const dir of work.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A data folder as L4 left it: every kept résumé stored under its sha256, its row naming that file. */
function keptUnderHashes(count: number) {
  const dir = mkdtempSync(join(tmpdir(), "shukatsu-names-"));
  work.push(dir);
  const folder = openDataFolder(join(dir, "Shukatsu"));
  const db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  const kept = Array.from({ length: count }, (_, i) => {
    const bytes = Buffer.concat([Buffer.from("%PDF-1.4 "), randomBytes(64)]);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    writeFileSync(join(folder.resumes, `${sha256}.pdf`), bytes, { mode: 0o600 });
    return { id: `res_${String(i).padStart(8, "0")}`, name: `Resume ${i}.pdf`, sha256, bytes };
  });
  db.write((w) => {
    for (const r of kept)
      w.run(
        "INSERT INTO resume_files VALUES (?, 'CV', ?, ?, ?, '[]', 0, ?)",
        r.id,
        `${r.sha256}.pdf`,
        r.name,
        r.sha256,
        NOW,
      );
  });
  db.close();
  return { folder, kept };
}

/** Starts `shukatsu mcp` with stdin already at its end, so it starts its services, then stops; resolves its exit. */
function startAndStop(home: string) {
  return new Promise<{ code: number | null; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [bin, "mcp"], {
      env: { ...process.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("exit", (code) => resolve({ code, stderr }));
  });
}

describe("two processes starting at once over hash-named résumés", () => {
  it("both start, and every résumé ends under one plain name with its own bytes", { timeout: 120_000 }, async () => {
    for (let round = 0; round < 6; round++) {
      const { folder, kept } = keptUnderHashes(40);
      const runs = await Promise.all([startAndStop(folder.root), startAndStop(folder.root)]);
      for (const run of runs) expect(run.code, run.stderr).toBe(0);

      const db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
      const rows = db.read((r) => r.all("SELECT id, file FROM resume_files ORDER BY id"));
      db.close();
      expect(rows.map((r) => r.file)).toEqual(kept.map((r) => r.name));
      expect(readdirSync(folder.resumes).sort()).toEqual(kept.map((r) => r.name).sort());
      for (const r of kept) expect(readFileSync(join(folder.resumes, r.name)).equals(r.bytes)).toBe(true);
      expect(kept.some((r) => existsSync(join(folder.resumes, `${r.sha256}.pdf`)))).toBe(false);
    }
  });
});
