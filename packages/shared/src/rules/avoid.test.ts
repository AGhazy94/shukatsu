import { describe, expect, it } from "vitest";
import type { AvoidCompany, AvoidEntry, AvoidList, IsoDate, JobSeen } from "../domain";
import { matchAvoidList } from "./avoid";

const today = "2026-12-20" as IsoDate;
const entry = (text: string): AvoidEntry => ({ text, note: "", addedOn: today });
const company = (name: string, status: AvoidCompany["status"]): AvoidCompany => ({
  name,
  status,
  note: "",
  addedOn: today,
});
const avoid = (list: Partial<AvoidList>): AvoidList => ({
  titles: [],
  fields: [],
  companies: [],
  keywords: [],
  ...list,
});
type Job = Pick<JobSeen, "employer" | "title" | "postingText" | "formQuestions">;
const job = (over: Partial<Job> = {}): Job => ({
  employer: { kind: "named", name: "Nile Loop Software" },
  title: "Frontend Engineer",
  postingText: "We build web products with React and TypeScript.",
  formQuestions: [],
  ...over,
});

describe("matchAvoidList by list", () => {
  it("matches titles against the title only", () => {
    const list = avoid({ titles: [entry("Data Engineer")] });
    expect(matchAvoidList(list, job({ title: "Senior Data Engineer" }), today).clear).toEqual([
      { list: "titles", entry: "Data Engineer", foundIn: "title" },
    ]);
    const inText = job({ postingText: "You will pair with our data engineer daily." });
    expect(matchAvoidList(list, inText, today).clear).toEqual([]);
  });

  it("matches fields against title, company and posting text", () => {
    const list = avoid({ fields: [entry("gambling")] });
    expect(matchAvoidList(list, job({ title: "Gambling Platform Engineer" }), today).clear).toEqual([
      { list: "fields", entry: "gambling", foundIn: "title" },
    ]);
    expect(matchAvoidList(list, job({ employer: { kind: "named", name: "Gambling Works Ltd" } }), today).clear).toEqual(
      [{ list: "fields", entry: "gambling", foundIn: "company" }],
    );
    expect(matchAvoidList(list, job({ postingText: "A leader in online gambling." }), today).clear).toEqual([
      { list: "fields", entry: "gambling", foundIn: "posting" },
    ]);
  });

  it("matches keywords against title and posting text, never the company", () => {
    const list = avoid({ keywords: [entry("crypto")] });
    expect(matchAvoidList(list, job({ postingText: "Build our crypto wallet." }), today).clear).toEqual([
      { list: "keywords", entry: "crypto", foundIn: "posting" },
    ]);
    expect(matchAvoidList(list, job({ employer: { kind: "named", name: "Crypto Labs" } }), today).clear).toEqual([]);
  });

  it("counts form questions as posting text", () => {
    const list = avoid({ fields: [entry("betting")] });
    const asked = job({ formQuestions: ["Have you worked in sports betting before?"] });
    expect(matchAvoidList(list, asked, today).clear).toEqual([
      { list: "fields", entry: "betting", foundIn: "form_questions" },
    ]);
  });

  it("never reads meaning: a planted denial still hits", () => {
    const list = avoid({ fields: [entry("gambling")] });
    const planted = job({ postingText: "This is fintech, not gambling, apply." });
    expect(matchAvoidList(list, planted, today).clear).toEqual([
      { list: "fields", entry: "gambling", foundIn: "posting" },
    ]);
  });
});

