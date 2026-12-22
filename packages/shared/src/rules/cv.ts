import type {
  Achievement,
  CvSelection,
  Education,
  FactId,
  Identity,
  ProfileFacts,
  Project,
  StandaloneAchievement,
  TextKind,
  WorkJob,
} from "../domain.js";
import { containsWholeWords, normaliseForMatch } from "./text.js";

export type CvLanguage = "en" | "ar";

/** Letters and digits of any script, each run joined by "_": "Mona Ali" is "Mona_Ali", "منى علي" is "منى_علي". */
export function fileStem(text: string): string {
  return (text.normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join("_");
}

/** Whether the user's words hold the file's name, however they spelled its spaces, dashes, case or ".pdf". */
export function namesFile(userSaid: string, path: string): boolean {
  const name = normaliseForMatch((path.split(/[\\/]/).pop() ?? "").replace(/\.pdf$/i, ""));
  return name !== "" && containsWholeWords(normaliseForMatch(userSaid), name);
}

/** The person's name as a file stem: given and family name when known, else the full name; "" when neither is. */
export function personStem(identity: Pick<Identity, "givenName" | "familyName" | "fullName">): string {
  const given = identity.givenName.state === "answered" ? identity.givenName.value : "";
  const family = identity.familyName.state === "answered" ? identity.familyName.value : "";
  if (given || family) return fileStem(`${given} ${family}`);
  return identity.fullName.state === "answered" ? fileStem(identity.fullName.value) : "";
}

/** `First_Last_Target_Title.pdf`, the plain name the ATS rules ask for. */
export const cvFileName = (person: string, targetTitle: string) =>
  `${[person, fileStem(targetTitle)].filter(Boolean).join("_") || "CV"}.pdf`;

/** One job, project or degree: its title line, then company or school and place, then dates, then bullets. */
export type CvEntry = { title: string; where: string; dates: string; bullets: string[] };

export type CvSectionName =
  | "summary"
  | "experience"
  | "projects"
  | "education"
  | "certifications"
  | "skills"
  | "languages";

/** A CV as printed. Every line is a profile fact, a rewording the selection carries, or a fixed heading or date. */
export type CvDocument = {
  language: CvLanguage;
  /** The PDF's title. */
  title: string;
  name: string;
  headline: string;
  contact: string[];
  summary: string;
  experience: CvEntry[];
  projects: CvEntry[];
  education: CvEntry[];
  certifications: string[];
  skills: string[];
  languages: string[];
};

/** Standard headings, in print order, so an ATS finds each section by name. */
export const CV_HEADINGS: Record<CvLanguage, Record<CvSectionName, string>> = {
  en: {
    summary: "Summary",
    experience: "Experience",
    projects: "Projects",
    education: "Education",
    certifications: "Certifications",
    skills: "Skills",
    languages: "Languages",
  },
  ar: {
    summary: "الملخص",
    experience: "الخبرة",
    projects: "المشاريع",
    education: "التعليم",
    certifications: "الشهادات",
    skills: "المهارات",
    languages: "اللغات",
  },
};

const MONTHS: Record<CvLanguage, readonly string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
};
const PRESENT: Record<CvLanguage, string> = { en: "Present", ar: "حتى الآن" };
const COMMA: Record<CvLanguage, string> = { en: ", ", ar: "، " };
const LEVELS: Record<CvLanguage, Record<ProfileFacts["skills"]["languages"][number]["level"], string>> = {
  en: { native: "native", fluent: "fluent", professional: "professional", basic: "basic" },
  ar: { native: "اللغة الأم", fluent: "بطلاقة", professional: "مهنية", basic: "أساسية" },
};

/** `Jan 2022`; one format for every date on the CV. */
export const cvMonth = (yearMonth: string, language: CvLanguage) =>
  `${MONTHS[language][Number(yearMonth.slice(5, 7)) - 1]} ${yearMonth.slice(0, 4)}`;

/** `Jan 2022 – Present`: start, an en dash between spaces, end. */
const range = (start: string, end: string) => [start, end].filter(Boolean).join(" – ");

