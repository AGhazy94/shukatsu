import { readFileSync } from "node:fs";
import { BUILTIN_SITES } from "../../apps/api/src/modules/sites/builtin-guides.ts";
import { EARLIER, SECTIONS } from "../capture/data.mjs";

/** `claim_application` calls and answers recorded from the real server by capture.mjs. */
export const recorded = JSON.parse(readFileSync(new URL("../capture/gate.json", import.meta.url), "utf8"));

/** What the demo needs to answer the recorded jobs with the gate's own rules. */
export function gateData() {
  // A duplicate answer names the earlier application; its links come from the capture's own seed.
  const seeded = Object.values(EARLIER).flat() as {
    job: { urls: string[]; employer: { name: string }; title: string };
  }[];
  const applied = new Map();
  for (const { output } of recorded.cases) {
    const reasons = output.result.reasons ?? [output.result.reason ?? {}];
    for (const reason of reasons)
      for (const found of [reason.existing ?? []].flat()) {
        const seed = seeded.find((s) => s.job.employer.name === found.company && s.job.title === found.title);
        if (!seed) throw new Error(`No seeded job for ${found.company}, ${found.title}`);
        const { urls, employer, title } = seed.job;
        const { applicationId: id, stage, since } = found;
        applied.set(id, { id, stage, since, job: { urls, employer, title } });
      }
  }
  return {
    today: recorded.capturedAt.slice(0, 10),
    rules: recorded.rulesInForce.rules,
    facts: { workRights: SECTIONS.workRights },
    applied: [...applied.values()],
    jobIdRules: BUILTIN_SITES.map((site) => ({ siteId: site.id, rule: site.content.jobId })),
    cases: recorded.cases.map((c: { id: string; site: string; input: { job: object } }) => ({
      id: c.id,
      site: c.site,
      job: c.input.job,
    })),
  };
}
