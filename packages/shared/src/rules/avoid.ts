import type { AvoidHit, AvoidList, CompanyStatus, IsoDate, JobSeen, NormalisedText } from "../domain.js";
import { isHiddenEmployer, normaliseCompany, normaliseTitle } from "./identity.js";
import { containsWholeWords, normaliseForMatch, withoutArticle } from "./text.js";

export type AvoidMatch = {
  /** Whole-word hits after normalisation: these block. */
  clear: AvoidHit[];
  /** Hits that only appear inside a longer word or across a script boundary: these ask. */
  unclear: AvoidHit[];
  /** The avoid-list company this employer is, with its status still in force on `today`; a cooldown that ended yesterday is "none". */
  company: { kind: "none" } | { kind: "listed"; name: string; status: CompanyStatus };
};

type Place = AvoidHit["foundIn"];
type Normalise = (text: string) => NormalisedText;
type Haystack = { place: Place; text: NormalisedText; normalise: Normalise };

// Titles are also compared as titles, so "Sr. Full-Stack Developer" meets "Senior Fullstack Developer".
const SCOPE: Record<"titles" | "fields" | "keywords", (h: Haystack) => boolean> = {
  titles: (h) => h.place === "title",
  fields: (h) => h.normalise === normaliseForMatch,
  keywords: (h) => h.normalise === normaliseForMatch && h.place !== "company",
};

/** Matches titles against the title, fields against title, company and text, keywords against title and text, and companies by `normaliseCompany` equality. A hidden employer never matches a company entry. Never reads meaning: "not gambling" still hits "gambling". */
export function matchAvoidList(
  avoid: AvoidList,
  job: Pick<JobSeen, "employer" | "title" | "postingText" | "formQuestions">,
  today: IsoDate,
): AvoidMatch {
  const employer = job.employer.kind === "named" ? job.employer.name : job.employer.shownAs;
  const haystack = (place: Place, text: string, normalise: Normalise = normaliseForMatch): Haystack => ({
    place,
    text: normalise(text),
    normalise,
  });
  const haystacks = [
    haystack("title", job.title, normaliseTitle),
    haystack("title", job.title),
    haystack("company", employer),
    haystack("posting", job.postingText),
    ...job.formQuestions.map((question) => haystack("form_questions", question)),
  ];

  const clear: AvoidHit[] = [];
  const unclear: AvoidHit[] = [];
  for (const list of ["titles", "fields", "keywords"] as const) {
    for (const { text: entry } of avoid[list]) {
      const found = { clear: new Set<Place>(), unclear: new Set<Place>() };
      for (const h of haystacks.filter(SCOPE[list])) {
        const phrase = h.normalise(entry);
        if (containsWholeWords(h.text, phrase)) found.clear.add(h.place);
        else if (phrase && h.text.includes(withoutArticle(phrase))) found.unclear.add(h.place);
      }
      if (found.clear.size) for (const foundIn of found.clear) clear.push({ list, entry, foundIn });
      else for (const foundIn of found.unclear) unclear.push({ list, entry, foundIn });
    }
  }
  return { clear, unclear, company: listedCompany(avoid, job.employer, today) };
}

function listedCompany(avoid: AvoidList, employer: JobSeen["employer"], today: IsoDate): AvoidMatch["company"] {
  if (employer.kind === "hidden" || isHiddenEmployer(employer.name)) return { kind: "none" };
  const name = normaliseCompany(employer.name);
  const listed = avoid.companies.find(
    (c) => normaliseCompany(c.name) === name && (c.status.kind !== "cooldown" || c.status.until >= today),
  );
  return listed ? { kind: "listed", name: listed.name, status: listed.status } : { kind: "none" };
}
