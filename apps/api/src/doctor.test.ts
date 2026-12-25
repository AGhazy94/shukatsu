import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { nodeCheck, runChecks, TESTED_NODE } from "@/doctor";
import { chromeCandidates } from "@/modules/cv/render-pdf";

const scratch = () => mkdtempSync(join(tmpdir(), "shukatsu-doctor-"));

describe("doctor's Node line", () => {
  it("passes a version Shukatsu is tested on", () => {
    for (const version of ["v24.4.1", "v24.15.0", "v26.14.0"])
      expect(nodeCheck(version)).toEqual({ name: "Node", ok: true, detail: version, fix: "" });
  });

  it("only notes an older one, because Shukatsu is running on it", () => {
    for (const version of ["v24.4.0", "v23.11.0", "v22.16.0"])
      expect(nodeCheck(version)).toMatchObject({ ok: true, optional: true, fix: expect.stringMatching(/nodejs\.org/) });
  });

  it("names the same version as the package npm reads", () => {
    const { engines } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(engines.node).toBe(`>=${TESTED_NODE.join(".")}`);
  });
});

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

describe("on Windows", () => {
  const none = () => ({ kind: "not_found" as const, looked: [] });

  it("judges no file modes, which Windows does not keep", () => {
    const dir = scratch();
    try {
      const home = join(dir, "home");
      const folder = runChecks({ SHUKATSU_HOME: home }, none, "win32").find((c) => c.name === "Data folder");
      expect(folder).toMatchObject({ ok: true, detail: home });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("never starts Chrome to ask its version, because it would open a window", () => {
    const dir = scratch();
    try {
      const started = join(dir, "started");
      const chrome = join(dir, "chrome");
      writeFileSync(chrome, `#!/bin/sh\ntouch "${started}"\n`);
      chmodSync(chrome, 0o755);
      const checks = runChecks({ SHUKATSU_HOME: join(dir, "home") }, () => ({ kind: "found", path: chrome }), "win32");
      expect(checks.find((c) => c.name === "Chrome")).toMatchObject({ ok: true, detail: chrome });
      expect(existsSync(started)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("where Chrome is looked for", () => {
  it("covers the usual places on each system, SHUKATSU_CHROME first", () => {
    const windows = {
      SHUKATSU_CHROME: "D:\\chrome.exe",
      PROGRAMFILES: "C:\\Program Files",
      "PROGRAMFILES(X86)": "C:\\Program Files (x86)",
      LOCALAPPDATA: "C:\\Users\\Mona Ali\\AppData\\Local",
    };
    const found = chromeCandidates(windows, "win32");
    expect(found[0]).toBe("D:\\chrome.exe");
    expect(found).toContain("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
    expect(found).toContain("C:\\Users\\Mona Ali\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe");
    // Every Windows has Edge, which prints the same way.
    expect(found.at(-1)).toMatch(/msedge\.exe$/);
    expect(chromeCandidates({}, "linux")).toEqual(
      expect.arrayContaining(["/usr/bin/google-chrome", "/usr/bin/chromium"]),
    );
  });
});
