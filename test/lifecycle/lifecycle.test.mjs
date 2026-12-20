// The whole lifecycle on the checkout's own build: the AI door and the web door in separate processes on one folder.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runLifecycle } from "./lifecycle.mjs";

test("one user, one data folder, both doors in order, through export, delete everything and import", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "shukatsu-lifecycle-"));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const steps = await runLifecycle({ home });
  for (const s of steps) t.diagnostic(s);
});
