import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { FactId, Revision, SiteId, UtcDateTime } from "@shukatsu/shared/domain";
import { SYNTHETIC_PROFILES } from "@shukatsu/shared/testing/profiles";
import { type ToolInput, tools as toolContracts } from "@shukatsu/shared/tools";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DataFolder, openDataFolder } from "@/lib/data-folder";
import { type Database, migrations, openDatabase } from "@/lib/db/database";
import { readPdf } from "@/modules/cv/read-pdf";
import { chromeArgs, chromeCandidates, findChrome } from "@/modules/cv/render-pdf";
import { writeProfile } from "@/modules/profile/profile.service";
import { createServices, type ServedHandlers, type Services } from "@/services";
import { startWebServer } from "@/web/server";
import { err, firstRules, job, LINKEDIN, ok, openHarness, T0 } from "../../test/round-fixtures";

const NOW = "2026-12-20T10:00:00.000Z" as UtcDateTime;
const chrome = findChrome(chromeCandidates());
// Printing waits on Chrome, which a loaded machine can slow past the 30 s default.
const withChrome = it.skipIf(chrome.kind !== "found");
vi.setConfig({ testTimeout: 90_000 });
const [mona, , layla] = SYNTHETIC_PROFILES as unknown as [
  (typeof SYNTHETIC_PROFILES)[number],
  (typeof SYNTHETIC_PROFILES)[number],
  (typeof SYNTHETIC_PROFILES)[number],
];

let root: string;
let folder: DataFolder;
let db: Database;
let services: Services;
let ai: ServedHandlers;

const open = (lookup = () => chrome) => {
  const unused = async (): Promise<never> => {
    throw new Error("not used");
  };
  services = createServices({ db, folder, fetch: unused, openApp: unused, chrome: lookup });
  ai = services.as("ai");
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "shukatsu-make-cv-"));
  folder = openDataFolder(join(root, "data"));
  db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  db.write((w) => writeProfile(w, 1 as Revision, mona.facts, NOW));
  open();
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const input = (p = mona) => ({ targetTitle: p.targetTitle, language: p.language, selection: p.selection });
const cvRows = () => db.read((r) => r.all("SELECT * FROM cv_variants"));

describe("make_cv refusals", () => {
  it("refuses a fact or skill the profile does not hold, and writes nothing", async () => {
    const ghost = "fact_ghost" as FactId;
    const out = err(
      await ai.make_cv({
        ...input(),
        selection: { ...mona.selection, facts: [{ factId: ghost, wording: { kind: "as_saved" } }], skills: ["COBOL"] },
      }),
    );
    expect(out).toMatchObject({ code: "unknown_facts", factIds: [ghost], skills: ["COBOL"] });
    expect(cvRows()).toEqual([]);
    expect(readdirSync(folder.cvs)).toEqual([]);
  });

  it("refuses a rewording that fails check_text, naming the field", async () => {
    const bullet = mona.selection.facts[0]?.factId as FactId;
    const out = err(
      await ai.make_cv({
        ...input(),
        selection: {
          ...mona.selection,
          facts: [{ factId: bullet, wording: { kind: "reworded", text: "Spearheaded a robust, seamless queue." } }],
        },
      }),
    );
    expect(out).toMatchObject({ code: "text_rules_failed", texts: [{ field: "selection.facts[0]" }] });
    expect(cvRows()).toEqual([]);
  });

  it("says where it looked when Chrome is not there", async () => {
    open(() => findChrome(["/nowhere/Google Chrome"]));
    expect(err(await ai.make_cv(input()))).toMatchObject({
      code: "chrome_not_found",
      looked: ["/nowhere/Google Chrome"],
    });
  });

  it("prints with headless Chrome in a throwaway profile, tagged, with no running header", () => {
    const args = chromeArgs({ profile: "/tmp/x/profile", page: "/tmp/x/cv.html", pdf: "/tmp/x/cv.pdf" });
    expect(args).toContain("--headless");
    expect(args).toContain("--no-pdf-header-footer");
    expect(args).toContain("--user-data-dir=/tmp/x/profile");
    expect(args.some((a) => /pdf-tagging|disable-pdf/.test(a))).toBe(false);
  });
});

