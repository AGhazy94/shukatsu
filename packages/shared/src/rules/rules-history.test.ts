import { describe, expect, it } from "vitest";
import type { AvoidList, IsoDate, Rules } from "../domain.js";
import { applyRuleChanges } from "./rule-changes.js";
import { avoidEdits, describeRulesChange } from "./rules-history.js";

const DAY = "2026-12-20" as IsoDate;

const base: Rules = {
  targets: {
    titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }],
    employmentTypes: ["full_time"],
    yearsAsk: { kind: "apply_anyway" },
    otherRoleAtCompany: "ask",
  },
  avoid: {
    titles: [{ text: "Intern", note: "", addedOn: DAY }],
    fields: [],
    companies: [{ name: "Cedar Analytics", status: { kind: "never" }, note: "", addedOn: DAY }],
    keywords: [],
  },
  places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
  pay: {
    floors: [{ currency: "AED" as never, period: "month", scope: { kind: "any" }, floor: 15000, ask: 18000 }],
    belowFloor: "skip",
    optionalSalaryFields: "leave_blank",
    currentSalary: { state: "unanswered" },
  },
  stack: { wanted: ["React"], refused: ["PHP"] },
  languages: { kind: "only", languages: ["en" as never] },
  writing: { coverLetters: "ask_each_time", essayAnswers: "ask_each_time", maxLetterWords: 150 },
  applyMode: "shortlist_only",
};

const edit = (change: (rules: Rules) => void): Rules => {
  const next = structuredClone(base);
  change(next);
  return next;
};

describe("describeRulesChange", () => {
  it("names the first version as such", () => {
    expect(describeRulesChange(null, base)).toEqual(["First rules saved"]);
  });

  it("says what moved in pay, with both figures", () => {
    const after = edit((r) => {
      (r.pay.floors[0] as { floor: number }).floor = 18000;
    });
    expect(describeRulesChange(base, after)).toEqual(["Pay floor for AED a month raised from 15,000 to 18,000"]);
  });

  it("names added and removed avoid entries and a company's status", () => {
    const after = edit((r) => {
      r.avoid.fields.push({ text: "Gambling", note: "", addedOn: DAY });
      r.avoid.titles = [];
      r.avoid.companies = [
        {
          name: "Cedar Analytics",
          status: { kind: "cooldown", until: "2027-03-01" as IsoDate },
          note: "",
          addedOn: DAY,
        },
      ];
    });
    expect(describeRulesChange(base, after)).toEqual([
      "“Intern” removed from avoided titles",
      "“Gambling” added to avoided fields and industries",
      "“Cedar Analytics” changed to cooldown until 2027-03-01",
    ]);
  });

  it("names titles, places, writing and apply mode changes", () => {
    const after = edit((r) => {
      r.targets.titles.push({ name: "React Engineer", wordings: [], searchAlone: true });
      r.places.remote = { kind: "open_to", countries: ["EG" as never, "AE" as never] };
      r.writing.coverLetters = "never";
      r.applyMode = "ask_before_each_submit";
    });
    expect(describeRulesChange(base, after)).toEqual([
      "“React Engineer” added to titles",
      "Remote changed to open to EG, AE",
      "Cover letters changed from “Ask each time” to “Never”",
      "Apply mode changed from “Shortlist only” to “Ask before each submit”",
    ]);
  });

  it("names stacks added and removed, the years limit and the posting languages", () => {
    const after = edit((r) => {
      r.stack = { wanted: ["React", "Node.js"], refused: ["Java"] };
      r.targets.yearsAsk = { kind: "skip_above", years: 6 };
      r.languages = { kind: "only", languages: ["en" as never, "ar" as never] };
    });
    expect(describeRulesChange(base, after)).toEqual([
      "Jobs asking for over 6 years: skip",
      "“Node.js” added to wanted stacks",
      "“PHP” removed from refused stacks",
      "“Java” added to refused stacks",
      "Posting languages changed to en, ar",
    ]);
    const anyLanguage = edit((r) => {
      r.languages = { kind: "any" };
    });
    expect(describeRulesChange(after, anyLanguage)).toContain("Posting languages: any");
  });

  it("says what a round does with another role at a company applied to", () => {
    const apply = edit((r) => {
      r.targets.otherRoleAtCompany = "apply";
    });
    expect(describeRulesChange(base, apply)).toEqual([
      "Another role at a company you applied to: apply without asking",
    ]);
    expect(describeRulesChange(apply, base)).toEqual([
      "Another role at a company you applied to: ask once per company in a round",
    ]);
  });

  it("says so when a version changed nothing", () => {
    expect(describeRulesChange(base, structuredClone(base))).toEqual(["No change"]);
  });
});

describe("avoidEdits", () => {
  const apply = (avoid: AvoidList) => {
    const out = applyRuleChanges(base, avoidEdits(base.avoid, avoid), DAY);
    if (!out.ok) throw new Error(out.problem);
    return out.rules.avoid;
  };

  it("turns an edited list into single-entry changes that rebuild it", () => {
    const after: AvoidList = {
      titles: [],
      fields: [{ text: "Gambling", note: "", addedOn: DAY }],
      keywords: [{ text: "commission only", note: "", addedOn: DAY }],
      companies: [
        { name: "Cedar Analytics", status: { kind: "former_employer" }, note: "", addedOn: DAY },
        { name: "شركة النخبة", status: { kind: "never" }, note: "", addedOn: DAY },
      ],
    };
    const changes = avoidEdits(base.avoid, after);
    expect(changes).toEqual([
      { change: "avoid_remove", list: "titles", text: "Intern" },
      { change: "avoid_add", list: "fields", text: "Gambling", note: "" },
      { change: "avoid_add", list: "keywords", text: "commission only", note: "" },
      { change: "avoid_add_company", name: "Cedar Analytics", status: { kind: "former_employer" }, note: "" },
      { change: "avoid_add_company", name: "شركة النخبة", status: { kind: "never" }, note: "" },
    ]);
    expect(apply(after)).toEqual(after);
  });

  it("sends nothing when nothing changed", () => {
    expect(avoidEdits(base.avoid, structuredClone(base.avoid))).toEqual([]);
  });

  it("removes a company that left the list", () => {
    expect(avoidEdits(base.avoid, { ...base.avoid, companies: [] })).toEqual([
      { change: "avoid_remove", list: "companies", text: "Cedar Analytics" },
    ]);
  });
});
