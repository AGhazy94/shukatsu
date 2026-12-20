import { mkdtempSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { afterEach, describe, expect, it } from "vitest";
import { dataFolderPath, openDataFolder } from "./data-folder";
import { migrations, openDatabase } from "./db/database";

const mode = (path: string) => statSync(path).mode & 0o777;
const roots: string[] = [];
let umask: number | undefined;

afterEach(() => {
  if (umask !== undefined) process.umask(umask);
  umask = undefined;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("dataFolderPath", () => {
  it("is SHUKATSU_HOME when set, else ~/Shukatsu", () => {
    expect(dataFolderPath({ SHUKATSU_HOME: "/tmp/elsewhere" })).toBe("/tmp/elsewhere");
    expect(dataFolderPath({})).toBe(join(homedir(), "Shukatsu"));
  });
});

describe("openDataFolder", () => {
  it("makes the folder 0700 and the database files 0600 whatever the umask", () => {
    umask = process.umask(0o022);
    const parent = mkdtempSync(join(tmpdir(), "shukatsu-home-"));
    roots.push(parent);
    const folder = openDataFolder(join(parent, "Shukatsu"));
    const db = openDatabase(folder.databaseFile, {
      now: () => "2026-12-20T10:00:00.000Z" as UtcDateTime,
      migrations,
    });
    db.write((w) => w.run("INSERT INTO feed_fetches (source, fetched_at, ok) VALUES ('x', ?, 1)", db.now()));
    folder.secureFiles();
    expect(mode(folder.root)).toBe(0o700);
    for (const sub of ["resumes", "cvs", "postings"]) expect(mode(join(folder.root, sub))).toBe(0o700);
    for (const file of [folder.databaseFile, `${folder.databaseFile}-wal`, `${folder.databaseFile}-shm`])
      expect(mode(file)).toBe(0o600);
    db.close();
  });

  it("tightens a folder that already exists with open modes", () => {
    umask = process.umask(0o022);
    const root = mkdtempSync(join(tmpdir(), "shukatsu-open-"));
    roots.push(root);
    const folder = openDataFolder(root);
    expect(mode(folder.root)).toBe(0o700);
  });
});
