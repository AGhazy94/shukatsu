import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Revision, UtcDateTime } from "@shukatsu/shared/domain";
import { emptyProfileFacts } from "@shukatsu/shared/rules/profile";
import type { ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type DataFolder, openDataFolder } from "@/lib/data-folder";
import { type Database, migrations, openDatabase } from "@/lib/db/database";
import { writeProfile } from "@/modules/profile/profile.service";
import { createServices, type ServedHandlers } from "@/services";

const NOW = "2026-12-20T10:00:00.000Z" as UtcDateTime;
const fixture = (name: string) => new URL(`../../../test/fixtures/cv/${name}.pdf`, import.meta.url).pathname;

let work: string;
let folder: DataFolder;
let db: Database;
let tools: ServedHandlers;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "shukatsu-cv-"));
  folder = openDataFolder(join(work, "Shukatsu"));
  db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  const unused = async (): Promise<never> => {
    throw new Error("not used by read_cv");
  };
  tools = createServices({ db, folder, fetch: unused, openApp: unused }).as("ai");
});

afterEach(() => {
  db.close();
  rmSync(work, { recursive: true, force: true });
});

const readCv = (path: string, keep: ToolInput<"read_cv">["keep"] = { kind: "no" }) =>
  tools.read_cv({ path, userSaid: `Use ${path}`, keep } as ToolInput<"read_cv">);

async function ok(path: string, keep?: ToolInput<"read_cv">["keep"]) {
  const out = await readCv(path, keep);
  if (!("result" in out)) throw new Error(`expected a result, got ${JSON.stringify(out)}`);
  return out.result;
}
async function err(path: string) {
  const out = await readCv(path);
  if (!("error" in out)) throw new Error(`expected an error, got ${JSON.stringify(out.result)}`);
  return out.error;
}

const keep = (label: string, makeDefault: boolean) => ({ kind: "as_resume_file", label, makeDefault }) as const;
const kept = async (path: string, label: string, makeDefault: boolean) => {
  const stored = (await ok(path, keep(label, makeDefault))).stored;
  if (stored.kind !== "kept") throw new Error("expected the file kept");
  return stored.resumeFile;
};
const resumeRows = () => db.read((r) => r.all("SELECT * FROM resume_files ORDER BY added_at, id"));

describe("which files read_cv opens", () => {
  const read = (path: string, userSaid: string) =>
    tools.read_cv({ path: path as never, userSaid, keep: { kind: "no" } });

  it("reads a file the user named, in their own spelling", async () => {
    const path = join(work, "Layla_Example-CV.pdf");
    copyFileSync(fixture("one-column"), path);
    for (const said of ["Use Layla Example CV", "it is layla_example-cv.pdf in my downloads", `Read ${path}`])
      expect(await read(path, said)).toMatchObject({ result: { kind: "read" } });
  });

  it("refuses a file nobody named, whether or not it exists", async () => {
    const path = join(work, "bank-statement.pdf");
    copyFileSync(fixture("one-column"), path);
    for (const [file, said] of [
      [path, ""],
      [path, "Set up my profile from my CV"],
      [join(work, "missing.pdf"), ""],
    ] as const)
      expect(await read(file, said)).toMatchObject({ error: { code: "file_problem", problem: "not_named_by_user" } });
  });

  it("reads a kept file by its own path without asking, but not a link in that folder to another file", async () => {
    const own = await kept(fixture("one-column"), "Frontend", true);
    expect(await read(own.path, "")).toMatchObject({ result: { kind: "read" } });
    const outside = join(work, "secret.pdf");
    copyFileSync(fixture("one-column"), outside);
    symlinkSync(outside, join(folder.resumes, "link.pdf"));
    expect(await read(join(folder.resumes, "link.pdf"), "")).toMatchObject({
      error: { problem: "not_named_by_user" },
    });
  });
});

