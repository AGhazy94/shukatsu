// Type imports only, so plain Node scripts (verify-shukatsu, the fake board) can import this .ts file as it is.
import type { IsoDate, RuleChange, Rules, RulesSection } from "../domain.js";

/** The `set_*` change for each section; a new section fails typecheck here until it has one. */
const SET_CHANGE = {
  targets: "set_targets",
  avoid: "set_avoid",
  places: "set_places",
  pay: "set_pay",
  stack: "set_stack",
  languages: "set_languages",
  writing: "set_writing",
  applyMode: "set_apply_mode",
} as const satisfies { [S in RulesSection]: Extract<RuleChange, { value: Rules[S] }>["change"] };

export const today = "2026-12-20" as IsoDate;

/** A complete, valid rules version: one target title, nothing avoided, remote anywhere or in person in Egypt. */
export function sampleRules(overrides: Partial<Rules> = {}): Rules {
  return {
    targets: {
      titles: [{ name: "Frontend Engineer", wordings: ["React Developer"], searchAlone: true }],
      employmentTypes: ["full_time"],
      yearsAsk: { kind: "apply_anyway" },
      otherRoleAtCompany: "ask",
    },
    avoid: { titles: [], fields: [], companies: [], keywords: [] },
    places: {
      remote: { kind: "anywhere" },
      inPerson: [{ country: "EG" as never, modes: ["hybrid", "onsite"], cities: [] }],
      residencyLocked: "ask",
      remoteSearchIn: [],
    },
    pay: { floors: [], belowFloor: "ask", optionalSalaryFields: "leave_blank", currentSalary: { state: "unanswered" } },
    stack: { wanted: [], refused: [] },
    languages: { kind: "any" },
    writing: { coverLetters: "ask_each_time", essayAnswers: "ask_each_time", maxLetterWords: 150 },
    applyMode: "ask_before_each_submit",
    ...overrides,
  };
}

/** Every section as its `set_*` change: what a first `save_rules` must send. */
export const firstRulesChanges = (rules: Rules): RuleChange[] =>
  (Object.keys(SET_CHANGE) as RulesSection[]).map(
    (section) => ({ change: SET_CHANGE[section], value: rules[section] }) as RuleChange,
  );

/** A first `save_rules` input for these rules. */
export const firstRulesInput = (rules: Rules = sampleRules(), userSaid = "These are my rules.") => ({
  base: { kind: "none" as const },
  changes: firstRulesChanges(rules),
  userSaid,
});
