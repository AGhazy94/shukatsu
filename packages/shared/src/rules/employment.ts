import { EMPLOYMENT_TYPES, type EmploymentType, type JobSeen } from "../domain.js";

const WORDS: Record<EmploymentType, RegExp> = {
  full_time: /^(full[ -]?time|دوام كامل)$/i,
  part_time: /^(part[ -]?time|دوام جزئي)$/i,
  contract: /^(contract(or)?|fixed[ -]term( contract)?|contract to hire|عقد)$/i,
  freelance: /^(freelance(r)?|عمل حر)$/i,
  temporary: /^(temporary|temp|مؤقت)$/i,
  internship: /^(intern(ship)?|trainee(ship)?|تدريب)$/i,
};
const PERMANENT = /^permanent$/i;
const LABEL = /^\W*((employment|job|contract|position|work)[ -]?)?(types?|status)\s*[:–-]\s*(.+)$/i;
// "This is a part-time role": the one sentence that states the type in running text.
const STATED =
  /\b(?:this|the (?:role|position|job)) is (?:an? )?(?:[\w-]+ ){0,2}?(full[ -]?time|part[ -]?time|contract|freelance|temporary|internship)(?= (?:role|position|job|opportunity|engagement|contract)\b|[.,;]|$)/gi;
// Never part of a role's own name, so anywhere in the title counts.
const IN_TITLE = /(?<![\p{L}\p{N}])(part[ -]?time|intern(?:ship)?|trainee(?:ship)?|دوام جزئي)(?![\p{L}\p{N}])/giu;
const clean = (part: string) =>
  part.replace(/^[\s\-–—*•·]+|[\s.;]+$/g, "").replace(/\s+(position|role|job|basis|only)$/i, "");
const typeOf = (part: string) => EMPLOYMENT_TYPES.find((type) => WORDS[type].test(clean(part)));

/** The types a posting states: in the title, in a "Cairo · Part-time" line, after "Job type:", or as "This is a part-time role". Other uses of the words never count. */
export function employmentTypesIn(job: Pick<JobSeen, "title" | "postingText">): EmploymentType[] {
  const parts = [...job.title.split(/\s[-–—|]\s|[(),/|·]/), ...(job.title.match(IN_TITLE) ?? [])];
  for (const line of job.postingText.split(/[\r\n]+/)) {
    for (const m of line.matchAll(STATED)) parts.push(m[1] ?? "");
    if (line.length > 160) continue;
    const label = LABEL.exec(line)?.[4];
    if (label) parts.push(...label.split(/[(),/|]|\b(?:or|and)\b/i));
    else parts.push(...line.split(line.length <= 60 ? /[·|•,]/ : /[·|•]/));
  }
  const types = new Set(parts.flatMap((part) => (PERMANENT.test(clean(part)) ? [] : (typeOf(part) ?? []))));
  // "Part-time, Permanent" is part-time; "Permanent" alone is full-time.
  if (!types.size && parts.some((part) => PERMANENT.test(clean(part)))) types.add("full_time");
  return [...types];
}
