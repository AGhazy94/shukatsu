import { EMPLOYMENT_TYPES, type EmploymentType, type JobSeen } from "../domain.js";

const WORDS: Record<EmploymentType, RegExp> = {
  full_time: /^(full[ -]?time|permanent|دوام كامل)$/i,
  part_time: /^(part[ -]?time|دوام جزئي)$/i,
  contract: /^(contract(or)?|fixed[ -]term( contract)?|contract to hire|عقد)$/i,
  freelance: /^(freelance(r)?|عمل حر)$/i,
  temporary: /^(temporary|temp|مؤقت)$/i,
  internship: /^(intern(ship)?|trainee(ship)?|تدريب)$/i,
};
const LABEL = /^\W*(employment|job|contract|position|work)[ -]?(type|status)\s*[:–-]\s*(.+)$/i;
const typeOf = (part: string) => EMPLOYMENT_TYPES.find((type) => WORDS[type].test(part.trim()));

/** The types a posting states as a label: in the title's brackets, in a "Cairo · Part-time" line, or after "Job type:". Words in running text never count. */
export function employmentTypesIn(job: Pick<JobSeen, "title" | "postingText">): EmploymentType[] {
  const parts = [...job.title.matchAll(/\(([^)]*)\)/g)].flatMap((m) => (m[1] ?? "").split(/[,/|]/));
  for (const line of job.postingText.split(/[\r\n]+/)) {
    if (line.length > 160) continue;
    const label = LABEL.exec(line)?.[3];
    if (label) parts.push(...label.split(/[,/|]|\b(?:or|and)\b/i).map((p) => p.replace(/\.\s*$/, "")));
    else if (/[·|•]/.test(line)) parts.push(...line.split(/[·|•]/));
    else parts.push(line);
  }
  return [...new Set(parts.flatMap((part) => typeOf(part) ?? []))];
}
