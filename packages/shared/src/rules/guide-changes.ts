import type { HelpKind, SiteGuideContent } from "../domain.js";

/** What the user had to do, as a phrase that fits after "needed you for". */
export const HELP_LABELS: Record<HelpKind, string> = {
  sign_in: "sign in",
  bot_check: "bot check",
  captcha: "CAPTCHA",
  file_upload: "file upload",
  signature: "signature",
  address: "address",
  id_number: "ID number",
  assessment: "assessment",
  own_words_essay: "essay in your own words",
  consent: "consent",
  unknown_question: "unknown question",
  submit_approval: "approving the submit",
  verification: "email or code check",
  other: "something else",
};

const SYNTAX = { works: "works", unreliable: "unreliable", not_supported: "not supported" } as const;
const WORKS = { yes: "works", sometimes: "works sometimes", ignored_by_site: "ignored by the site" } as const;
const SHOWN_ON = { result_card: "the result card", job_page: "the job page", nowhere: "nowhere" } as const;

const quoted = (text: string) => `“${text}”`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "a", "a and b", "a, b and c" */
export function andList(items: readonly string[]): string {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** One plain line per part of a site guide that differs from the version before it; `before` is null for a first guide. */
export function describeGuideChange(before: SiteGuideContent | null, after: SiteGuideContent): string[] {
  if (!before) return ["First guide for this site"];
  const lines: string[] = [];
  if (before.searchUrl !== after.searchUrl) lines.push("Search address changed");
  if (before.querySyntax.booleanOr !== after.querySyntax.booleanOr)
    lines.push(`OR between words: now ${SYNTAX[after.querySyntax.booleanOr]}`);
  if (before.querySyntax.quotedPhrases !== after.querySyntax.quotedPhrases)
    lines.push(`Quoted phrases: now ${SYNTAX[after.querySyntax.quotedPhrases]}`);
  if (before.querySyntax.notes !== after.querySyntax.notes) lines.push("Search syntax notes changed");

  const params = new Map(before.parameters.map((p) => [p.name, p]));
  for (const p of [...after.parameters].sort((a, b) => a.name.localeCompare(b.name))) {
    const was = params.get(p.name);
    if (!was) lines.push(`Parameter ${quoted(p.name)} added`);
    else if (was.works !== p.works) lines.push(`Parameter ${quoted(p.name)} now ${WORKS[p.works]}`);
    else if (was.does !== p.does || was.example !== p.example) lines.push(`Parameter ${quoted(p.name)} changed`);
    else if (was.lastVerified !== p.lastVerified)
      lines.push(`Parameter ${quoted(p.name)} verified again on ${p.lastVerified}`);
  }
  const kept = new Set(after.parameters.map((p) => p.name));
  for (const p of before.parameters) if (!kept.has(p.name)) lines.push(`Parameter ${quoted(p.name)} removed`);

  const filters = new Map(before.dateFilters.map((f) => [f.label, f]));
  for (const f of after.dateFilters) {
    const was = filters.get(f.label);
    if (!was) lines.push(`Date filter ${quoted(f.label)} added`);
    else if (was.parameter !== f.parameter || was.value !== f.value || was.coversSeconds !== f.coversSeconds)
      lines.push(`Date filter ${quoted(f.label)} changed`);
  }
  const labels = new Set(after.dateFilters.map((f) => f.label));
  for (const f of before.dateFilters) if (!labels.has(f.label)) lines.push(`Date filter ${quoted(f.label)} removed`);

  if (before.postedDateShownOn !== after.postedDateShownOn)
    lines.push(`Posting date read from ${SHOWN_ON[after.postedDateShownOn]}`);
  if (before.pagination !== after.pagination) lines.push("Paging notes changed");
  if (!same(before.jobId.hosts, after.jobId.hosts))
    lines.push(`Job-id sites changed to ${after.jobId.hosts.join(", ")}`);
  if (!same(before.jobId.extractors, after.jobId.extractors)) lines.push("Job-id rule changed");
  const examples = new Set(before.jobId.examples.map((e) => e.url));
  const addedExamples = after.jobId.examples.filter((e) => !examples.has(e.url)).length;
  if (addedExamples) lines.push(`${count(addedExamples, "job-id example")} added`);
  if (!same([...before.userSteps].sort(), [...after.userSteps].sort()))
    lines.push(
      after.userSteps.length
        ? `Steps left to you: now ${andList(after.userSteps.map((k) => HELP_LABELS[k]))}`
        : "Steps left to you: none",
    );
  if (before.notes !== after.notes) lines.push("Notes changed");
  const sources = new Set(before.sources.map((s) => s.url));
  const addedSources = after.sources.filter((s) => !sources.has(s.url)).length;
  if (addedSources) lines.push(`${count(addedSources, "source")} added`);
  if (!same(before.tested, after.tested))
    lines.push(
      after.tested.kind === "tested"
        ? `Tested again on ${after.tested.on}: ${count(after.tested.resultsSeen, "result")} for ${quoted(after.tested.query)}`
        : "Not tested",
    );
  return lines.length ? lines : ["No change"];
}
