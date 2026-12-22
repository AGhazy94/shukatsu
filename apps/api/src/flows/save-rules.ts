import { type Actor, RULES_SECTIONS, type RuleChange, type Rules, type RulesSection } from "@shukatsu/shared/domain";
import { applyRuleChanges, classifyRuleChange } from "@shukatsu/shared/rules/rule-changes";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { Database } from "@/lib/db/database";
import { appendRules, readRules } from "@/modules/profile/profile.service";
import { openRoundId } from "@/modules/rounds/rounds.service";
import { dropDeadAnswers } from "./answer-facts";

const SECTION_OF: Partial<Record<RuleChange["change"], RulesSection>> = {
  set_targets: "targets",
  set_avoid: "avoid",
  set_places: "places",
  set_pay: "pay",
  set_stack: "stack",
  set_languages: "languages",
  set_writing: "writing",
  set_apply_mode: "applyMode",
};

/** Applies changes one at a time, so a refusal names the change that failed. */
function applyEach(rules: Rules, changes: readonly RuleChange[], today: Parameters<typeof applyRuleChanges>[2]) {
  let next = rules;
  for (const [index, change] of changes.entries()) {
    const result = applyRuleChanges(next, [change], today);
    if (!result.ok) return { ok: false as const, index, problem: result.problem };
    next = result.rules;
  }
  return { ok: true as const, rules: next };
}

/** The first rules: every `set_*` section must be present; later changes in the list apply on top. */
function firstRules(
  changes: readonly RuleChange[],
): { ok: true; rules: Rules } | { ok: false; missing: RulesSection[] } {
  const sections: Partial<Rules> = {};
  for (const change of changes) {
    const section = SECTION_OF[change.change];
    if (section && "value" in change) Object.assign(sections, { [section]: change.value });
  }
  const missing = RULES_SECTIONS.filter((section) => !(section in sections));
  return missing.length ? { ok: false, missing } : { ok: true, rules: sections as Rules };
}

export function saveRules(db: Database, actor: Actor, input: ToolInput<"save_rules">): ToolOutcome<"save_rules"> {
  return db.write((w) => {
    const now = db.now();
    const today = now.slice(0, 10) as Parameters<typeof applyRuleChanges>[2];
    const current = readRules(w);
    const stale = {
      error: {
        code: "stale_rules_version",
        message: "The rules changed since you read them. Read them again.",
        current,
      },
    } as const;
    let next: Rules;
    let changeKind: "first" | "tightens" | "loosens";
    if (input.base.kind === "none") {
      if (current.state === "set") return stale;
      const first = firstRules(input.changes);
      if (!first.ok)
        return {
          error: {
            code: "first_rules_incomplete",
            message: `The first rules need every section; missing: ${first.missing.join(", ")}.`,
            missing: first.missing,
          },
        };
      const rest = input.changes.filter((c) => !SECTION_OF[c.change]);
      const applied = applyEach(first.rules, rest, today);
      if (!applied.ok)
        return {
          error: {
            code: "change_not_applicable",
            message: applied.problem,
            index: input.changes.indexOf(rest[applied.index] as RuleChange),
            problem: applied.problem,
          },
        };
      next = applied.rules;
      changeKind = "first";
    } else {
      if (current.state !== "set" || current.version !== input.base.version) return stale;
      const applied = applyEach(current.rules, input.changes, today);
      if (!applied.ok)
        return {
          error: {
            code: "change_not_applicable",
            message: applied.problem,
            index: applied.index,
            problem: applied.problem,
          },
        };
      next = applied.rules;
      changeKind = classifyRuleChange(current.rules, next);
      const roundId = openRoundId(w);
      if (changeKind === "loosens" && actor === "ai" && roundId)
        return {
          error: {
            code: "loosening_refused_during_round",
            message:
              "This change loosens the rules while a round is open. Finish the round, or make the change in the app.",
            roundId,
          },
        };
    }
    const version = appendRules(w, {
      rules: next,
      source: actor === "ai" ? "ai" : "app",
      note: input.userSaid,
      changeKind,
      now,
    });
    dropDeadAnswers(w);
    return { result: { kind: "saved", version, changeKind } };
  });
}
