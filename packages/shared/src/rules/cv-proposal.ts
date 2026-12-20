import type { Skills } from "../domain.js";
import { normaliseForMatch } from "./text.js";

type CvSection = { readonly heading: string; readonly title: string; readonly text: string };
type Level = Skills["languages"][number]["level"];

/** What the app proposes from a CV's text for the identity section; "" where the CV does not say. */
export type ProposedIdentity = {
  fullName: string;
  givenName: string;
  familyName: string;
  headline: string;
  city: string;
  email: string;
  phone: string;
  linkedinUrl: string;
  summary: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LINKEDIN = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/\S+$/i;
const PHONE = /^\+[\d\s().-]{7,20}$/;

const textOf = (sections: readonly CvSection[], heading: string) =>
  sections
    .filter((s) => s.heading === heading)
    .map((s) => s.text)
    .join("\n")
    .trim();

/** The facts on a contact block's lines, split on the dots, bars and bullets CVs put between them. */
const parts = (text: string) =>
  text
    .split("\n")
    .flatMap((line) => line.split(/\s+[·|•]\s+/))
    .map((part) => part.trim())
    .filter(Boolean);

/** A proposal only: every value is shown to the user to confirm or correct before anything is saved. */
export function proposeIdentity(sections: readonly CvSection[]): ProposedIdentity {
  const out: ProposedIdentity = {
    fullName: "",
    givenName: "",
    familyName: "",
    headline: "",
    city: "",
    email: "",
    phone: "",
    linkedinUrl: "",
    summary: textOf(sections, "summary"),
  };
  for (const part of parts(textOf(sections, "contact"))) {
    if (EMAIL.test(part)) out.email ||= part;
    else if (LINKEDIN.test(part)) out.linkedinUrl ||= /^https?:/i.test(part) ? part : `https://${part}`;
    else if (PHONE.test(part)) out.phone ||= `+${part.replace(/\D/g, "")}`;
    else if (/\d/.test(part)) continue;
    else if (!out.fullName) out.fullName = part;
    else if (part.includes(",")) out.city ||= part;
    else out.headline ||= part;
  }
  // Only a two-word name splits without guessing which words are the family name.
  const words = out.fullName.split(" ");
  if (words.length === 2) [out.givenName, out.familyName] = words as [string, string];
  return out;
}

const LEVELS: [RegExp, Level][] = [
  [/native|mother|اللغة الأم|اللغة الام/i, "native"],
  [/fluent|advanced|bilingual|\bc[12]\b/i, "fluent"],
  [/good|professional|working|intermediate|\bb[12]\b/i, "professional"],
];

const items = (text: string) =>
  text
    .split(/[\n,;]/)
    .map((item) => item.replace(/^[\s•·*–-]+/, "").trim())
    .filter(Boolean);

const unique = <T>(list: T[], key: (item: T) => string) =>
  list.filter((item, i) => list.findIndex((other) => key(other) === key(item)) === i);

/** Skill names and spoken languages listed on the CV; how many years each skill has is left for the user. */
export function proposeSkills(sections: readonly CvSection[]): { skills: string[]; languages: Skills["languages"] } {
  const skills = unique(items(textOf(sections, "skills")), (s) => normaliseForMatch(s));
  const languages = unique(
    items(textOf(sections, "languages")).map((item) => {
      const match = item.match(/^(.*?)\s*[(:–-]\s*(.+?)\)?$/);
      const language = (match?.[1] ?? item).trim();
      const level = LEVELS.find(([pattern]) => pattern.test(match?.[2] ?? ""))?.[1] ?? "basic";
      return { language, level };
    }),
    (l) => normaliseForMatch(l.language),
  );
  return { skills, languages };
}
