import type { Actor, ProfileFacts, ProfileSection } from "@shukatsu/shared/domain";
import { PROFILE_SECTIONS } from "@shukatsu/shared/domain";
import { newlyDeclined, profileGaps } from "@shukatsu/shared/rules/profile";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { DataFolder } from "@/lib/data-folder";
import type { Database } from "@/lib/db/database";
import { listAnswers } from "@/modules/answers/answers.service";
import { factIdsInApprovedCvs, listCvVariants, listResumeFiles } from "@/modules/cv/cv.service";
import { readProfile, readRules, writeProfile } from "@/modules/profile/profile.service";
import { latestGuide, listSites } from "@/modules/sites/sites.service";
import { dropDeadAnswers } from "./answer-facts";

/** Every fact id in the work history, in order, duplicates included. */
function factIds(facts: ProfileFacts): string[] {
  const h = facts.workHistory;
  return [
    ...h.jobs.flatMap((j) => [j.id, ...j.achievements.map((a) => a.id)]),
    ...h.projects.flatMap((p) => [p.id, ...p.achievements.map((a) => a.id)]),
    ...h.education.map((e) => e.id),
    ...h.achievements.map((a) => a.id),
  ];
}

/** The profile parts asked for, with the résumé files and CVs the cv module keeps. */
export function getProfile(
  db: Database,
  folder: DataFolder,
  { parts }: ToolInput<"get_profile">,
): ToolOutcome<"get_profile"> {
  return db.read((r) => {
    const { revision, facts } = readProfile(r);
    const rules = readRules(r);
    const out = [...new Set(parts)].map((part) => {
      if (part === "rules") return { part, rules };
      if (part === "resumeFiles") return { part, resumeFiles: listResumeFiles(r, folder.resumes) };
      if (part === "cvVariants") return { part, cvVariants: listCvVariants(r, folder.cvs) };
      if (part === "answers") return { part, answers: listAnswers(r) };
      if (part === "gaps")
        return {
          part,
          gaps: profileGaps(
            facts,
            rules.state === "set" ? rules : { state: "not_set" },
            listSites(r).some((s) => s.enabled),
          ),
        };
      if (part === "sites")
        return {
          part,
          sites: listSites(r).map(({ id, name, homeUrl, origin, enabled }) => {
            const guide = latestGuide(r, id)?.review.state ?? "none";
            return { id, name, homeUrl, origin, enabled, guide };
          }),
        };
      return { part, value: facts[part], review: facts.reviewed[part] };
    });
    return { result: { kind: "profile", revision, parts: out as never } };
  });
}

/** Writes the sections sent; refuses a stale base, an AI's unquoted refusal, duplicate fact ids, and removing a fact an approved CV prints. */
export function saveProfile(db: Database, actor: Actor, input: ToolInput<"save_profile">): ToolOutcome<"save_profile"> {
  return db.write((w) => {
    const current = readProfile(w);
    if (current.revision !== input.baseRevision)
      return {
        error: {
          code: "stale_revision",
          message: "The profile changed since you read it. Read it again.",
          current: current.revision,
        },
      };
    const facts: ProfileFacts = structuredClone(current.facts);
    for (const write of input.sections) Object.assign(facts, { [write.section]: write.value });
    const quoted = new Set(input.declined?.map((d) => d.field));
    const unquoted = actor === "ai" ? newlyDeclined(current.facts, facts).filter((field) => !quoted.has(field)) : [];
    if (unquoted.length)
      return {
        error: {
          code: "decline_not_quoted",
          message:
            "Nothing was saved. Mark a fact as declined only when the user refused that one, with their words in `declined`. If they did not mention it, ask, or leave it unanswered.",
          fields: unquoted as [string, ...string[]],
        },
      };
    for (const section of input.confirm) facts.reviewed[section] = { state: "confirmed", at: db.now() };
    const ids = factIds(facts);
    const duplicates = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    if (duplicates.length)
      return {
        error: {
          code: "fact_ids_invalid",
          message: "Each fact needs its own id.",
          factIds: duplicates as never,
          problem: "duplicate",
        },
      };
    const kept = new Set(ids);
    const removed = [...factIdsInApprovedCvs(w)].filter((id) => !kept.has(id));
    if (removed.length)
      return {
        error: {
          code: "fact_ids_invalid",
          message: "An approved CV prints these facts; keep them or replace that CV first.",
          factIds: removed as never,
          problem: "removed_but_used_by_cv",
        },
      };
    const revision = writeProfile(w, current.revision, facts, db.now());
    dropDeadAnswers(w);
    const touched = new Set<ProfileSection>([...input.sections.map((s) => s.section), ...input.confirm]);
    return { result: { kind: "saved", revision, changed: PROFILE_SECTIONS.filter((s) => touched.has(s)) } };
  });
}
