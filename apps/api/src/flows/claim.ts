import { rmSync } from "node:fs";
import { join } from "node:path";
import {
  type Actor,
  type BlockReason,
  type IsoDate,
  type RoundId,
  RULES_SECTIONS,
  type ScreeningId,
  type SiteId,
  type UtcDateTime,
} from "@shukatsu/shared/domain";
import { checkRules, classifyDuplicate, decideClaim, savedRowsFor } from "@shukatsu/shared/rules/claim";
import { normaliseUrl } from "@shukatsu/shared/rules/identity";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { DataFolder } from "@/lib/data-folder";
import type { Database, Reader } from "@/lib/db/database";
import {
  claimsSince,
  existingFor,
  identify,
  insertClaim,
  keptFirst,
  leftInRound,
} from "@/modules/applications/applications.service";
import { resumeForJob } from "@/modules/cv/cv.service";
import { claimRoundLeftover, moveLeads } from "@/modules/leads/leads.service";
import { readProfile, readRules } from "@/modules/profile/profile.service";
import { findRound, findRoundSite } from "@/modules/rounds/rounds.service";
import {
  askedJob,
  citedAsks,
  companyWarning,
  passedInRound,
  recordScreening,
  resolveAsks,
  type ScreenedJob,
} from "@/modules/screenings/screenings.service";
import { findSite, jobIdRules } from "@/modules/sites/sites.service";

const DAY_MS = 86_400_000;
const shift = (at: UtcDateTime, ms: number) => new Date(Date.parse(at) + ms).toISOString() as UtcDateTime;

/** Whether the site's claims in the last 24 hours have reached its daily cap, and when the oldest drops out. */
function dailyCap(
  r: Reader,
  siteId: SiteId | null,
  now: UtcDateTime,
): { kind: "under" } | { kind: "reached"; reason: Extract<BlockReason, { code: "daily_cap" }> } {
  const site = siteId ? findSite(r, siteId) : null;
  if (!site) return { kind: "under" };
  const claims = claimsSince(r, site.id, shift(now, -DAY_MS));
  if (claims.count < site.pacing.dailyApplyCap) return { kind: "under" };
  const freeAt = shift(claims.oldest ?? now, DAY_MS);
  return { kind: "reached", reason: { code: "daily_cap", siteId: site.id, cap: site.pacing.dailyApplyCap, freeAt } };
}

/**
 * The gate, in one BEGIN IMMEDIATE transaction: duplicates, the rules in force and the site's cap give one verdict,
 * saved as a screening. On `claimed` the application goes to `submitting` with its posting snapshot, URLs and site
 * job ids in the same commit, so two clients working one job send one application.
 */
