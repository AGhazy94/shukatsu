import { describe, expect, it } from "vitest";
import type { JobSeen, TargetTitle } from "../domain";
import { forAll } from "../testing/generate";
import { sampleRules, today } from "../testing/rules";
import { checkRules } from "./claim";
import { emptyProfileFacts } from "./profile";
import { checkTitles } from "./title-check";

const target = (name: string, ...wordings: string[]): TargetTitle => ({ name, wordings, searchAlone: true });
const times = (n: number, title: string) => Array.from({ length: n }, () => title);

const past = [
  ...times(3, "Frontend Engineer"),
  ...times(2, "Full Stack Developer"),
  "Senior Full-Stack Developer (Remote)",
  "Sr. Full Stack Developer",
  "Product Engineer",
];

describe("checkTitles", () => {
  it("narrow titles: counts the applications missed and lists each title once, most frequent first", () => {
    expect(checkTitles([target("Frontend Engineer")], past)).toEqual({
      pastApplications: 8,
      matched: 3,
      missed: 5,
      missedTitles: [
        { title: "Full Stack Developer", count: 2 },
        { title: "Senior Full-Stack Developer (Remote)", count: 2 },
        { title: "Product Engineer", count: 1 },
      ],
      titlesLeftOut: 0,
    });
  });

  it("full titles: a wording counts as well as a name, and nothing is missed", () => {
    const full = [target("Frontend Engineer", "Product Engineer"), target("Full Stack Developer")];
    expect(checkTitles(full, past)).toEqual({
      pastApplications: 8,
      matched: 8,
      missed: 0,
      missedTitles: [],
      titlesLeftOut: 0,
    });
  });

  it("lists 50 missed titles and says how many more there are", () => {
    const many = Array.from({ length: 53 }, (_, i) => `Role ${i + 100}`);
    const check = checkTitles([target("Frontend Engineer")], [...many, "Role 152"]);
    expect(check.missed).toBe(54);
    expect(check.missedTitles).toHaveLength(50);
    expect(check.missedTitles[0]).toEqual({ title: "Role 152", count: 2 });
    expect(check.titlesLeftOut).toBe(3);
  });

  it("agrees with the gate: a title is missed exactly when a claim would ask title_not_targeted", () => {
    const words = ["Senior", "Sr.", "Frontend", "Front-End", "Full Stack", "Data", "Engineer", "Developer", "(Remote)"];
    forAll(
      (r) => {
        const phrase = () => Array.from({ length: 1 + r.int(3) }, () => r.pick(words)).join(" ");
        return { titles: [target(phrase(), phrase()), target(phrase())], jobTitle: phrase() };
      },
      ({ titles, jobTitle }) => {
        const rules = sampleRules();
        const job: JobSeen = {
          urls: ["https://acme.example/jobs/1" as never],
          employer: { kind: "named", name: "Acme" },
          title: jobTitle,
          place: { kind: "unclear" },
          pay: { kind: "not_stated" },
          employment: { kind: "not_stated" },
          residency: { kind: "none_stated" },
          postingText: "Build the product.",
          formQuestions: [],
        };
        const targets = { ...rules.targets, titles };
        const verdict = checkRules({ ...rules, targets }, emptyProfileFacts(), job, today);
        const asked = verdict.verdict === "ask" && verdict.reasons.some((x) => x.code === "title_not_targeted");
        expect(checkTitles(titles, [jobTitle]).missed).toBe(asked ? 1 : 0);
      },
    );
  });
});