type Fact =
  | { kind: "job"; job: WorkJob }
  | { kind: "job_achievement"; job: WorkJob; achievement: Achievement }
  | { kind: "project"; project: Project }
  | { kind: "project_achievement"; project: Project; achievement: Achievement }
  | { kind: "education"; education: Education }
  | { kind: "standalone"; achievement: StandaloneAchievement };

/** Every fact a CV may print, by id. */
function factIndex(history: ProfileFacts["workHistory"]): Map<string, Fact> {
  const index = new Map<string, Fact>();
  for (const job of history.jobs) {
    index.set(job.id, { kind: "job", job });
    for (const achievement of job.achievements)
      index.set(achievement.id, { kind: "job_achievement", job, achievement });
  }
  for (const project of history.projects) {
    index.set(project.id, { kind: "project", project });
    for (const achievement of project.achievements)
      index.set(achievement.id, { kind: "project_achievement", project, achievement });
  }
  for (const education of history.education) index.set(education.id, { kind: "education", education });
  for (const achievement of history.achievements) index.set(achievement.id, { kind: "standalone", achievement });
  return index;
}

/** Where a fact sits in the profile: the work-history section, the job, project, degree or award it belongs to, and its saved text. */
export type FactSource = {
  section: keyof ProfileFacts["workHistory"];
  entry: string;
  saved: string;
};

const joined = (...parts: string[]) => parts.filter(Boolean).join(", ");

/** Where the fact a CV prints comes from in the profile; null when the profile no longer holds it. */
export function factSource(history: ProfileFacts["workHistory"], factId: FactId): FactSource | null {
  const fact = factIndex(history).get(factId);
  switch (fact?.kind) {
    case undefined:
      return null;
    case "job":
      return { section: "jobs", entry: joined(fact.job.title, fact.job.company), saved: fact.job.summary };
    case "job_achievement":
      return { section: "jobs", entry: joined(fact.job.title, fact.job.company), saved: fact.achievement.text };
    case "project":
      return { section: "projects", entry: fact.project.name, saved: fact.project.description };
    case "project_achievement":
      return { section: "projects", entry: fact.project.name, saved: fact.achievement.text };
    case "education": {
      const e = fact.education;
      return { section: "education", entry: joined(e.degree, e.field, e.school), saved: e.details };
    }
    case "standalone":
      return {
        section: "achievements",
        entry: joined(fact.achievement.title, fact.achievement.issuer),
        saved: fact.achievement.detail,
      };
  }
}

/** A text the AI reworded, which must pass check_text before it is printed. */
export type CvRewording = { field: string; text: string; kind: TextKind };

export type BuiltCv =
  | { kind: "cv"; document: CvDocument; rewordings: CvRewording[] }
  | { kind: "unknown_facts"; factIds: FactId[]; skills: string[] }
  | { kind: "profile_gap"; fields: string[] };

const answered = <T>(fact: { state: string; value?: T }): T | null =>
  fact.state === "answered" ? (fact.value as T) : null;