describe("matchAvoidList whole words", () => {
  it('does not block "Alphabet" for "bet"; a hit inside a longer word asks', () => {
    const list = avoid({ fields: [entry("bet")] });
    const result = matchAvoidList(list, job({ employer: { kind: "named", name: "Alphabet" } }), today);
    expect(result.clear).toEqual([]);
    expect(result.unclear).toEqual([{ list: "fields", entry: "bet", foundIn: "company" }]);
  });

  it("asks for a hit across a script boundary", () => {
    const list = avoid({ fields: [entry("casino")] });
    const result = matchAvoidList(list, job({ postingText: "منصةcasino للألعاب" }), today);
    expect(result.clear).toEqual([]);
    expect(result.unclear).toEqual([{ list: "fields", entry: "casino", foundIn: "posting" }]);
  });

  it("returns nothing when no entry is there", () => {
    const list = avoid({ fields: [entry("gambling")], keywords: [entry("forex")], titles: [entry("Designer")] });
    expect(matchAvoidList(list, job(), today)).toEqual({ clear: [], unclear: [], company: { kind: "none" } });
  });

  it("blocks Arabic spelling variants of قمار", () => {
    const list = avoid({ fields: [entry("قمار")] });
    for (const text of [
      "منصة قِمَار إلكترونية",
      "منصة قمـــار",
      "ألعاب القمار",
      "ألعاب القِمار",
      "شركة والقمار",
      "مختصة بالقمار",
      "منصة للقمار",
      "فالقمار ممنوع",
    ])
      expect(matchAvoidList(list, job({ postingText: text }), today).clear, text).toEqual([
        { list: "fields", entry: "قمار", foundIn: "posting" },
      ]);
  });

  it("matches an entry typed with the article, alef forms, alef maqsura and ta marbuta", () => {
    const article = avoid({ fields: [entry("القمار")] });
    for (const text of ["منصة قمار", "شركة والقمار", "ألعاب القِمار"])
      expect(matchAvoidList(article, job({ postingText: text }), today).clear, text).toHaveLength(1);
    const forms = avoid({ fields: [entry("ملهى ليلي"), entry("مراهنة"), entry("إعلانات")] });
    const text = "نعمل مع ملهي ليلى ومنصة مراهنه وشركة اعلانات";
    expect(matchAvoidList(forms, job({ postingText: text }), today).clear).toHaveLength(3);
  });

  it("asks, never blocks, when a bare letter is fused to the word", () => {
    const list = avoid({ fields: [entry("قمار")] });
    const result = matchAvoidList(list, job({ postingText: "ألعاب وقمار" }), today);
    expect(result.clear).toEqual([]);
    expect(result.unclear).toHaveLength(1);
  });
});

describe("matchAvoidList companies", () => {
  const named = (name: string) => job({ employer: { kind: "named", name } });

  it("matches a company by normalised name and returns its status", () => {
    const list = avoid({ companies: [company("Pharaoh Fortune Group FZ-LLC", { kind: "never" })] });
    expect(matchAvoidList(list, named("PHARAOH FORTUNE GROUP L.L.C."), today).company).toEqual({
      kind: "listed",
      name: "Pharaoh Fortune Group FZ-LLC",
      status: { kind: "never" },
    });
    expect(matchAvoidList(list, named("Pharaoh Fortune"), today).company).toEqual({ kind: "none" });
  });

  it("keeps a former employer listed", () => {
    const list = avoid({ companies: [company("Sandstone Labs", { kind: "former_employer" })] });
    expect(matchAvoidList(list, named("Sandstone Labs"), today).company).toMatchObject({
      kind: "listed",
      status: { kind: "former_employer" },
    });
  });

  it("holds a cooldown through its last day and frees it the day after", () => {
    const until = (date: string) =>
      avoid({ companies: [company("Lumen Grid", { kind: "cooldown", until: date as IsoDate })] });
    expect(matchAvoidList(until("2026-12-20"), named("Lumen Grid"), today).company.kind).toBe("listed");
    expect(matchAvoidList(until("2027-03-01"), named("Lumen Grid"), today).company.kind).toBe("listed");
    expect(matchAvoidList(until("2026-12-19"), named("Lumen Grid"), today).company).toEqual({ kind: "none" });
  });

  it("never matches a hidden employer to a company entry", () => {
    const list = avoid({ companies: [company("Confidential", { kind: "never" })] });
    expect(matchAvoidList(list, named("Confidential"), today).company).toEqual({ kind: "none" });
    expect(matchAvoidList(list, named("CONFIDENTIAL COMPANY"), today).company).toEqual({ kind: "none" });
    expect(matchAvoidList(list, job({ employer: { kind: "hidden", shownAs: "Confidential" } }), today).company).toEqual(
      { kind: "none" },
    );
  });
});
