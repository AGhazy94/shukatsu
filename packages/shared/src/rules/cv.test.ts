import { describe, expect, it } from "vitest";
import { type FactId, ProfileFactsSchema } from "../domain";
import { SYNTHETIC_PROFILES, selectAll } from "../testing/profiles";
import { buildCv, cvFileName, factSource, fileStem, personStem } from "./cv";

const [mona, , layla, omar] = SYNTHETIC_PROFILES as unknown as [
  (typeof SYNTHETIC_PROFILES)[number],
  (typeof SYNTHETIC_PROFILES)[number],
  (typeof SYNTHETIC_PROFILES)[number],
  (typeof SYNTHETIC_PROFILES)[number],
];
const asSaved = { kind: "as_saved" } as const;
const build = (p = mona, selection = p.selection) =>
  buildCv(p.facts, { targetTitle: p.targetTitle, language: p.language, selection });
const cv = (p = mona, selection = p.selection) => {
  const out = build(p, selection);
  if (out.kind !== "cv") throw new Error(`expected a CV, got ${JSON.stringify(out)}`);
  return out;
};

describe("factSource", () => {
  const h = mona.facts.workHistory;
  const [nile] = h.jobs;
  it("names the profile section, the entry and the saved text of every fact a CV can print", () => {
    expect(factSource(h, nile?.achievements[1]?.id as FactId)).toEqual({
      section: "jobs",
      entry: "Senior Backend Engineer, Nilewave Labs",
      saved: "Led a team of four engineers.",
    });
    expect(factSource(h, nile?.id as FactId)).toEqual({
      section: "jobs",
      entry: "Senior Backend Engineer, Nilewave Labs",
      saved: "",
    });
    expect(factSource(h, h.projects[0]?.id as FactId)).toEqual({
      section: "projects",
      entry: "Open-source job queue",
      saved: "A Postgres-backed job queue used by three companies.",
    });
    expect(factSource(h, h.education[0]?.id as FactId)).toEqual({
      section: "education",
      entry: "BSc, Computer Science, Cairo University",
      saved: "",
    });
    expect(factSource(h, h.achievements[0]?.id as FactId)).toEqual({
      section: "achievements",
      entry: "AWS Certified Developer, Amazon Web Services",
      saved: "",
    });
  });

  it("returns null for a fact the profile no longer holds", () => {
    expect(factSource(h, "fact_gone0000" as FactId)).toBeNull();
  });
});

describe("synthetic profiles", () => {
  it("are profiles save_profile would accept", () => {
    for (const p of SYNTHETIC_PROFILES) expect(ProfileFactsSchema.safeParse(p.facts).error).toBeUndefined();
  });
});

describe("file names", () => {
  it("joins the name and target title with underscores, in any script", () => {
    expect(cvFileName(personStem(mona.facts.identity), "Backend Engineer")).toBe("Mona_Ali_Backend_Engineer.pdf");
    expect(cvFileName(personStem(layla.facts.identity), "Data Engineer (Retail)")).toBe(
      "ليلى_حسن_Data_Engineer_Retail.pdf",
    );
    expect(fileStem("  C++ / Node.js  ")).toBe("C_Node_js");
    expect(cvFileName("", "")).toBe("CV.pdf");
  });
});

describe("buildCv", () => {
  it("prints each job as title, company and place, then one date format, then its bullets", () => {
    const { document } = cv();
    expect(document.experience[0]).toEqual({
      title: "Senior Backend Engineer",
      where: "Nilewave Labs, Cairo",
      dates: "Jan 2022 – Present",
      bullets: ["Moved checkout to a queue; failed orders fell from 2% to 0.3%.", "Led a team of four engineers."],
    });
    expect(document.experience[1]?.dates).toBe("Mar 2019 – Dec 2021");
    expect(document.education[0]).toMatchObject({ where: "Cairo University", dates: "Sep 2014 – Jun 2018" });
    expect(document.contact).toEqual([
      "mona.ali@example.com",
      "+201000000001",
      "Cairo, Egypt",
      "https://www.linkedin.com/in/mona-ali-example",
    ]);
    expect(document.title).toBe("Mona Ali, Backend Engineer");
  });

  it("writes dates and the country in Arabic for an Arabic CV", () => {
    const { document } = cv(omar);
    expect(document.experience[0]?.dates).toBe("يوليو 2021 – حتى الآن");
    expect(document.contact).toContain("الإسكندرية، مصر");
  });

  it("prints only the facts chosen, in the order chosen", () => {
    const delta = mona.facts.workHistory.jobs[1];
    const one = delta?.achievements[0]?.id as FactId;
    const { document } = cv(mona, { ...mona.selection, facts: [{ factId: one, wording: asSaved }] });
    expect(document.experience.map((e) => e.title)).toEqual(["Backend Engineer"]);
    expect(document.projects).toEqual([]);
    expect(document.education).toEqual([]);
  });

  it("refuses a fact id or a skill the profile does not hold, and prints nothing", () => {
    const ghost = "fact_ghost" as FactId;
    expect(
      build(mona, {
        ...mona.selection,
        facts: [...mona.selection.facts, { factId: ghost, wording: asSaved }],
        skills: ["Node.js", "Rust"],
      }),
    ).toEqual({ kind: "unknown_facts", factIds: [ghost], skills: ["Rust"] });
  });

  it("names the gap when the profile has no name or email to print", () => {
    const facts = structuredClone(mona.facts);
    facts.identity.email = { state: "unanswered" };
    expect(buildCv(facts, { targetTitle: "x", language: "en", selection: selectAll(facts) })).toEqual({
      kind: "profile_gap",
      fields: ["identity.email"],
    });
  });

  it("returns every rewording so check_text can run on it, and prints the profile's spelling of a skill", () => {
    const bullet = mona.selection.facts[0]?.factId as FactId;
    const out = cv(mona, {
      headline: { kind: "reworded", text: "Payments Engineer" },
      summary: asSaved,
      facts: [{ factId: bullet, wording: { kind: "reworded", text: "Queued checkout; failed orders fell to 0.3%." } }],
      skills: ["node.JS"],
    });
    expect(out.rewordings).toEqual([
      { field: "selection.headline", text: "Payments Engineer", kind: "title" },
      { field: "selection.facts[0]", text: "Queued checkout; failed orders fell to 0.3%.", kind: "body" },
    ]);
    expect(out.document.headline).toBe("Payments Engineer");
    expect(out.document.skills).toEqual(["Node.js"]);
  });
});
