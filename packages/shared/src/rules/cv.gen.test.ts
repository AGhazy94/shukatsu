import { describe, expect, it } from "vitest";
import type { CvSelection, FactId } from "../domain";
import { forAll } from "../testing/generate";
import { SYNTHETIC_PROFILES } from "../testing/profiles";
import { buildCv, type CvDocument } from "./cv";

/** Every text a CV may print as a line or bullet: the profile's own, or a rewording the selection carries. */
function allowedLines(p: (typeof SYNTHETIC_PROFILES)[number], selection: CvSelection) {
  const h = p.facts.workHistory;
  const texts = new Set<string>([
    ...h.jobs.flatMap((j) => [j.summary, ...j.achievements.map((a) => a.text)]),
    ...h.projects.flatMap((x) => [x.description, ...x.achievements.map((a) => a.text)]),
    ...h.education.map((e) => e.details),
    ...selection.facts.flatMap((f) => (f.wording.kind === "reworded" ? [f.wording.text] : [])),
  ]);
  const titles = new Set<string>([...h.jobs.map((j) => j.title), ...h.projects.map((x) => x.name)]);
  return { texts, titles };
}

const printedBullets = (d: CvDocument) => [...d.experience, ...d.projects, ...d.education].flatMap((e) => e.bullets);

describe("buildCv, generated", () => {
  it("never prints a fact outside the profile: an unknown id is refused, and every line printed is the profile's or a chosen rewording", () => {
    forAll(
      (r) => {
        const p = r.pick(SYNTHETIC_PROFILES);
        const ids = p.selection.facts.map((f) => f.factId);
        const picked = ids.filter(() => r.chance(0.5));
        const ghosts = r.chance(0.3) ? [`fact_ghost${r.int(5)}` as FactId] : [];
        const facts = [...picked, ...ghosts]
          .sort(() => (r.chance(0.5) ? 1 : -1))
          .map((factId) => ({
            factId,
            wording: r.chance(0.2)
              ? { kind: "reworded" as const, text: `Reworded ${r.int(1000)}` }
              : { kind: "as_saved" as const },
          }));
        const selection: CvSelection = {
          headline: { kind: "as_saved" },
          summary: { kind: "as_saved" },
          facts: facts.length ? facts : [{ factId: ids[0] as FactId, wording: { kind: "as_saved" } }],
          skills: p.selection.skills.filter(() => r.chance(0.5)),
        };
        return { name: p.name, selection, ghosts };
      },
      ({ name, selection, ghosts }) => {
        const p = SYNTHETIC_PROFILES.find((x) => x.name === name) as (typeof SYNTHETIC_PROFILES)[number];
        const out = buildCv(p.facts, { targetTitle: p.targetTitle, language: p.language, selection });
        const asked = new Set(selection.facts.map((f) => f.factId));
        const unknown = ghosts.filter((g) => asked.has(g));
        if (unknown.length) {
          expect(out).toEqual({ kind: "unknown_facts", factIds: unknown, skills: [] });
          return;
        }
        if (out.kind !== "cv") throw new Error(`expected a CV, got ${out.kind}`);
        const { texts, titles } = allowedLines(p, selection);
        for (const bullet of printedBullets(out.document)) expect(texts.has(bullet), bullet).toBe(true);
        for (const entry of [...out.document.experience, ...out.document.projects])
          expect(titles.has(entry.title), entry.title).toBe(true);
        expect(out.document.skills.every((s) => p.facts.skills.items.some((i) => i.name === s))).toBe(true);
      },
      300,
    );
  });
});