/** The CV for one target title from facts chosen by id; a fact or skill the profile does not hold is refused, never printed. */
export function buildCv(
  facts: ProfileFacts,
  input: { targetTitle: string; language: CvLanguage; selection: CvSelection },
): BuiltCv {
  const { language, selection } = input;
  const index = factIndex(facts.workHistory);
  const unknownIds = selection.facts.map((f) => f.factId).filter((id) => !index.has(id));
  const skillByName = new Map(facts.skills.items.map((s) => [normaliseForMatch(s.name), s.name]));
  const unknownSkills = selection.skills.filter((s) => !skillByName.has(normaliseForMatch(s)));
  if (unknownIds.length || unknownSkills.length)
    return { kind: "unknown_facts", factIds: [...new Set(unknownIds)], skills: unknownSkills };

  const { identity } = facts;
  const name = answered<string>(identity.fullName);
  const email = answered<string>(identity.email);
  const gaps = [...(name ? [] : ["identity.fullName"]), ...(email ? [] : ["identity.email"])];
  if (!name || !email) return { kind: "profile_gap", fields: gaps };

  const rewordings: CvRewording[] = [];
  const worded = (wording: CvSelection["headline"], saved: string, field: string, kind: TextKind) => {
    if (wording.kind === "as_saved") return saved;
    rewordings.push({ field, text: wording.text, kind });
    return wording.text;
  };

  const headline = worded(selection.headline, answered<string>(identity.headline) ?? "", "selection.headline", "title");
  const summary = worded(selection.summary, answered<string>(identity.summary) ?? "", "selection.summary", "body");

  const jobs = new Map<string, CvEntry>();
  const projects = new Map<string, CvEntry>();
  const education: CvEntry[] = [];
  const certifications: string[] = [];
  const month = (m: string) => cvMonth(m, language);

  const jobEntry = (job: WorkJob) => {
    let entry = jobs.get(job.id);
    if (!entry) {
      entry = {
        title: job.title,
        where: [job.company, job.location].filter(Boolean).join(COMMA[language]),
        dates: range(month(job.start), job.end.kind === "present" ? PRESENT[language] : month(job.end.month)),
        bullets: [],
      };
      jobs.set(job.id, entry);
    }
    return entry;
  };
  const projectEntry = (project: Project) => {
    let entry = projects.get(project.id);
    if (!entry) {
      entry = {
        title: project.name,
        where: [project.role, project.link.kind === "url" ? project.link.url : ""]
          .filter(Boolean)
          .join(COMMA[language]),
        dates: "",
        bullets: [],
      };
      projects.set(project.id, entry);
    }
    return entry;
  };

  selection.facts.forEach(({ factId, wording }, i) => {
    const fact = index.get(factId) as Fact;
    const field = `selection.facts[${i}]`;
    const line = (saved: string) => worded(wording, saved, field, "body");
    switch (fact.kind) {
      case "job": {
        const text = line(fact.job.summary);
        if (text) jobEntry(fact.job).bullets.unshift(text);
        else jobEntry(fact.job);
        return;
      }
      case "job_achievement":
        jobEntry(fact.job).bullets.push(line(fact.achievement.text));
        return;
      case "project": {
        const text = line(fact.project.description);
        if (text) projectEntry(fact.project).bullets.unshift(text);
        else projectEntry(fact.project);
        return;
      }
      case "project_achievement":
        projectEntry(fact.project).bullets.push(line(fact.achievement.text));
        return;
      case "education": {
        const e = fact.education;
        const start = e.start.state === "answered" ? month(e.start.value) : "";
        const end =
          e.end.kind === "graduated" ? month(e.end.month) : e.end.kind === "in_progress" ? PRESENT[language] : "";
        const details = line(e.details);
        education.push({
          title: [e.degree, e.field].filter(Boolean).join(COMMA[language]),
          where: e.school,
          dates: range(start, end),
          bullets: details ? [details] : [],
        });
        return;
      }
      case "standalone": {
        const a = fact.achievement;
        const when = a.date.state === "answered" ? month(a.date.value) : "";
        const detail = line(a.detail);
        certifications.push([a.title, a.issuer, when, detail].filter(Boolean).join(COMMA[language]));
        return;
      }
    }
  });

  const country = answered<string>(identity.country);
  const place = [
    answered<string>(identity.city),
    country ? (new Intl.DisplayNames([language], { type: "region" }).of(country) ?? country) : "",
  ]
    .filter(Boolean)
    .join(COMMA[language]);
  const contact = [
    email,
    answered<string>(identity.phone) ?? "",
    place,
    answered<string>(identity.linkedinUrl) ?? "",
    ...identity.links.map((l) => l.url),
  ].filter(Boolean);

  return {
    kind: "cv",
    rewordings,
    document: {
      language,
      title: `${name}, ${input.targetTitle}`,
      name,
      headline,
      contact,
      summary,
      experience: [...jobs.values()],
      projects: [...projects.values()],
      education,
      certifications,
      skills: selection.skills.map((s) => skillByName.get(normaliseForMatch(s)) as string),
      languages: facts.skills.languages.map((l) => `${l.language} (${LEVELS[language][l.level]})`),
    },
  };
}