describe("read_cv", () => {
  it("reads a CV without keeping it", async () => {
    const out = await ok(fixture("one-column"));
    expect(out).toMatchObject({ kind: "read", pages: 1, warnings: [], stored: { kind: "not_kept" } });
    expect(out.sections.map((s) => s.heading)).toContain("experience");
    expect(resumeRows()).toEqual([]);
    expect(readdirSync(folder.resumes)).toEqual([]);
  });

  it("says which file problem it met", async () => {
    expect(await err(join(work, "missing.pdf"))).toMatchObject({ code: "file_problem", problem: "not_found" });
    const notes = join(work, "cv.txt");
    writeFileSync(notes, "Mona Ali\nFrontend Engineer\n");
    expect(await err(notes)).toMatchObject({ code: "file_problem", problem: "not_a_pdf", path: notes });
    const folderPath = join(work, "a-folder.pdf");
    mkdirSync(folderPath);
    expect(await err(folderPath)).toMatchObject({ code: "file_problem", problem: "not_readable" });
  });

  it("refuses a scan with no text, giving its pages", async () => {
    expect(await err(fixture("image-only"))).toMatchObject({ code: "no_text_in_pdf", pages: 1 });
  });

  it("keeps a copy in resumes/ readable only by the user, and the database holds its name, not its bytes", async () => {
    const source = join(work, "Mona Ali CV.pdf");
    copyFileSync(fixture("one-column"), source);
    const bytes = readFileSync(source);
    const file = await kept(source, "Frontend", true);

    expect(file).toMatchObject({
      label: "Frontend",
      originalName: "Mona Ali CV.pdf",
      sha256: createHash("sha256").update(bytes).digest("hex"),
      isDefault: true,
      titles: [],
      addedAt: NOW,
    });
    expect(file.path.startsWith(`${folder.resumes}/`)).toBe(true);
    expect(readFileSync(file.path).equals(bytes)).toBe(true);
    expect(statSync(file.path).mode & 0o777).toBe(0o600);

    const [row] = resumeRows();
    expect(row?.file).toBe(file.path.slice(folder.resumes.length + 1));
    db.close();
    const stored = Buffer.concat(
      [folder.databaseFile, `${folder.databaseFile}-wal`].flatMap((f) => {
        try {
          return [readFileSync(f)];
        } catch {
          return [];
        }
      }),
    );
    for (const at of [1000, bytes.length / 2, bytes.length - 2000])
      expect(stored.includes(bytes.subarray(Math.floor(at), Math.floor(at) + 64))).toBe(false);
    db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  });

  it("makes only the newest default file the default", async () => {
    const a = await kept(fixture("one-column"), "Frontend", true);
    const b = await kept(fixture("two-column"), "Backend", true);
    const c = await kept(fixture("arabic-name"), "Design", false);
    const defaults = Object.fromEntries(resumeRows().map((r) => [r.id, r.is_default]));
    expect(defaults).toEqual({ [a.id]: 0, [b.id]: 1, [c.id]: 0 });
    expect(c.isDefault).toBe(false);
  });

  it("keeps the same file once, however often it is read", async () => {
    const first = await kept(fixture("one-column"), "Frontend", false);
    const again = await kept(fixture("one-column"), "Frontend roles", true);
    expect(again).toMatchObject({ id: first.id, path: first.path, label: "Frontend roles", isDefault: true });
    expect(resumeRows()).toHaveLength(1);
    expect(readdirSync(folder.resumes)).toHaveLength(1);
  });
});

describe("résumé file names", () => {
  const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const named = async (from: string, name: string) => {
    const source = join(work, name);
    copyFileSync(fixture(from), source);
    return kept(source, "CV", false);
  };

  it("keeps a résumé under the name the user gave it, so an employer receives that name", async () => {
    const file = await named("one-column", "Mona_Ali_Frontend.pdf");
    expect(basename(file.path)).toBe("Mona_Ali_Frontend.pdf");
    expect(sha(file.path)).toBe(file.sha256);
  });

  it("names a file whose own name says nothing after the person, or CV.pdf", async () => {
    tools = createServices({
      db,
      folder,
      fetch: async () => new Response(),
      openApp: async () => {
        throw new Error("unused");
      },
    }).as("ai");
    expect(basename((await named("one-column", "cv.pdf")).path)).toBe("CV.pdf");
    const facts = emptyProfileFacts();
    facts.identity.givenName = { state: "answered", value: "Mona" };
    facts.identity.familyName = { state: "answered", value: "Ali" };
    db.write((w) => writeProfile(w, 1 as Revision, facts, NOW));
    const hashNamed = `${createHash("sha256").update("x").digest("hex")}.pdf`;
    expect(basename((await named("two-column", hashNamed)).path)).toBe("Mona_Ali.pdf");
  });

  it("gives a second, different file with the same name its own plain name", async () => {
    const a = await named("one-column", "Resume Final.pdf");
    rmSync(join(work, "Resume Final.pdf"));
    const b = await named("two-column", "Resume Final.pdf");
    expect([basename(a.path), basename(b.path)]).toEqual(["Resume Final.pdf", "Resume Final_2.pdf"]);
    expect(sha(a.path)).toBe(a.sha256);
    expect(sha(b.path)).toBe(b.sha256);
  });

  it("renames files kept under their hash, once, however often it runs and wherever it stopped", async () => {
    const file = await named("one-column", "Karim CV.pdf");
    const hashName = `${file.sha256}.pdf`;
    // As L4 stored it: the bytes under their hash, the row naming that file.
    copyFileSync(file.path, join(folder.resumes, hashName));
    rmSync(file.path);
    db.write((w) => w.run("UPDATE resume_files SET file = ? WHERE id = ?", hashName, file.id));

    const restart = () =>
      createServices({
        db,
        folder,
        fetch: async () => new Response(),
        openApp: async () => {
          throw new Error("unused");
        },
      });
    restart();
    expect(resumeRows().map((r) => r.file)).toEqual(["Karim CV.pdf"]);
    expect(readdirSync(folder.resumes)).toEqual(["Karim CV.pdf"]);
    expect(sha(join(folder.resumes, "Karim CV.pdf"))).toBe(file.sha256);
    expect(statSync(join(folder.resumes, "Karim CV.pdf")).mode & 0o777).toBe(0o600);

    // Stopped after the new name was linked but before the row moved: both files are there.
    copyFileSync(join(folder.resumes, "Karim CV.pdf"), join(folder.resumes, hashName));
    db.write((w) => w.run("UPDATE resume_files SET file = ? WHERE id = ?", hashName, file.id));
    restart();
    restart();
    expect(resumeRows().map((r) => r.file)).toEqual(["Karim CV.pdf"]);
    expect(readdirSync(folder.resumes)).toEqual(["Karim CV.pdf"]);

    // The hash-named file is gone with no plain copy, as when another process moved it first: start, change nothing.
    rmSync(join(folder.resumes, "Karim CV.pdf"));
    db.write((w) => w.run("UPDATE resume_files SET file = ? WHERE id = ?", hashName, file.id));
    restart();
    expect(resumeRows().map((r) => r.file)).toEqual([hashName]);
    expect(readdirSync(folder.resumes)).toEqual([]);
  });
});
