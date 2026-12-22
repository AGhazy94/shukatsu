import {
  type Known,
  PROFILE_SECTIONS,
  type ProfileFacts,
  type ProfileSection,
  RULES_SECTIONS,
  type Rules,
  type RulesSection,
  type Stage,
} from "../domain.js";

type Gap = { section: ProfileSection | RulesSection | "sites"; field: string };

const isKnown = (value: unknown): value is Known<unknown> =>
  typeof value === "object" &&
  value !== null &&
  "state" in value &&
  ["unanswered", "declined", "answered"].includes((value as { state: string }).state);

/** The `known` facts held directly on a section that are in this state, by field name. */
function fieldsIn(section: unknown, state: Known<unknown>["state"]): string[] {
  if (typeof section !== "object" || section === null || Array.isArray(section)) return [];
  return Object.entries(section)
    .filter(([, value]) => isKnown(value) && value.state === state)
    .map(([field]) => field);
}

/** The facts `after` marks declined that `before` did not, as `section.field`. */
export function newlyDeclined(before: ProfileFacts, after: ProfileFacts): string[] {
  return PROFILE_SECTIONS.flatMap((section) => {
    const already = new Set(fieldsIn(before[section], "declined"));
    return fieldsIn(after[section], "declined")
      .filter((field) => !already.has(field))
      .map((field) => `${section}.${field}`);
  });
}

/** Every `unanswered` fact, every section not yet confirmed and an empty choice of sites, in interview order; `declined` facts are not gaps. */
export function profileGaps(
  facts: ProfileFacts,
  rules: { state: "not_set" } | { state: "set"; rules: Rules },
  sitesChosen: boolean,
): Gap[] {
  const gaps: Gap[] = [];
  for (const section of PROFILE_SECTIONS) {
    for (const field of fieldsIn(facts[section], "unanswered")) gaps.push({ section, field });
    if (facts.reviewed[section].state !== "confirmed") gaps.push({ section, field: "review" });
  }
  for (const section of RULES_SECTIONS) {
    if (rules.state === "not_set") gaps.push({ section, field: "review" });
    else for (const field of fieldsIn(rules.rules[section], "unanswered")) gaps.push({ section, field });
  }
  if (!sitesChosen) gaps.push({ section: "sites", field: "review" });
  return gaps;
}

const HIRING: readonly Stage[] = ["applied", "assessment", "interview", "offer", "rejected", "withdrawn"];

/** The same table the database trigger enforces: saved → submitting or applied; submitting → applied or saved; any hiring stage → any other hiring stage. */
export function canMoveStage(from: Stage, to: Stage): boolean {
  if (from === to) return false;
  if (from === "saved") return to === "submitting" || to === "applied";
  if (from === "submitting") return to === "applied" || to === "saved";
  return HIRING.includes(to);
}

const unanswered = { state: "unanswered" } as const;
const notReviewed = { state: "not_reviewed" } as const;

/** A profile with nothing answered and nothing confirmed: what a new user starts from. */
export function emptyProfileFacts(): ProfileFacts {
  return {
    identity: {
      fullName: unanswered,
      givenName: unanswered,
      familyName: unanswered,
      email: unanswered,
      phone: unanswered,
      city: unanswered,
      country: unanswered,
      nationalities: unanswered,
      linkedinUrl: unanswered,
      links: [],
      headline: unanswered,
      summary: unanswered,
      dateOfBirth: unanswered,
      gender: unanswered,
      maritalStatus: unanswered,
      militaryStatus: unanswered,
    },
    workHistory: { jobs: [], projects: [], education: [], achievements: [] },
    skills: { totalYears: unanswered, items: [], languages: [], claimsBacked: [], claimsAlwaysNo: [] },
    workRights: { authorisedIn: [], sponsorshipAnswer: "ask_each_time", relocation: "no" },
    availability: { start: unanswered, currentEmployer: unanswered, currentTitle: unanswered },
    references: [],
    formHabits: { complianceQuestions: "ask_each_time", acceptTerms: "ask_each_time", marketingBoxes: "untick" },
    reviewed: {
      identity: notReviewed,
      workHistory: notReviewed,
      skills: notReviewed,
      workRights: notReviewed,
      availability: notReviewed,
      references: notReviewed,
      formHabits: notReviewed,
    },
  };
}