describe("make_cv drafts", () => {
  withChrome(
    "drafts a one-column PDF named First_Last_Target_Title.pdf, 0600, printing only the chosen facts",
    async () => {
      const dropped = mona.facts.workHistory.jobs[0]?.achievements[1];
      const selection = { ...mona.selection, facts: mona.selection.facts.filter((f) => f.factId !== dropped?.id) };
      const out = ok(await ai.make_cv({ ...input(), selection }));
      expect(out).toMatchObject({
        kind: "drafted",
        pages: 1,
        cv: { review: { state: "draft" }, targetTitle: "Backend Engineer" },
      });
      expect(basename(out.cv.path)).toBe("Mona_Ali_Backend_Engineer.pdf");
      expect(statSync(out.cv.path).mode & 0o777).toBe(0o600);

      const read = await readPdf(new Uint8Array(readFileSync(out.cv.path)));
      if (read.kind !== "read") throw new Error(read.kind);
      const text = read.sections.map((s) => `${s.title}\n${s.text}`).join("\n");
      expect(read.sections.map((s) => s.heading)).toEqual(
        expect.arrayContaining(["experience", "education", "skills", "summary"]),
      );
      expect(text).toContain("Nilewave Labs");
      expect(text).not.toContain(dropped?.text);
      expect(read.warnings).toEqual([]);

      const again = ok(await ai.make_cv({ ...input(), selection }));
      expect(basename(again.cv.path)).toBe("Mona_Ali_Backend_Engineer_2.pdf");
    },
  );

  withChrome("extracts an Arabic name back in reading order", async () => {
    db.write((w) => writeProfile(w, 2 as Revision, layla.facts, NOW));
    const out = ok(await ai.make_cv(input(layla)));
    expect(basename(out.cv.path)).toBe("ليلى_حسن_Data_Engineer.pdf");
    const read = await readPdf(new Uint8Array(readFileSync(out.cv.path)));
    if (read.kind !== "read") throw new Error(read.kind);
    expect(read.sections.map((s) => s.text).join("\n")).toContain("ليلى حسن");
  });

  withChrome("cannot be approved through MCP; the app's route approves it and serves its PDF", async () => {
    const drafted = ok(await ai.make_cv(input()));
    expect(Object.keys(toolContracts).filter((name) => /approve/.test(name))).toEqual([]);

    const server = await startWebServer({
      services,
      key: "k".repeat(43),
      staticDir: root,
      version: "0.0.0-test",
      showFolder: async () => true,
    });
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const auth = { Authorization: `Bearer ${"k".repeat(43)}` };
      const pdf = await request(base).get(`/api/cvs/${drafted.cv.id}/pdf`).set(auth);
      expect(pdf.status).toBe(200);
      expect(pdf.headers["content-type"]).toMatch(/application\/pdf/);
      expect(cvRows()[0]?.status).toBe("draft");
      const approved = await request(base)
        .post(`/api/cvs/${drafted.cv.id}/approve`)
        .set({ ...auth, Origin: base });
      expect(approved.status).toBe(204);
      expect(cvRows()[0]).toMatchObject({ status: "approved", approved_at: NOW });
      expect(
        (
          await request(base)
            .post(`/api/cvs/cv_${"0".repeat(20)}/approve`)
            .set({ ...auth, Origin: base })
        ).status,
      ).toBe(404);
    } finally {
      await server.close();
    }
    expect(existsSync(drafted.cv.path)).toBe(true);
  });
});

describe("a draft cannot be sent", () => {
  withChrome("confirm_application refuses a draft CV until the user approves it in the app", async () => {
    const h = openHarness("cv-send");
    try {
      ok(await h.ai.save_rules(firstRules));
      h.db.write((w) => writeProfile(w, 1 as Revision, mona.facts, T0));
      const cv = ok(await h.ai.make_cv(input())).cv;
      const linkedin = "linkedin" as SiteId;
      const { roundId } = ok(
        await h.ai.start_round({
          sites: { kind: "only", siteIds: [linkedin] },
          lookBack: [{ siteId: linkedin, days: 2 }],
        }),
      );
      const claimed = ok(
        await h.ai.claim_application({
          origin: { kind: "round", roundId, siteId: linkedin },
          job: job([LINKEDIN.view]),
          resolvedAsks: [],
        }),
      );
      if (claimed.kind !== "claimed") throw new Error(claimed.kind);
      const submitted: ToolInput<"confirm_application"> = {
        applicationId: claimed.applicationId,
        outcome: {
          kind: "submitted",
          successMarker: "Application sent",
          cvSent: { kind: "cv_variant", id: cv.id },
          pagePdf: { kind: "none" },
          formQuestions: [],
          help: [],
          textsSent: [],
        },
      };
      expect(err(await h.ai.confirm_application(submitted))).toMatchObject({
        code: "cv_not_usable",
        problem: "not_approved",
      });
      expect(h.services.web.approveCv(cv.id)).toBe("approved");
      expect(ok(await h.ai.confirm_application(submitted)).kind).toBe("applied");
    } finally {
      h.close();
    }
  });
});
