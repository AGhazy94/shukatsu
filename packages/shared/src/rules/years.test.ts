import { describe, expect, it } from "vitest";
import { yearsAsked } from "./years";

const clear = (asked: number) => ({ asked, hedged: false });

describe("yearsAsked", () => {
  it.each([
    ["6+ years of experience with React", 6],
    ["Minimum of 7 years in a similar role", 7],
    ["5-8 years", 5],
    ["5–8 yrs building web apps", 5],
    ["Experience: 3 to 5 years", 3],
    ["10 to 12 years of professional experience", 10],
    ["3 or more years of experience", 3],
    ["At least 4 years", 4],
    ["1 year of experience", 1],
    ["You have 5 years or more in frontend work", 5],
    ["خبرة من ٣ إلى ٥ سنوات في تطوير الواجهات", 3],
    ["خبرة لا تقل عن ٧ سنوات", 7],
    ["۶+ سنوات خبرة", 6],
    ["خبرة 4 سنوات على الأقل", 4],
  ])("reads %j as %i years", (text, asked) => {
    expect(yearsAsked(text)).toEqual([clear(asked)]);
  });

  it.each([
    "Posted 3 days ago",
    "13 days ago",
    "Founded 3 years ago",
    "We have been in business for 20 years",
    "Candidates aged 25-35 years",
    "Must be under 30 years old",
    "نشرت منذ 3 سنوات",
    "منذ ٣ أيام",
    "Job reference: FB-L11",
    "Salary: EGP 70,000 per month",
    "five years of experience",
  ])("reads no years ask in %j", (text) => {
    expect(yearsAsked(text)).toEqual([]);
  });

  it("names the level a years ask belongs to, when the posting hires at more than one", () => {
    const levels =
      "Full-Stack Developer (Mid-level): 3–6 years. Owns modules.\nSenior Full-Stack Developer: 6+ years. Leads.";
    expect(yearsAsked(levels)).toEqual([
      { asked: 3, hedged: false, level: "mid" },
      { asked: 6, hedged: false, level: "senior" },
    ]);
    expect(yearsAsked("Senior Frontend Developer: 8+ years")).toEqual([clear(8)]);
    expect(yearsAsked("Junior and senior people welcome.\n2+ years with React\n6+ years overall")).toEqual([
      clear(2),
      clear(6),
    ]);
  });

  it("marks a hedged ask and reads every ask in a posting", () => {
    expect(yearsAsked("8+ years preferred")).toEqual([{ asked: 8, hedged: true }]);
    expect(yearsAsked("2+ years with React.\n6+ years of experience overall")).toEqual([clear(2), clear(6)]);
  });
});
