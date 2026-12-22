import type { IsoDate, RuleChange, Rules, RulesSection } from "@shukatsu/shared/domain";
import { applyRuleChanges } from "@shukatsu/shared/rules/rule-changes";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queries";

export const FIRST_SECTIONS = [
  { key: "titles", title: "Titles", asks: true },
  { key: "employment", title: "Job types", asks: true },
  { key: "years", title: "Years asked", asks: false },
  { key: "otherRole", title: "Repeat companies", asks: false },
  { key: "stack", title: "Stack", asks: false },
  { key: "languages", title: "Posting language", asks: false },
  { key: "places", title: "Places and work modes", asks: true },
  { key: "pay", title: "Pay floors", asks: true },
  { key: "avoid", title: "Avoid list", asks: false },
  { key: "applyMode", title: "Apply mode", asks: true },
  { key: "writing", title: "Writing", asks: true },
] as const;
export type FirstSection = (typeof FIRST_SECTIONS)[number]["key"];

type RulesDraft = { rules: Rules; answered: readonly FirstSection[] };

/** Types need a value everywhere; a section that `asks` never shows its own until the user has answered it. */
const EMPTY: RulesDraft = {
  rules: {
    targets: {
      titles: [],
      employmentTypes: ["full_time"],
      yearsAsk: { kind: "apply_anyway" },
      otherRoleAtCompany: "ask",
    },
    avoid: { titles: [], fields: [], companies: [], keywords: [] },
    places: { remote: { kind: "not_wanted" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
    pay: {
      floors: [],
      belowFloor: "ask",
      optionalSalaryFields: "leave_blank",
      currentSalary: { state: "unanswered" },
    },
    stack: { wanted: [], refused: [] },
    languages: { kind: "any" },
    writing: { coverLetters: "ask_each_time", essayAnswers: "ask_each_time", maxLetterWords: 100 },
    applyMode: "shortlist_only",
  },
  answered: [],
};

/** The first rules being set in the app. Kept in memory only; anything that empties the app empties it too. */
export function useRulesDraft() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: queryKeys.rulesDraft,
    queryFn: () => EMPTY,
    initialData: EMPTY,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });
  return {
    draft: data,
    /** Puts one section's changes in the draft and marks it answered; the problem, or null. */
    keep(section: FirstSection, changes: RuleChange[]): string | null {
      const before = queryClient.getQueryData<RulesDraft>(queryKeys.rulesDraft) ?? EMPTY;
      const next = applyRuleChanges(before.rules, changes, new Date().toLocaleDateString("en-CA") as IsoDate);
      if (!next.ok) return next.problem;
      queryClient.setQueryData<RulesDraft>(queryKeys.rulesDraft, {
        rules: next.rules,
        answered: [...new Set([...before.answered, section])],
      });
      return null;
    },
    clear: () => queryClient.removeQueries({ queryKey: queryKeys.rulesDraft }),
  };
}

/** Every section as its own change: what a first `save_rules` must send. */
export function everySection(rules: Rules): RuleChange[] {
  const changes: { [S in RulesSection]: RuleChange } = {
    targets: { change: "set_targets", value: rules.targets },
    avoid: { change: "set_avoid", value: rules.avoid },
    places: { change: "set_places", value: rules.places },
    pay: { change: "set_pay", value: rules.pay },
    stack: { change: "set_stack", value: rules.stack },
    languages: { change: "set_languages", value: rules.languages },
    writing: { change: "set_writing", value: rules.writing },
    applyMode: { change: "set_apply_mode", value: rules.applyMode },
  };
  return Object.values(changes);
}
