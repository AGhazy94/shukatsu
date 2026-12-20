import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runChecks } from "@/doctor";

const scratch = () => mkdtempSync(join(tmpdir(), "shukatsu-doctor-"));

describe("doctor's Chrome line", () => {
  it("names the Chrome that make_cv would print with, and its version", () => {
    const dir = scratch();
    try {
      const chrome = join(dir, "chrome");
      writeFileSync(chrome, '#!/bin/sh\necho "Fake Chrome 123.4"\n');
      chmodSync(chrome, 0o755);
      const checks = runChecks({ SHUKATSU_HOME: join(dir, "home") }, () => ({ kind: "found", path: chrome }));
      expect(checks.find((c) => c.name === "Chrome")).toMatchObject({
        ok: true,
        detail: `${chrome} (Fake Chrome 123.4)`,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is a note, not a failure, when there is none, and says how to fix it", () => {
    const dir = scratch();
    try {
      const checks = runChecks({ SHUKATSU_HOME: join(dir, "home") }, () => ({ kind: "not_found", looked: ["/x"] }));
      const chrome = checks.find((c) => c.name === "Chrome");
      expect(chrome).toMatchObject({ ok: true, optional: true });
      expect(chrome?.detail).toMatch(/not found/);
      expect(chrome?.fix).toMatch(/SHUKATSU_CHROME/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports a Chrome that will not start as a note too", () => {
    const dir = scratch();
    try {
      const checks = runChecks({ SHUKATSU_HOME: join(dir, "home") }, () => ({
        kind: "found",
        path: join(dir, "missing"),
      }));
      expect(checks.find((c) => c.name === "Chrome")).toMatchObject({ ok: true, optional: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
