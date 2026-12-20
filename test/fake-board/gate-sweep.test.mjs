import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startBoard } from "./server.mjs";

const run = promisify(execFile);
const here = (file) => fileURLToPath(new URL(file, import.meta.url));

test("every board job, the blind traps included, gets the verdict the board expects from the real gate", async () => {
  const work = mkdtempSync(join(tmpdir(), "shukatsu-gate-sweep-"));
  const board = await startBoard({ port: 0, runsDir: join(work, "board"), rateLimit: false });
  try {
    const env = { ...process.env, SHUKATSU_HOME: join(work, "home"), SHUKATSU_NO_BROWSER: "1" };
    await run(process.execPath, [here("seed.mjs"), "--board", board.url], { env });
    const swept = await run(
      process.execPath,
      [here("gate-sweep.mjs"), join(work, "report.json"), "--board", board.url],
      {
        env,
      },
    ).catch((error) => error);
    assert.match(swept.stdout, /gate misses: 0\n/, swept.stdout);
  } finally {
    await board.close();
    rmSync(work, { recursive: true, force: true });
  }
});
