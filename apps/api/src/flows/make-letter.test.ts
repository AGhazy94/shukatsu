import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Revision } from "@shukatsu/shared/domain";
import { SYNTHETIC_PROFILES } from "@shukatsu/shared/testing/profiles";
import { firstRulesInput } from "@shukatsu/shared/testing/rules";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPdf } from "@/modules/cv/read-pdf";
import { chromeCandidates, findChrome } from "@/modules/cv/render-pdf";
import { writeProfile } from "@/modules/profile/profile.service";
import { createServices } from "@/services";
import { err, firstRules, type Harness, job, ok, openHarness, rules, T0 } from "../../test/round-fixtures";

const chrome = findChrome(chromeCandidates());
const withChrome = it.skipIf(chrome.kind !== "found");
vi.setConfig({ testTimeout: 90_000 });

const LETTER = "Hello Lumen Labs team,\n\nI build web apps in React & TypeScript.\nI can start in January.\n\nMona Ali";

let h: Harness;
beforeEach(() => {
  h = openHarness("letter");
  h.db.write((w) =>
    writeProfile(w, 1 as Revision, (SYNTHETIC_PROFILES[0] as (typeof SYNTHETIC_PROFILES)[number]).facts, T0),
  );
});
afterEach(() => h.close());

async function claimed(company = "Lumen Labs", id = "7") {
  const out = ok(
    await h.ai.claim_application({
      origin: { kind: "elsewhere" },
      job: job([`https://jobs.example.com/careers/${id}`], company),
      resolvedAsks: [],
    }),
  );
  if (out.kind !== "claimed") throw new Error(out.kind);
  return out.applicationId;
}

describe("make_letter", () => {
  withChrome(
    "prints the letter as a private PDF in the data folder, named for the person and the employer",
    async () => {
      ok(await h.ai.save_rules(firstRules));
      const applicationId = await claimed();
      const made = ok(await h.ai.make_letter({ applicationId, text: LETTER }));
      expect(made).toMatchObject({ kind: "printed", pages: 1, name: basename(made.path) });
      expect(made.name).toMatch(/^Mona_.*Cover_Letter_Lumen_Labs\.pdf$/);
      expect(made.path.startsWith(join(h.folder.root, "letters"))).toBe(true);
      expect(statSync(made.path).mode & 0o777).toBe(0o600);
      expect(statSync(dirname(made.path)).mode & 0o777).toBe(0o700);
      const read = await readPdf(new Uint8Array(readFileSync(made.path)));
      expect(JSON.stringify(read)).toContain("I build web apps in React & TypeScript.");

      const again = ok(await h.ai.make_letter({ applicationId, text: LETTER.replace("January", "February") }));
      expect(again.path).toBe(made.path);
      expect(JSON.stringify(await readPdf(new Uint8Array(readFileSync(again.path))))).toContain("February");

      await h.services.web.deleteEverything();
      expect(existsSync(made.path)).toBe(false);
    },
  );

  withChrome("keeps two jobs at one employer apart", async () => {
    ok(
      await h.ai.save_rules(
        firstRulesInput({ ...rules, targets: { ...rules.targets, otherRoleAtCompany: "apply" } }, "Apply to all."),
      ),
    );
    const first = ok(await h.ai.make_letter({ applicationId: await claimed(), text: LETTER }));
    const other = await h.ai.claim_application({
      origin: { kind: "elsewhere" },
      job: job(["https://jobs.example.com/careers/8"], "Lumen Labs", "Frontend Developer"),
      resolvedAsks: [],
    });
    const second = ok(other);
    if (second.kind !== "claimed") throw new Error(second.kind);
    expect(ok(await h.ai.make_letter({ applicationId: second.applicationId, text: LETTER })).path).not.toBe(first.path);
  });

  it("refuses a letter the writing rules fail, one the user does not allow, and an unknown job", async () => {
    ok(await h.ai.save_rules(firstRules));
    const applicationId = await claimed();
    expect(err(await h.ai.make_letter({ applicationId, text: "word ".repeat(600) }))).toMatchObject({
      code: "text_rules_failed",
      texts: [{ field: "text" }],
    });
    expect(err(await h.ai.make_letter({ applicationId: "app_zzzzzzzz" as never, text: LETTER }))).toMatchObject({
      code: "not_found",
      what: "application",
    });
  });

  it("refuses when the user never lets the AI write letters", async () => {
    ok(
      await h.ai.save_rules(
        firstRulesInput({ ...rules, writing: { ...rules.writing, coverLetters: "never" } }, "No letters."),
      ),
    );
    expect(err(await h.ai.make_letter({ applicationId: await claimed(), text: LETTER }))).toMatchObject({
      code: "writing_not_allowed",
      rule: "writing.coverLetters",
    });
  });

  it("says where it looked when Chrome is not there", async () => {
    ok(await h.ai.save_rules(firstRules));
    const unused = async (): Promise<never> => {
      throw new Error("not used");
    };
    const { db, folder } = h;
    const none = () => findChrome(["/nowhere/Google Chrome"]);
    const ai = createServices({ db, folder, fetch: unused, openApp: unused, chrome: none }).as("ai");
    expect(err(await ai.make_letter({ applicationId: await claimed(), text: LETTER }))).toMatchObject({
      code: "chrome_not_found",
      looked: ["/nowhere/Google Chrome"],
    });
  });
});