export function claimApplication(
  db: Database,
  folder: DataFolder,
  actor: Actor,
  input: ToolInput<"claim_application">,
): ToolOutcome<"claim_application"> {
  const now = db.now();
  let orphanPdfs: string[] = [];
  const attempt = () =>
    db.write((w): ToolOutcome<"claim_application"> => {
      orphanPdfs = [];
      const current = readRules(w);
      if (current.state !== "set")
        return {
          error: {
            code: "not_onboarded",
            message: "No rules are saved yet. Run onboarding first.",
            missing: [...RULES_SECTIONS],
          },
        };
      const { origin } = input;
      const job = input.job ?? (input.askedAs ? askedJob(w, input.askedAs) : null);
      if (!job)
        return {
          error: {
            code: "ask_not_for_this_job",
            message: "No job is kept under this ask. Call again with the whole job in `job`.",
            screeningId: input.askedAs as ScreeningId,
            problem: "unknown",
          },
        };
      let roundId: RoundId | null = null;
      let originSite: SiteId | null = null;
      if (origin.kind === "round") {
        if (!findRound(w, origin.roundId)?.open)
          return { error: { code: "round_not_open", message: "This round is not open.", roundId: origin.roundId } };
        const site = findRoundSite(w, origin.roundId, origin.siteId);
        if (site?.state.state !== "pending")
          return {
            error: {
              code: "site_not_pending_in_round",
              message: "This site is not being searched in this round.",
              roundId: origin.roundId,
              siteId: origin.siteId,
              state: site ? (site.state.state as "finished" | "stopped") : "absent",
            },
          };
        roundId = origin.roundId;
        originSite = origin.siteId;
      } else if (origin.kind === "site") {
        if (!findSite(w, origin.siteId))
          return { error: { code: "not_found", message: "No site has this id.", what: "site", id: origin.siteId } };
        originSite = origin.siteId;
      }

      const identity = identify(jobIdRules(w), job);
      const siteId = originSite ?? identity.keys[0]?.siteId ?? null;
      const key = identity.keys.find((k) => k.siteId === siteId) ?? null;
      const url = job.urls[0] as (typeof job.urls)[number];
      const screened: ScreenedJob = {
        siteId,
        siteJobId: key?.siteJobId ?? null,
        url,
        urlNorm: normaliseUrl(url),
        company: identity.company,
        title: identity.title,
      };
      const cited = citedAsks(w, input.resolvedAsks, screened);
      if (cited.kind === "problem")
        return {
          error: {
            code: "ask_not_for_this_job",
            message: "A cited ask is not an open ask for this job. Claim without it, and ask the user again.",
            screeningId: cited.screeningId,
            problem: cited.problem,
          },
        };

      const facts = readProfile(w).facts;
      const existing = existingFor(w, identity);
      const decision = decideClaim({
        duplicate: classifyDuplicate(
          { keys: identity.keys, urlNorms: identity.urlNorms, employer: job.employer, title: job.title },
          existing,
        ),
        rules: checkRules(
          current.rules,
          { workRights: facts.workRights, skills: facts.skills },
          job,
          now.slice(0, 10) as IsoDate,
        ),
        cap: dailyCap(w, siteId, now),
        resolved: cited.asks,
        passedInRound: roundId ? passedInRound(w, roundId) : [],
        otherRoleAtCompany: current.rules.targets.otherRoleAtCompany,
        companyWarning: identity.employerHidden ? undefined : companyWarning(w, identity.company),
        titleFits: input.titleFits !== undefined,
        leftForUser: roundId ? leftInRound(w, savedRowsFor(identity, existing), roundId) : undefined,
      });

      const rulesVersion = current.version;
      const screening = { roundId, job: screened, rulesVersion, now };
      if (decision.kind === "blocked") {
        const screeningId = recordScreening(w, {
          ...screening,
          detail: { outcome: "blocked", reason: decision.reason },
          applicationId: null,
        });
        return { result: { kind: "blocked", screeningId, reason: decision.reason, rulesVersion } };
      }
      if (decision.kind === "ask") {
        const [first, ...rest] = decision.reasons;
        if (!first) throw new Error("decideClaim asked with no reason");
        const reasons = [first, ...rest];
        const screeningId = recordScreening(w, {
          ...screening,
          detail: { outcome: "ask", reasons },
          applicationId: null,
          seen: job,
        });
        return { result: { kind: "ask", screeningId, reasons, rulesVersion } };
      }
      const takeOver = keptFirst(w, savedRowsFor(identity, existing));
      const [kept, ...others] = takeOver;
      if (kept) for (const other of others) moveLeads(w, other, kept);
      const claim = insertClaim(w, {
        job,
        identity,
        takeOver,
        siteId,
        roundId,
        rulesVersion,
        actor,
        now,
      });
      const screeningId = recordScreening(w, {
        ...screening,
        detail: { outcome: "claimed" },
        applicationId: claim.application.id,
      });
      resolveAsks(w, decision.usedAsks, screeningId);
      orphanPdfs = claim.orphanPdfs;
      if (siteId && key) claimRoundLeftover(w, siteId, key.siteJobId, claim.application.id);
      return {
        result: {
          kind: "claimed",
          applicationId: claim.application.id,
          screeningId,
          revision: claim.application.revision,
          postingId: claim.postingId,
          rulesVersion,
          beforeSubmit: current.rules.applyMode === "submit_when_rules_match" ? "submit" : "ask_user",
          tookOverSavedJob: claim.tookOver,
          resume: resumeForJob(w, folder, job.title),
          siteJobIds: claim.siteJobIds,
        },
      };
    });
  let outcome: ToolOutcome<"claim_application">;
  try {
    outcome = attempt();
  } catch (error) {
    // A writer that skipped the check (an older version) took the key or URL first: asked again, the gate sees its row.
    if (!/UNIQUE constraint failed: application_(keys|urls)/.test(String(error))) throw error;
    outcome = attempt();
  }
  for (const file of orphanPdfs) rmSync(join(folder.postings, file), { force: true });
  return outcome;
}
