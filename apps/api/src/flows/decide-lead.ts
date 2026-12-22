import type { Actor, JobSeen } from "@shukatsu/shared/domain";
import { isHiddenEmployer } from "@shukatsu/shared/rules/identity";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { Database } from "@/lib/db/database";
import { existingFor, identify, insertApplication, sameJob } from "@/modules/applications/applications.service";
import { findLead, leadPostingText, setDecision } from "@/modules/leads/leads.service";
import { jobIdRules } from "@/modules/sites/sites.service";

/** Saving a lead copies it, with its posting text, into the tracker in the same transaction. */
export function decideLead(
  db: Database,
  actor: Actor,
  input: ToolInput<"decide_job_match">,
): ToolOutcome<"decide_job_match"> {
  return db.write((w) => {
    const lead = findLead(w, input.leadId);
    if (!lead) return { error: { code: "not_found", message: "No lead has this id.", what: "lead", id: input.leadId } };
    if (input.decision === "skipped")
      return { result: { kind: "decided", lead: setDecision(w, lead.id, "skipped", null) } };
    if (lead.decision.kind === "saved")
      return { result: { kind: "decided", lead: setDecision(w, lead.id, "saved", lead.decision.applicationId) } };
    const postingText = leadPostingText(lead);
    if (!postingText)
      return {
        error: {
          code: "lead_has_no_posting",
          message: "This lead has no posting text yet; open it in a round.",
          leadId: lead.id,
        },
      };
    const job: JobSeen = {
      urls: [lead.url],
      employer: isHiddenEmployer(lead.company)
        ? { kind: "hidden", shownAs: lead.company }
        : { kind: "named", name: lead.company },
      title: lead.title,
      place: lead.place,
      pay: lead.pay,
      employment: { kind: "not_stated" },
      residency: { kind: "none_stated" },
      postingText,
      formQuestions: [],
    };
    const identity = identify(jobIdRules(w), job);
    const recorded = sameJob(existingFor(w, identity), identity);
    const applicationId = recorded
      ? recorded.application.id
      : insertApplication(w, {
          job,
          identity,
          as: { kind: "to_apply_later" },
          deadline: { kind: "none" },
          actor,
          now: db.now(),
        }).id;
    return { result: { kind: "decided", lead: setDecision(w, lead.id, "saved", applicationId) } };
  });
}
