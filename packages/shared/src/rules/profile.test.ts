import { describe, expect, it } from "vitest";
import { STAGES, type UtcDateTime } from "../domain";
import { sampleRules } from "../testing/rules";
import { canMoveStage, emptyProfileFacts, profileGaps } from "./profile";

describe("canMoveStage", () => {
  const hiring = ["applied", "assessment", "interview", "offer", "rejected", "withdrawn"] as const;
  it("follows the database trigger's table", () => {
    const allowed = STAGES.flatMap((from) =>
      STAGES.filter((to) => canMoveStage(from, to)).map((to) => `${from}>${to}`),
    );
    expect(allowed).toEqual([
      "saved>submitting",
      "saved>applied",
      "submitting>saved",
      "submitting>applied",
      ...hiring.flatMap((from) => hiring.filter((to) => to !== from).map((to) => `${from}>${to}`)),
    ]);
  });

  it("never lets an applied job go back to a stage it could be sent from again", () => {
    for (const from of hiring) {
      expect(canMoveStage(from, "saved")).toBe(false);
      expect(canMoveStage(from, "submitting")).toBe(false);
    }
  });
});

describe("profileGaps", () => {
  it("lists unanswered facts and unconfirmed sections in interview order, and every rules section when none are set", () => {
    const gaps = profileGaps(emptyProfileFacts(), { state: "not_set" }, false);
    expect(gaps[0]).toEqual({ section: "identity", field: "fullName" });
    expect(gaps).toContainEqual({ section: "identity", field: "review" });
    expect(gaps.filter((g) => g.field === "review").map((g) => g.section)).toEqual([
      "identity",
      "workHistory",
      "skills",
      "workRights",
      "availability",
      "references",
      "formHabits",
      "targets",
      "avoid",
      "places",
      "pay",
      "stack",
      "languages",
      "writing",
      "applyMode",
      "sites",
    ]);
  });

  it("does not count declined facts or confirmed sections", () => {
    const facts = emptyProfileFacts();
    facts.identity.dateOfBirth = { state: "declined" };
    facts.reviewed.identity = { state: "confirmed", at: "2026-12-20T00:00:00.000Z" as UtcDateTime };
    const gaps = profileGaps(facts, { state: "set", rules: sampleRules() }, true);
    expect(gaps).not.toContainEqual({ section: "identity", field: "dateOfBirth" });
    expect(gaps).not.toContainEqual({ section: "identity", field: "review" });
    expect(gaps).toContainEqual({ section: "identity", field: "fullName" });
    expect(gaps).toContainEqual({ section: "pay", field: "currentSalary" });
    expect(gaps.some((g) => g.section === "targets" || g.section === "sites")).toBe(false);
  });
});
