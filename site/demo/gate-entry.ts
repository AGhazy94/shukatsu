import type { IsoDate, JobIdRule, JobSeen, NormalisedText, Rules, SiteId } from "../../packages/shared/src/domain.ts";
import {
  checkRules,
  classifyDuplicate,
  decideClaim,
  type ExistingApplication,
} from "../../packages/shared/src/rules/claim.ts";
import {
  isHiddenEmployer,
  keysForUrls,
  normaliseCompany,
  normaliseTitle,
  normaliseUrl,
} from "../../packages/shared/src/rules/identity.ts";
import { normaliseForMatch } from "../../packages/shared/src/rules/text.ts";

type Applied = { id: string; stage: string; since: string; job: Pick<JobSeen, "urls" | "employer" | "title"> };
type Facts = Parameters<typeof checkRules>[1];
type IdRules = readonly { siteId: SiteId; rule: JobIdRule }[];

function identify(idRules: IdRules, job: Pick<JobSeen, "urls" | "employer" | "title">) {
  const company = job.employer.kind === "named" ? job.employer.name : job.employer.shownAs;
  const employerHidden = job.employer.kind === "hidden" || isHiddenEmployer(company);
  return {
    keys: keysForUrls(idRules, job.urls).keys,
    urlNorms: [...new Set(job.urls.map(normaliseUrl))],
    employerHidden,
    company,
    companyNorm: (employerHidden ? "" : normaliseCompany(company)) as NormalisedText,
    titleNorm: (normaliseTitle(job.title) || normaliseForMatch(job.title) || job.title.toLowerCase()) as NormalisedText,
  };
}

function existingRow(idRules: IdRules, applied: Applied): ExistingApplication {
  const id = identify(idRules, applied.job);
  return {
    id: applied.id,
    company: id.company,
    companyNorm: id.companyNorm,
    employerHidden: id.employerHidden,
    title: applied.job.title,
    titleNorm: id.titleNorm,
    stage: applied.stage,
    since: applied.since,
    keys: id.keys,
    urlNorms: id.urlNorms,
  } as ExistingApplication;
}

/** The gate's answer for one job, as `claim_application` gives it, with nothing stored. */
export function gate(input: {
  rules: Rules;
  facts: Facts;
  job: JobSeen;
  applied: Applied[];
  today: string;
  jobIdRules: IdRules;
}) {
  const job = { employment: { kind: "not_stated" as const }, ...input.job };
  const id = identify(input.jobIdRules, job);
  const decision = decideClaim({
    duplicate: classifyDuplicate(
      { keys: id.keys, urlNorms: id.urlNorms, employer: job.employer, title: job.title },
      input.applied.map((row) => existingRow(input.jobIdRules, row)),
    ),
    rules: checkRules(input.rules, input.facts, job, input.today as IsoDate),
    cap: { kind: "under" },
    resolved: [],
    passedInRound: [],
    otherRoleAtCompany: input.rules.targets.otherRoleAtCompany,
  });
  if (decision.kind === "blocked") return { kind: "blocked" as const, reason: decision.reason };
  if (decision.kind === "ask") return { kind: "ask" as const, reasons: decision.reasons };
  return { kind: "claimed" as const };
}
