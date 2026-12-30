/**
 * Shukatsu domain types: Zod 4 schemas and the TypeScript types inferred from them.
 *
 * Three rules hold everywhere in this file.
 *  1. Ids are branded and carry a kind prefix, so an application id cannot be passed where a
 *     round id is expected, at compile time or at run time.
 *  2. A state is a discriminated union; the fields that exist only in one state live in that member.
 *  3. No field is optional. Where "nothing" is a real answer it is a named member
 *     (`{ state: "unanswered" }`, `{ kind: "never" }`), never a missing key. `null` is not used.
 */
import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const note = (max: number) => z.string().trim().max(max);
const list = <T extends z.ZodType>(item: T, max: number) => z.array(item).max(max);

/** An instant in UTC, always `YYYY-MM-DDTHH:MM:SS.sssZ`, so string order is time order. */
export const UtcDateTimeSchema = z.iso.datetime({ precision: 3 }).brand<"UtcDateTime">();
export type UtcDateTime = z.infer<typeof UtcDateTimeSchema>;

/** A time an AI sends, with or without milliseconds. */
export const UtcDateTimeInputSchema = z.iso
  .datetime()
  .transform((at) => new Date(at).toISOString())
  .pipe(UtcDateTimeSchema);

export const IsoDateSchema = z.iso.date().brand<"IsoDate">();
export type IsoDate = z.infer<typeof IsoDateSchema>;

export const YearMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .brand<"YearMonth">();
export type YearMonth = z.infer<typeof YearMonthSchema>;

/** ISO 3166-1 alpha-2, upper case. */
export const CountryCodeSchema = z
  .string()
  .regex(/^[A-Z]{2}$/)
  .brand<"CountryCode">();
export type CountryCode = z.infer<typeof CountryCodeSchema>;

/** ISO 4217, upper case. */
export const CurrencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .brand<"CurrencyCode">();
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const HttpUrlSchema = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .brand<"HttpUrl">();
export type HttpUrl = z.infer<typeof HttpUrlSchema>;

/** A file name inside one of the data folder's own folders; never a path. */
export const StoredFileNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/)
  .brand<"StoredFileName">();
export type StoredFileName = z.infer<typeof StoredFileNameSchema>;

/** An absolute path on the user's machine, as an AI client or the user gives it. */
export const LocalPathSchema = z.string().min(1).max(1024).brand<"LocalPath">();
export type LocalPath = z.infer<typeof LocalPathSchema>;

export const Sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/)
  .brand<"Sha256">();
export type Sha256 = z.infer<typeof Sha256Schema>;

const prefixedId = <B extends string>(prefix: string) =>
  z
    .string()
    .regex(new RegExp(`^${prefix}_[0-9a-z]{8,26}$`))
    .brand<B>();

export const ApplicationIdSchema = prefixedId<"ApplicationId">("app");
export type ApplicationId = z.infer<typeof ApplicationIdSchema>;
export const PostingIdSchema = prefixedId<"PostingId">("pst");
export type PostingId = z.infer<typeof PostingIdSchema>;
export const RoundIdSchema = prefixedId<"RoundId">("rnd");
export type RoundId = z.infer<typeof RoundIdSchema>;
export const AnswerIdSchema = prefixedId<"AnswerId">("ans");
export type AnswerId = z.infer<typeof AnswerIdSchema>;
export const ResumeFileIdSchema = prefixedId<"ResumeFileId">("res");
export type ResumeFileId = z.infer<typeof ResumeFileIdSchema>;
export const CvVariantIdSchema = prefixedId<"CvVariantId">("cv");
export type CvVariantId = z.infer<typeof CvVariantIdSchema>;
export const LeadIdSchema = prefixedId<"LeadId">("lead");
/** One decision about one job: the gate's verdict or the AI's skip. An ask is passed by citing its id. */
export const ScreeningIdSchema = prefixedId<"ScreeningId">("scr");
export type ScreeningId = z.infer<typeof ScreeningIdSchema>;
export type LeadId = z.infer<typeof LeadIdSchema>;
/** One fact in the work history; `make_cv` may only print facts named by these ids. */
export const FactIdSchema = prefixedId<"FactId">("fact");
export type FactId = z.infer<typeof FactIdSchema>;

/** A site's slug: `linkedin`, `indeed`, or one made from an added site's host. */
export const SiteIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{1,39}$/)
  .brand<"SiteId">();
export type SiteId = z.infer<typeof SiteIdSchema>;

/** The site's own id for a job, as its guide's rule reads it from a URL. */
export const SiteJobIdSchema = z.string().min(1).max(200).brand<"SiteJobId">();
export type SiteJobId = z.infer<typeof SiteJobIdSchema>;

export const RulesVersionSchema = z.number().int().min(1).brand<"RulesVersion">();
export type RulesVersion = z.infer<typeof RulesVersionSchema>;

/** Optimistic-concurrency counter: a write names the revision it read. */
export const RevisionSchema = z.number().int().min(1).brand<"Revision">();
export type Revision = z.infer<typeof RevisionSchema>;

/** Text after `normaliseForMatch`; only that function makes one. */
export const NormalisedTextSchema = z.string().brand<"NormalisedText">();
export type NormalisedText = z.infer<typeof NormalisedTextSchema>;

export const WORK_MODES = ["remote", "hybrid", "onsite"] as const;
export const WorkModeSchema = z.enum(WORK_MODES);
export type WorkMode = z.infer<typeof WorkModeSchema>;

export const EMPLOYMENT_TYPES = ["full_time", "part_time", "contract", "freelance", "temporary", "internship"] as const;
export const EmploymentTypeSchema = z.enum(EMPLOYMENT_TYPES);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

/** ISO 639-1, lower case. */
export const LanguageCodeSchema = z
  .string()
  .regex(/^[a-z]{2}$/)
  .brand<"LanguageCode">();
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export const PAY_PERIODS = ["hour", "month", "year"] as const;
export const PayPeriodSchema = z.enum(PAY_PERIODS);
export type PayPeriod = z.infer<typeof PayPeriodSchema>;

/** A fact the onboarding interview asks for. `unanswered` is a gap to ask about; `declined` is never asked again and never filled. */
export const known = <T extends z.ZodType>(value: T) =>
  z.discriminatedUnion("state", [
    z.object({ state: z.literal("unanswered") }),
    z.object({ state: z.literal("declined") }),
    z.object({ state: z.literal("answered"), value }),
  ]);
export type Known<T> = { state: "unanswered" } | { state: "declined" } | { state: "answered"; value: T };

/** What the user had to do themselves. Counted per site as the share of jobs that needed help. */
/** Who made a change: an MCP client (`ai`) or the user in the web app (`user`). Stored on every stage change. */
export const ActorSchema = z.enum(["ai", "user"]);
export type Actor = z.infer<typeof ActorSchema>;

export const HELP_KINDS = [
  "sign_in",
  "bot_check",
  "captcha",
  "file_upload",
  "signature",
  "address",
  "id_number",
  "assessment",
  "own_words_essay",
  "consent",
  "unknown_question",
  "submit_approval",
  /** An email link or a code the site sends after submit. */
  "verification",
  "other",
] as const;
export const HelpKindSchema = z.enum(HELP_KINDS);
export type HelpKind = z.infer<typeof HelpKindSchema>;

export const IdentitySchema = z.object({
  fullName: known(text(200)),
  /** Typed in "First Name" and "Last Name" fields; never split out of `fullName` by guessing. */
  givenName: known(text(100)),
  familyName: known(text(100)),
  email: known(z.email().max(254)),
  /** With country code, digits only after the plus. */
  phone: known(z.string().regex(/^\+[1-9]\d{6,14}$/)),
  city: known(text(100)),
  country: known(CountryCodeSchema),
  nationalities: known(list(CountryCodeSchema, 5).min(1)),
  linkedinUrl: known(HttpUrlSchema),
  links: list(z.object({ label: text(40), url: HttpUrlSchema }), 10),
  headline: known(text(300)),
  summary: known(text(2000)),
  dateOfBirth: known(IsoDateSchema),
  gender: known(text(60)),
  maritalStatus: known(text(60)),
  militaryStatus: known(text(120)),
});
export type Identity = z.infer<typeof IdentitySchema>;

export const PeriodEndSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("present") }),
  z.object({ kind: z.literal("ended"), month: YearMonthSchema }),
]);

/** One line a CV can print. `id` is what `make_cv` selects. */
export const AchievementSchema = z.object({ id: FactIdSchema, text: text(500), skills: list(text(60), 20) });
export type Achievement = z.infer<typeof AchievementSchema>;

export const WorkJobSchema = z.object({
  id: FactIdSchema,
  company: text(200),
  title: text(200),
  employmentType: EmploymentTypeSchema,
  location: note(120),
  start: YearMonthSchema,
  end: PeriodEndSchema,
  summary: note(1000),
  achievements: list(AchievementSchema, 30),
  skills: list(text(60), 40),
});
export type WorkJob = z.infer<typeof WorkJobSchema>;

export const ProjectSchema = z.object({
  id: FactIdSchema,
  name: text(200),
  role: note(120),
  link: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("none") }),
    z.object({ kind: z.literal("url"), url: HttpUrlSchema }),
  ]),
  description: note(1000),
  achievements: list(AchievementSchema, 20),
  skills: list(text(60), 40),
});
export type Project = z.infer<typeof ProjectSchema>;

export const EducationSchema = z.object({
  id: FactIdSchema,
  school: text(200),
  degree: text(120),
  field: note(120),
  start: known(YearMonthSchema),
  end: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("in_progress") }),
    z.object({ kind: z.literal("graduated"), month: YearMonthSchema }),
    z.object({ kind: z.literal("unknown") }),
  ]),
  details: note(500),
});
export type Education = z.infer<typeof EducationSchema>;

/** Awards, certificates, talks, publications: facts that belong to no single job. */
export const StandaloneAchievementSchema = z.object({
  id: FactIdSchema,
  title: text(200),
  issuer: note(200),
  date: known(YearMonthSchema),
  detail: note(500),
});
export type StandaloneAchievement = z.infer<typeof StandaloneAchievementSchema>;

export const WorkHistorySchema = z.object({
  jobs: list(WorkJobSchema, 40),
  projects: list(ProjectSchema, 40),
  education: list(EducationSchema, 10),
  achievements: list(StandaloneAchievementSchema, 40),
});
export type WorkHistory = z.infer<typeof WorkHistorySchema>;

export const SkillSchema = z.object({
  name: text(60),
  /** `core`: a posting that leads with it is a match. `plus`: can do, not a reason to apply. `none`: answer 0 or No. */
  standing: z.enum(["core", "plus", "none"]),
  /** Typed in "years of X" fields. Never derived by the AI. */
  years: known(z.number().min(0).max(60)),
});
export type Skill = z.infer<typeof SkillSchema>;

export const SkillsSchema = z.object({
  totalYears: known(z.number().min(0).max(60)),
  items: list(SkillSchema, 150),
  languages: list(z.object({ language: text(40), level: z.enum(["native", "fluent", "professional", "basic"]) }), 10),
  /** Yes/No claims the user can back with real work. Anything not listed is answered No or asked. */
  claimsBacked: list(text(200), 40),
  claimsAlwaysNo: list(text(200), 40),
});
export type Skills = z.infer<typeof SkillsSchema>;

export const WorkRightsSchema = z.object({
  /** Countries where the user may work today without sponsorship. */
  authorisedIn: list(CountryCodeSchema, 60),
  sponsorshipAnswer: z.enum(["yes_where_not_authorised", "always_no", "ask_each_time"]),
  relocation: z.enum(["no", "yes_if_visa_handled", "yes_anywhere"]),
});
export type WorkRights = z.infer<typeof WorkRightsSchema>;

export const AvailabilitySchema = z.object({
  start: known(
    z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("immediately") }),
      z.object({ kind: z.literal("after_notice"), noticeDays: z.number().int().min(1).max(365) }),
      z.object({ kind: z.literal("from_date"), date: IsoDateSchema }),
    ]),
  ),
  currentEmployer: known(text(200)),
  currentTitle: known(text(200)),
});
export type Availability = z.infer<typeof AvailabilitySchema>;

export const ReferenceContactSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("email"), email: z.email().max(254) }),
  z.object({ kind: z.literal("phone"), phone: z.string().regex(/^\+[1-9]\d{6,14}$/) }),
  z.object({ kind: z.literal("linkedin"), url: HttpUrlSchema }),
]);

export const ReferenceSchema = z.object({
  name: text(120),
  title: note(120),
  company: note(120),
  relation: note(120),
  workedTogether: note(120),
  /** At least one way to reach them; only people who agreed to be listed. */
  contacts: list(ReferenceContactSchema, 3).min(1),
});
export type Reference = z.infer<typeof ReferenceSchema>;

export const FormHabitsSchema = z.object({
  /** Relatives at the company, criminal record, non-compete. */
  complianceQuestions: z.enum(["all_no", "ask_each_time"]),
  acceptTerms: z.enum(["ask_each_time", "allowed"]),
  /** Follow-company, marketing and SMS boxes. */
  marketingBoxes: z.enum(["untick", "leave"]),
});
export type FormHabits = z.infer<typeof FormHabitsSchema>;

export const PROFILE_SECTIONS = [
  "identity",
  "workHistory",
  "skills",
  "workRights",
  "availability",
  "references",
  "formHabits",
] as const;
export const ProfileSectionSchema = z.enum(PROFILE_SECTIONS);
export type ProfileSection = z.infer<typeof ProfileSectionSchema>;

export const RULES_SECTIONS = [
  "targets",
  "avoid",
  "places",
  "pay",
  "stack",
  "languages",
  "writing",
  "applyMode",
] as const;
export const RulesSectionSchema = z.enum(RULES_SECTIONS);
export type RulesSection = z.infer<typeof RulesSectionSchema>;

/** Onboarding progress: a section is a gap until the user has confirmed it. */
export const SectionReviewSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("not_reviewed") }),
  z.object({ state: z.literal("confirmed"), at: UtcDateTimeSchema }),
]);
export type SectionReview = z.infer<typeof SectionReviewSchema>;

/** Everything true about the user. Changing it never changes which jobs pass the gate. */
export const ProfileFactsSchema = z.object({
  identity: IdentitySchema,
  workHistory: WorkHistorySchema,
  skills: SkillsSchema,
  workRights: WorkRightsSchema,
  availability: AvailabilitySchema,
  references: list(ReferenceSchema, 5),
  formHabits: FormHabitsSchema,
  reviewed: z.object({
    identity: SectionReviewSchema,
    workHistory: SectionReviewSchema,
    skills: SectionReviewSchema,
    workRights: SectionReviewSchema,
    availability: SectionReviewSchema,
    references: SectionReviewSchema,
    formHabits: SectionReviewSchema,
  }),
});
export type ProfileFacts = z.infer<typeof ProfileFactsSchema>;

export const TargetTitleSchema = z.object({
  name: text(100),
  /** Other ways postings word it; any one matching counts. */
  wordings: list(text(100), 20),
  /** False: too broad to search alone, use only with a skill keyword. */
  searchAlone: z.boolean(),
});
export type TargetTitle = z.infer<typeof TargetTitleSchema>;

export const MISSED_TITLES_MAX = 50;
export const TitleCheckSchema = z.object({
  pastApplications: z.number().int().min(1),
  matched: z.number().int().min(0),
  missed: z.number().int().min(0),
  /** The job titles no target matches, each once, most frequent first. */
  missedTitles: z.array(z.object({ title: z.string(), count: z.number().int().min(1) })).max(MISSED_TITLES_MAX),
  /** Missed job titles beyond the ones listed. */
  titlesLeftOut: z.number().int().min(0),
});
export type TitleCheck = z.infer<typeof TitleCheckSchema>;

export const OTHER_ROLE_RULES = ["ask", "apply"] as const;
export const OtherRoleRuleSchema = z.enum(OTHER_ROLE_RULES);
export type OtherRoleRule = z.infer<typeof OtherRoleRuleSchema>;

export const TargetsSchema = z.object({
  titles: list(TargetTitleSchema, 20),
  employmentTypes: list(EmploymentTypeSchema, 6).min(1),
  /** What to do when a posting asks for more years than the user has. */
  yearsAsk: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("apply_anyway") }),
    z.object({ kind: z.literal("skip_above"), years: z.number().int().min(1).max(40) }),
  ]),
  /** Another role at a company already applied to: `ask` once per company in a round, or `apply` without asking. */
  otherRoleAtCompany: OtherRoleRuleSchema.default("ask"),
});
export type Targets = z.infer<typeof TargetsSchema>;

export const AvoidEntrySchema = z.object({ text: text(120), note: note(300), addedOn: IsoDateSchema });
export type AvoidEntry = z.infer<typeof AvoidEntrySchema>;

export const CompanyStatusSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("never") }),
  /** Blocked through this date, free from the next day. */
  z.object({ kind: z.literal("cooldown"), until: IsoDateSchema }),
  z.object({ kind: z.literal("former_employer") }),
]);
export type CompanyStatus = z.infer<typeof CompanyStatusSchema>;

export const AvoidCompanySchema = z.object({
  name: text(200),
  status: CompanyStatusSchema,
  note: note(300),
  addedOn: IsoDateSchema,
});
export type AvoidCompany = z.infer<typeof AvoidCompanySchema>;

export const AvoidListSchema = z.object({
  /** Matched against the job title only. */
  titles: list(AvoidEntrySchema, 100),
  /** Fields and industries (gambling, alcohol ...), matched against title, company and posting text. */
  fields: list(AvoidEntrySchema, 100),
  companies: list(AvoidCompanySchema, 500),
  /** Any other word or phrase, matched against title and posting text. */
  keywords: list(AvoidEntrySchema, 200),
});
export type AvoidList = z.infer<typeof AvoidListSchema>;

export const PlacesSchema = z.object({
  remote: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("not_wanted") }),
    z.object({ kind: z.literal("anywhere") }),
    /** Remote only when the posting is open to at least one of these countries. */
    z.object({ kind: z.literal("open_to"), countries: list(CountryCodeSchema, 60).min(1) }),
  ]),
  /** Countries where hybrid or on-site is accepted, with the modes accepted there. */
  inPerson: list(
    z.object({
      country: CountryCodeSchema,
      modes: z
        .array(z.enum(["hybrid", "onsite"]))
        .min(1)
        .max(2),
      /** Empty = anywhere in the country. */
      cities: list(text(80), 20),
    }),
    60,
  ),
  /** Postings limited to residents or nationals of a country the user has no rights in. */
  residencyLocked: z.enum(["block", "ask"]),
  /** Countries or regions to look for remote jobs in, in the user's words ("Europe", "Brazil"). Changes where a round searches, never what the gate allows. Empty = the countries the rules or the profile name. */
  remoteSearchIn: list(text(60), 30).default([]),
});
export type Places = z.infer<typeof PlacesSchema>;

export const PayScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("any") }),
  z.object({ kind: z.literal("mode"), mode: WorkModeSchema }),
  z.object({ kind: z.literal("country"), country: CountryCodeSchema, mode: WorkModeSchema }),
]);
export type PayScope = z.infer<typeof PayScopeSchema>;

/**
 * One stored figure per currency, period and scope. `floor` screens postings; `ask` is typed
 * into forms. A posting or form in a currency with no entry is asked about, never converted.
 */
export const PayFloorSchema = z.object({
  currency: CurrencyCodeSchema,
  period: PayPeriodSchema,
  scope: PayScopeSchema,
  floor: z.number().int().min(0),
  ask: z.number().int().min(0),
});
export type PayFloor = z.infer<typeof PayFloorSchema>;

export const PaySchema = z.object({
  floors: list(PayFloorSchema, 40),
  /** A posting that states pay under the floor. */
  belowFloor: z.enum(["apply", "skip", "ask"]),
  optionalSalaryFields: z.enum(["fill", "leave_blank"]),
  currentSalary: known(
    z.object({ amount: z.number().int().min(0), currency: CurrencyCodeSchema, period: PayPeriodSchema }),
  ),
});
export type Pay = z.infer<typeof PaySchema>;

export const WRITING_PERMISSIONS = ["never", "ask_each_time", "always"] as const;
export const WritingPermissionSchema = z.enum(WRITING_PERMISSIONS);
export type WritingPermission = z.infer<typeof WritingPermissionSchema>;

/** Forms that ban AI-written answers are always left to the user; no setting changes that. */
export const WritingSchema = z.object({
  coverLetters: WritingPermissionSchema,
  essayAnswers: WritingPermissionSchema,
  maxLetterWords: z.number().int().min(50).max(500),
});
export type Writing = z.infer<typeof WritingSchema>;

/** A body is a letter, answer, note or bullet; a title is a subject, headline or job title line. */
export const TextKindSchema = z.enum(["body", "title"]);
export type TextKind = z.infer<typeof TextKindSchema>;

/** The limit the form itself states for a field. */
export const FieldLimitSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("words"), max: z.number().int().min(1) }),
  z.object({ kind: z.literal("characters"), max: z.number().int().min(1) }),
]);
export type FieldLimit = z.infer<typeof FieldLimitSchema>;

/** Shukatsu's own rules for text that reads as generated; `rules/writing.ts` holds each one's pattern and samples. */
export const WRITING_RULE_IDS = [
  "ai_vocabulary",
  "inflated_verb",
  "stock_trait",
  "letter_opener",
  "letter_closer",
  "self_praise",
  "filler",
  "sweeping_opener",
  "not_just_but",
  "copula_dodge",
  "transition_opener",
  "long_dash",
  "chatbot_phrase",
  "empty_ing_tail",
  "vague_source",
  "stacked_hedge",
  "exclamation",
  "emoji",
  "figurative",
  "arabic_filler",
] as const;
export const WritingRuleIdSchema = z.enum(WRITING_RULE_IDS);
export type WritingRuleId = z.infer<typeof WritingRuleIdSchema>;

/** `start` and `end` are UTF-16 offsets into the checked text: `text.slice(start, end)` is `text`. */
export const WritingHitSchema = z.object({
  rule: WritingRuleIdSchema,
  start: z.number().int().min(0),
  end: z.number().int().min(1),
  text: z.string(),
  why: z.string(),
});
export type WritingHit = z.infer<typeof WritingHitSchema>;

export const TextCheckSchema = z.object({
  passes: z.boolean(),
  words: z.number().int().min(0),
  characters: z.number().int().min(0),
  /** The limits that applied: Shukatsu's own, or the field's where it is lower. `null`: no limit of that kind. */
  maxWords: z.number().int().min(1).nullable(),
  maxCharacters: z.number().int().min(1).nullable(),
  overBy: z.object({ words: z.number().int().min(0), characters: z.number().int().min(0) }),
  hits: z.array(WritingHitSchema),
  /** A title passes with more words, but reads best as one. Always true for a body. */
  oneWord: z.boolean(),
});
export type TextCheck = z.infer<typeof TextCheckSchema>;

/** A letter or essay answer typed into an application form, kept with the application. */
export const TextSentSchema = z.object({
  kind: z.enum(["cover_letter", "essay_answer"]),
  /** The form's question; "" for a cover letter. */
  question: note(1000),
  text: text(10_000),
});
export type TextSent = z.infer<typeof TextSentSchema>;

/** Stacks matched as whole words, symbols kept ("C#", "C++"); ".NET" reads as "net". */
export const StackSchema = z.object({
  /** In the title beside a refused stack, it turns the block into an ask (a half-and-half role). */
  wanted: list(text(60), 60),
  /** In the title: blocked. Only in the posting or form questions: asked. */
  refused: list(text(60), 60),
});
export type Stack = z.infer<typeof StackSchema>;

/** The languages the user can work in. A posting requiring another is blocked; one written in or mentioning another is asked. */
export const PostingLanguagesSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("any") }),
  z.object({ kind: z.literal("only"), languages: list(LanguageCodeSchema, 20).min(1) }),
]);
export type PostingLanguages = z.infer<typeof PostingLanguagesSchema>;

export const APPLY_MODES = ["shortlist_only", "ask_before_each_submit", "submit_when_rules_match"] as const;
export const ApplyModeSchema = z.enum(APPLY_MODES);
export type ApplyMode = z.infer<typeof ApplyModeSchema>;
/** What setup recommends and the Rules screen marks: asking before each submit took longer than applying by hand. */
export const DEFAULT_APPLY_MODE: ApplyMode = "submit_when_rules_match";

/** Everything the gate screens against. Stored whole, once per version, never edited. */
export const RulesSchema = z.object({
  targets: TargetsSchema,
  avoid: AvoidListSchema,
  places: PlacesSchema,
  pay: PaySchema,
  // Defaults let a version stored before these sections existed parse as "no stack or language rule".
  stack: StackSchema.default({ wanted: [], refused: [] }),
  languages: PostingLanguagesSchema.default({ kind: "any" }),
  writing: WritingSchema,
  applyMode: ApplyModeSchema,
});
export type Rules = z.infer<typeof RulesSchema>;

/** One edit to the rules. Avoid-list edits are single entries, so adding one never resends, or drops, the rest. */
export const RuleChangeSchema = z.discriminatedUnion("change", [
  // Required here, so an edit that leaves it out is refused instead of turning the user's "apply" back to "ask".
  z.object({
    change: z.literal("set_targets"),
    value: TargetsSchema.extend({ otherRoleAtCompany: OtherRoleRuleSchema }),
  }),
  z.object({ change: z.literal("set_avoid"), value: AvoidListSchema }),
  z.object({ change: z.literal("set_places"), value: PlacesSchema }),
  z.object({ change: z.literal("set_pay"), value: PaySchema }),
  z.object({ change: z.literal("set_stack"), value: StackSchema }),
  z.object({ change: z.literal("set_languages"), value: PostingLanguagesSchema }),
  z.object({ change: z.literal("set_writing"), value: WritingSchema }),
  z.object({ change: z.literal("set_apply_mode"), value: ApplyModeSchema }),
  z.object({
    change: z.literal("avoid_add"),
    list: z.enum(["titles", "fields", "keywords"]),
    text: text(120),
    note: note(300),
  }),
  z.object({ change: z.literal("avoid_add_company"), name: text(200), status: CompanyStatusSchema, note: note(300) }),
  z.object({
    change: z.literal("avoid_remove"),
    list: z.enum(["titles", "fields", "keywords", "companies"]),
    text: text(200),
  }),
]);
export type RuleChange = z.infer<typeof RuleChangeSchema>;

/** `loosens`: some job the old rules stopped could now pass. Anything else only `tightens`. */
export const RuleChangeKindSchema = z.enum(["first", "tightens", "loosens"]);
export type RuleChangeKind = z.infer<typeof RuleChangeKindSchema>;

export const RulesVersionRecordSchema = z.object({
  version: RulesVersionSchema,
  createdAt: UtcDateTimeSchema,
  /** `app`: changed in the web app. `ai`: changed through an MCP client after the user said so in chat. */
  source: z.enum(["app", "ai"]),
  note: note(500),
  changeKind: RuleChangeKindSchema,
  rules: RulesSchema,
});
export type RulesVersionRecord = z.infer<typeof RulesVersionRecordSchema>;

/** Rules exist only after onboarding saved them once. */
export const CurrentRulesSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("not_set") }),
  z.object({ state: z.literal("set"), version: RulesVersionSchema, since: UtcDateTimeSchema, rules: RulesSchema }),
]);
export type CurrentRules = z.infer<typeof CurrentRulesSchema>;

export const ResumeFileSchema = z.object({
  id: ResumeFileIdSchema,
  label: text(60),
  originalName: text(255),
  /** Where the copy in the data folder lives, for uploads from the browser. */
  path: LocalPathSchema,
  sha256: Sha256Schema,
  /** Job titles, or words of one ("AI", "Full Stack"), this file is for. */
  titles: list(text(100), 30),
  isDefault: z.boolean(),
  addedAt: UtcDateTimeSchema,
});
export type ResumeFile = z.infer<typeof ResumeFileSchema>;

export const CvWordingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("as_saved") }),
  /** Same fact in other words; the user reviews it before the CV is approved. */
  z.object({ kind: z.literal("reworded"), text: text(500) }),
]);

export const CvSelectionSchema = z.object({
  headline: CvWordingSchema,
  summary: CvWordingSchema,
  /** In print order. Every id must exist in the profile's work history. */
  facts: list(z.object({ factId: FactIdSchema, wording: CvWordingSchema }), 200).min(1),
  skills: list(text(60), 60),
});
export type CvSelection = z.infer<typeof CvSelectionSchema>;

export const CvVariantSchema = z.object({
  id: CvVariantIdSchema,
  targetTitle: text(100),
  language: z.enum(["en", "ar"]),
  selection: CvSelectionSchema,
  profileRevision: RevisionSchema,
  path: LocalPathSchema,
  review: z.discriminatedUnion("state", [
    z.object({ state: z.literal("draft") }),
    z.object({ state: z.literal("approved"), at: UtcDateTimeSchema }),
  ]),
  createdAt: UtcDateTimeSchema,
});
export type CvVariant = z.infer<typeof CvVariantSchema>;

const CV_SENT_KNOWN = [
  /** The site sends the CV it builds from its own profile (Wuzzuf, Naukrigulf). */
  z.object({ kind: z.literal("site_profile") }),
  z.object({ kind: z.literal("resume_file"), id: ResumeFileIdSchema }),
  /** Only a CV the user approved in the app. */
  z.object({ kind: z.literal("cv_variant"), id: CvVariantIdSchema }),
] as const;

/** The CV that went out, as confirm_application must record it with the success marker. */
export const CvSentKnownSchema = z.discriminatedUnion("kind", [...CV_SENT_KNOWN]);
export type CvSentKnown = z.infer<typeof CvSentKnownSchema>;

/** The CV that went out with an application; `not_recorded` only for jobs the user sent themselves. */
export const CvSentSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not_recorded") }),
  ...CV_SENT_KNOWN,
]);
export type CvSent = z.infer<typeof CvSentSchema>;

export const FIELD_KINDS = [
  "short_text",
  "long_text",
  "yes_no",
  "number",
  "single_choice",
  "multi_choice",
  "date",
] as const;
export const FieldKindSchema = z.enum(FIELD_KINDS);
export type FieldKind = z.infer<typeof FieldKindSchema>;

/** `kind` is the form field's kind; an answer only ever fills a field of its own kind. */
export const AnswerValueSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("short_text"), text: text(300) }),
  z.object({ kind: z.literal("long_text"), text: text(10_000) }),
  z.object({ kind: z.literal("yes_no"), yes: z.boolean() }),
  z.object({ kind: z.literal("number"), value: z.number() }),
  z.object({ kind: z.literal("single_choice"), option: text(300) }),
  z.object({ kind: z.literal("multi_choice"), options: list(text(300), 30).min(1) }),
  z.object({ kind: z.literal("date"), date: IsoDateSchema }),
]);
export type AnswerValue = z.infer<typeof AnswerValueSchema>;

/** A fact the user gave, quoted: an answer they saved, a profile section or the rules as get_profile serves them, or the text of a kept CV. */
export const AnswerFactSchema = z.object({
  where: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("answer"), answerId: AnswerIdSchema }),
    z.object({ kind: z.literal("profile"), part: z.enum([...PROFILE_SECTIONS, "rules"]) }),
    z.object({ kind: z.literal("resume_file"), id: ResumeFileIdSchema }),
  ]),
  quote: text(500),
});
export type AnswerFact = z.infer<typeof AnswerFactSchema>;

/** Who gave a saved answer: the user, the same question saved in other words, or facts the AI worked it out from. */
export const AnswerSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("user") }),
  z.object({ kind: z.literal("same_question"), answerId: AnswerIdSchema }),
  z.object({ kind: z.literal("from_facts"), facts: list(AnswerFactSchema, 5).min(1) }),
]);
export type AnswerSource = z.infer<typeof AnswerSourceSchema>;

export const SavedAnswerSchema = z.object({
  id: AnswerIdSchema,
  question: text(1000),
  answer: AnswerValueSchema,
  source: AnswerSourceSchema,
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export type SavedAnswer = z.infer<typeof SavedAnswerSchema>;

/**
 * Facts with a typed home in the profile. A question about one of these is answered from that
 * field, and the answer bank refuses to store it.
 */
export const TYPED_FACT_TOPICS = [
  "pay",
  "skill_years",
  "total_years",
  "work_rights",
  "sponsorship",
  "start_date",
  "contact",
] as const;
export const TypedFactTopicSchema = z.enum(TYPED_FACT_TOPICS);
export type TypedFactTopic = z.infer<typeof TypedFactTopicSchema>;

export const QuestionTopicSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("other") }),
  z.object({
    kind: z.literal("pay"),
    currency: CurrencyCodeSchema,
    period: PayPeriodSchema,
    mode: WorkModeSchema,
    country: known(CountryCodeSchema),
  }),
  z.object({ kind: z.literal("skill_years"), skill: text(60) }),
  z.object({ kind: z.literal("total_years") }),
  z.object({ kind: z.literal("work_rights"), country: CountryCodeSchema }),
  z.object({ kind: z.literal("sponsorship"), country: CountryCodeSchema }),
  z.object({ kind: z.literal("start_date") }),
  z.object({ kind: z.literal("contact") }),
]);
export type QuestionTopic = z.infer<typeof QuestionTopicSchema>;

export const AnswerLookupSchema = z.discriminatedUnion("kind", [
  /** Same normalised wording and same field kind: safe to fill. */
  z.object({ kind: z.literal("exact"), answer: SavedAnswerSchema }),
  /** A typed profile field holds it: safe to fill. */
  z.object({ kind: z.literal("from_profile"), topic: TypedFactTopicSchema, answer: AnswerValueSchema }),
  /** The typed field for this topic is empty: ask the user and save it to the profile. */
  z.object({
    kind: z.literal("profile_gap"),
    topic: TypedFactTopicSchema,
    section: z.union([ProfileSectionSchema, RulesSectionSchema]),
    /** For `skill_years`: the skills the profile holds, when none is spelled like the one asked about. */
    knownSkills: list(text(60), 150).optional(),
  }),
  /** The profile fact fits each of these options (3 years in "1-3" and "3-5"): the user picks one. */
  z.object({
    kind: z.literal("option_candidates"),
    topic: TypedFactTopicSchema,
    options: list(text(300), 100).min(2),
  }),
  /** Saved answers that may be the same question in other words, `reusable` ones first. Filled only after save_answer took one as its source. */
  z.object({
    kind: z.literal("candidates"),
    candidates: list(
      z.object({
        answer: SavedAnswerSchema,
        sharedWords: z.number().int().min(1),
        /** False when the two questions clearly differ or the answer does not fit this field: never a match. */
        reusable: z.boolean(),
      }),
      5,
    ).min(1),
  }),
  z.object({ kind: z.literal("none") }),
]);
export type AnswerLookup = z.infer<typeof AnswerLookupSchema>;

/** How to read a site's own job id out of one URL form. Tried in order; the first hit wins. */
export const JobIdExtractorSchema = z.discriminatedUnion("kind", [
  /** `?jk=abc`, `?currentJobId=123`. */
  z.object({ kind: z.literal("query_param"), name: text(60) }),
  /** A regular expression run on the URL path only, with exactly one capture group (the id) and no nested quantifiers. */
  z.object({ kind: z.literal("path_pattern"), pattern: text(200) }),
]);
export type JobIdExtractor = z.infer<typeof JobIdExtractorSchema>;

/** A real URL form and the id it must give. A guide whose rule fails one of its examples is refused. */
export const JobIdExampleSchema = z.object({ url: HttpUrlSchema, siteJobId: SiteJobIdSchema });
export type JobIdExample = z.infer<typeof JobIdExampleSchema>;

/**
 * Where a job-id rule applies. A host suffix: `linkedin.com` covers `www.linkedin.com` and `eg.linkedin.com`.
 * Or a site served on this computer: a loopback host with its port and an optional path prefix,
 * `127.0.0.1:4870/linkedin`, which covers `/linkedin` and every path under it on that origin only.
 */
export const SiteHostSchema = z
  .string()
  .regex(/^(?:[a-z0-9.-]+\.[a-z]{2,}|(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}(?:\/[A-Za-z0-9._~-]+)*)$/);

export const JobIdRuleSchema = z.object({
  hosts: list(SiteHostSchema, 40).min(1),
  extractors: list(JobIdExtractorSchema, 10).min(1),
  /** Every URL form the research found, so a rule that extracts nothing cannot switch off the duplicate check. */
  examples: list(JobIdExampleSchema, 30).min(1),
});
export type JobIdRule = z.infer<typeof JobIdRuleSchema>;

/** What a job-id rule read from one URL. */
export const SiteJobIdResultSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("found"), siteJobId: SiteJobIdSchema }),
  /** The URL's host is not one of the rule's hosts. */
  z.object({ kind: z.literal("other_site") }),
  /** Right site, but no extractor found an id (a search page, a company page). */
  z.object({ kind: z.literal("no_id") }),
]);
export type SiteJobIdResult = z.infer<typeof SiteJobIdResultSchema>;

/** Why a guide's job-id rule cannot be saved. Guide patterns come from web research, so each is checked. */
export const JobIdRuleProblemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("bad_pattern"),
    extractor: z.number().int().min(0),
    reason: z.enum(["does_not_compile", "not_one_capture_group", "nested_quantifier", "no_literal_segment"]),
  }),
  z.object({ kind: z.literal("example_failed"), example: JobIdExampleSchema, got: SiteJobIdResultSchema }),
]);
export type JobIdRuleProblem = z.infer<typeof JobIdRuleProblemSchema>;

export const SiteParameterSchema = z.object({
  name: text(80),
  does: text(300),
  example: note(200),
  works: z.enum(["yes", "sometimes", "ignored_by_site"]),
  lastVerified: IsoDateSchema,
});
export type SiteParameter = z.infer<typeof SiteParameterSchema>;

/** One date filter the site offers, with how far back it reaches. */
export const DateFilterSchema = z.object({
  label: text(60),
  coversSeconds: z.number().int().min(3600),
  parameter: text(80),
  value: text(120),
  lastVerified: IsoDateSchema,
});
export type DateFilter = z.infer<typeof DateFilterSchema>;

/** Search syntax only. A guide never holds rules about what to apply to or how to behave. */
/** `covered_by_title`: the site searches by meaning, so a title finds its other wordings. `grouped`: so does an OR of two titles. `search_each`: it matches words. */
const WordingsSchema = z.enum(["covered_by_title", "grouped", "search_each"]);

export const SEARCH_WORDS_MAX = 300;

/** True where the words go in the page address and another script has no page. */
const LatinWordsOnlySchema = z.boolean().default(false);

/** What a whole search of the site is made of. */
export const SearchCoverageSchema = z.discriminatedUnion("kind", [
  /** A careers board: its list holds every job, whatever the words. */
  z.object({ kind: z.literal("lists_every_job") }),
  /** One place, or none to choose: each set of words is searched once. */
  z.object({ kind: z.literal("one_place"), wordings: WordingsSchema, latinWordsOnly: LatinWordsOnlySchema }),
  /** Each set of words, in each of the user's places; `elsewhere` says what to do with a place not in `known`. */
  z.object({
    kind: z.literal("by_place"),
    wordings: WordingsSchema,
    latinWordsOnly: LatinWordsOnlySchema,
    known: list(z.object({ name: text(60), value: text(60) }), 100),
    elsewhere: z.enum(["look_up", "countries_only", "not_covered"]),
  }),
]);
export type SearchCoverage = z.infer<typeof SearchCoverageSchema>;

/** Every one of `words` is searched in every one of `places`; `value` null = the guide does not know the site's id for it. */
export const SiteSearchesSchema = z.object({
  words: list(text(SEARCH_WORDS_MAX), 200),
  /** `remoteOnly`: wanted for its remote jobs alone, so search it with the site's remote filter where that works. */
  places: list(z.object({ name: text(80), value: text(60).nullable(), remoteOnly: z.literal(true).optional() }), 100),
  /** The user's places and words this site has no search for: tell the user. */
  notCovered: list(text(SEARCH_WORDS_MAX), 300),
});
export type SiteSearches = z.infer<typeof SiteSearchesSchema>;

/** Words searched to the last result page in one place. */
export const SearchedPlaceSchema = z.object({
  place: text(80),
  words: z.array(text(SEARCH_WORDS_MAX)).min(1).max(200),
});
export type SearchedPlace = z.infer<typeof SearchedPlaceSchema>;

export const NOT_SEARCHED_REASONS = ["no_such_place", "empty_page", "cut_off", "site_error"] as const;
/** Words that could not be searched in one place while the rest of the site could. The site's guide stays as it is. */
export const NotSearchedSchema = z.object({
  place: text(80),
  words: z.array(text(SEARCH_WORDS_MAX)).max(200),
  why: z.enum(NOT_SEARCHED_REASONS),
});
export type NotSearched = z.infer<typeof NotSearchedSchema>;

export const SiteGuideContentSchema = z.object({
  searchUrl: text(500),
  querySyntax: z.object({
    booleanOr: z.enum(["works", "unreliable", "not_supported"]),
    quotedPhrases: z.enum(["works", "unreliable", "not_supported"]),
    notes: note(2000),
  }),
  parameters: list(SiteParameterSchema, 40),
  dateFilters: list(DateFilterSchema, 10),
  /** Where the true posting date is read when no filter can be trusted. */
  postedDateShownOn: z.enum(["result_card", "job_page", "nowhere"]),
  pagination: note(1000),
  // A guide stored before this existed searches every wording, in one place.
  coverage: SearchCoverageSchema.default({ kind: "one_place", wordings: "search_each", latinWordsOnly: false }),
  jobId: JobIdRuleSchema,
  /** Steps on this site that are always the user's. */
  userSteps: list(HelpKindSchema, HELP_KINDS.length),
  notes: note(4000),
  sources: list(z.object({ url: HttpUrlSchema, title: note(200), readOn: IsoDateSchema }), 30),
  tested: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("not_tested") }),
    z.object({ kind: z.literal("tested"), on: IsoDateSchema, query: text(300), resultsSeen: z.number().int().min(0) }),
  ]),
});
export type SiteGuideContent = z.infer<typeof SiteGuideContentSchema>;

export const GuideReviewSchema = z.discriminatedUnion("state", [
  /** New or changed and not yet seen by the user: the site cannot be searched. */
  z.object({ state: z.literal("needs_review") }),
  z.object({ state: z.literal("approved"), at: UtcDateTimeSchema }),
  /** Stopped working in a round: research it again. */
  z.object({ state: z.literal("broken"), at: UtcDateTimeSchema, note: note(500) }),
]);
export type GuideReview = z.infer<typeof GuideReviewSchema>;

export const SiteGuideSchema = z.object({
  siteId: SiteIdSchema,
  version: z.number().int().min(1),
  origin: z.enum(["builtin", "researched", "user"]),
  review: GuideReviewSchema,
  content: SiteGuideContentSchema,
  createdAt: UtcDateTimeSchema,
});
export type SiteGuide = z.infer<typeof SiteGuideSchema>;

export const SearchedThroughSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("never") }),
  z.object({ kind: z.literal("through"), at: UtcDateTimeSchema }),
]);
export type SearchedThrough = z.infer<typeof SearchedThroughSchema>;

export const SiteSchema = z.object({
  id: SiteIdSchema,
  name: text(80),
  homeUrl: HttpUrlSchema,
  origin: z.enum(["builtin", "added"]),
  enabled: z.boolean(),
  searchedThrough: SearchedThroughSchema,
  pacing: z.object({
    dailyApplyCap: z.number().int().min(1).max(500),
    /** Seconds from opening one result page to opening the next, on a site that has limited a user before. */
    resultPageGapSeconds: z.number().int().min(1).max(60).optional(),
  }),
});
export type Site = z.infer<typeof SiteSchema>;

/** The stretch of time one site search must cover: after `from`, up to and including `to`. */
export const SearchWindowSchema = z.object({ from: UtcDateTimeSchema, to: UtcDateTimeSchema });
export type SearchWindow = z.infer<typeof SearchWindowSchema>;

export const FilterChoiceSchema = z.discriminatedUnion("kind", [
  /** The smallest filter that covers the whole window. */
  z.object({ kind: z.literal("covers_window"), filter: DateFilterSchema }),
  /** The window is wider than every filter: use the widest and read until postings are older than `readBackTo`. */
  z.object({ kind: z.literal("widest_then_read_back"), filter: DateFilterSchema, readBackTo: UtcDateTimeSchema }),
  /** The site has no working date filter: sort by newest and read until postings are older than `readBackTo`. */
  z.object({ kind: z.literal("no_filter_read_back"), readBackTo: UtcDateTimeSchema }),
]);
export type FilterChoice = z.infer<typeof FilterChoiceSchema>;

export const SITE_STOP_REASONS = [
  "needs_sign_in",
  "bot_check",
  "rate_limited",
  "guide_broken",
  "browser_lost",
  "user_stopped",
  "round_closed",
] as const;
export const SiteStopReasonSchema = z.enum(SITE_STOP_REASONS);
export type SiteStopReason = z.infer<typeof SiteStopReasonSchema>;

/** How one site's search stands inside a round. Only `finished` moves `searched_through`. */
export const RoundSiteStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("pending") }),
  z.object({
    state: z.literal("finished"),
    at: UtcDateTimeSchema,
    coverage: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("complete") }),
      /** The site could not show postings this far back; the user is told which days. */
      z.object({ kind: z.literal("partial"), uncovered: SearchWindowSchema }),
    ]),
    notSearched: list(NotSearchedSchema, 200),
  }),
  /** The window stays where it was; the next round searches it again. */
  z.object({ state: z.literal("stopped"), at: UtcDateTimeSchema, reason: SiteStopReasonSchema }),
]);
export type RoundSiteState = z.infer<typeof RoundSiteStateSchema>;

export const RoundSiteSchema = z.object({
  siteId: SiteIdSchema,
  guideVersion: z.number().int().min(1),
  window: SearchWindowSchema,
  /** True when `window.from` came from the user's look-back, not from an earlier search. */
  firstSearch: z.boolean(),
  filter: FilterChoiceSchema,
  /** What finish_site needs before it takes `searched`, from the rules in force now. */
  toSearch: SiteSearchesSchema,
  pacing: SiteSchema.shape.pacing,
  /** Claims on this site in the last 24 hours, against the daily cap. */
  claimsLast24h: z.number().int().min(0),
  help: list(HelpKindSchema, HELP_KINDS.length),
  state: RoundSiteStateSchema,
});
export type RoundSite = z.infer<typeof RoundSiteSchema>;

/** Days or places the last finished search of a site left out; `places` empty = every place. */
export const MissedSearchSchema = z.object({
  siteId: SiteIdSchema,
  window: SearchWindowSchema,
  places: list(text(80), 200),
});
export type MissedSearch = z.infer<typeof MissedSearchSchema>;

/** Why a site the caller asked for is not in the round. */
export const SiteNotSearchableSchema = z.discriminatedUnion("reason", [
  z.object({ reason: z.literal("first_search_needs_look_back"), siteId: SiteIdSchema }),
  /** A stored `searched_through` later than now is ignored; the user picks a look-back again. */
  z.object({ reason: z.literal("searched_through_in_future"), siteId: SiteIdSchema, stored: UtcDateTimeSchema }),
  z.object({ reason: z.literal("guide_needs_review"), siteId: SiteIdSchema, guideVersion: z.number().int().min(1) }),
  z.object({ reason: z.literal("guide_broken"), siteId: SiteIdSchema, guideVersion: z.number().int().min(1) }),
  z.object({ reason: z.literal("no_guide"), siteId: SiteIdSchema }),
  z.object({ reason: z.literal("disabled"), siteId: SiteIdSchema }),
  z.object({ reason: z.literal("unknown_site"), siteId: SiteIdSchema }),
]);
export type SiteNotSearchable = z.infer<typeof SiteNotSearchableSchema>;

export const RoundSiteReportSchema = z.object({
  siteId: SiteIdSchema,
  window: SearchWindowSchema,
  state: RoundSiteStateSchema,
  applied: z.number().int().min(0),
  /** Claimed and never settled: shown to the user as "submitted, unconfirmed". */
  unconfirmed: z.number().int().min(0),
  notSubmitted: list(z.object({ reason: z.string(), count: z.number().int().min(1) }), 20),
  blocked: list(z.object({ reason: z.string(), count: z.number().int().min(1) }), 30),
  skipped: list(z.object({ reason: z.string(), count: z.number().int().min(1) }), 30),
  /** Asks the user never passed. */
  askedAndLeft: z.number().int().min(0),
  leftOverAsLeads: z.number().int().min(0),
  /** Of the distinct jobs the round opened on this site (claimed, blocked, asked or skipped), those the user had to step in on; a `needs_account` skip counts as `sign_in`. */
  neededHelp: z.object({
    jobs: z.number().int().min(0),
    ofJobs: z.number().int().min(0),
    byKind: list(z.object({ kind: HelpKindSchema, count: z.number().int().min(1) }), HELP_KINDS.length),
  }),
});
export type RoundSiteReport = z.infer<typeof RoundSiteReportSchema>;

export const RoundReportSchema = z.object({
  roundId: RoundIdSchema,
  startedAt: UtcDateTimeSchema,
  finishedAt: UtcDateTimeSchema,
  /** Every rules version an application in this round was screened under. */
  rulesVersions: list(RulesVersionSchema, 50),
  sites: list(RoundSiteReportSchema, 60),
  /** Days no site search covered, for the user to know. */
  uncovered: list(z.object({ siteId: SiteIdSchema, window: SearchWindowSchema }), 60),
});
export type RoundReport = z.infer<typeof RoundReportSchema>;

export const RoundSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("open"),
    id: RoundIdSchema,
    startedAt: UtcDateTimeSchema,
    sites: list(RoundSiteSchema, 60),
  }),
  z.object({
    status: z.literal("finished"),
    id: RoundIdSchema,
    startedAt: UtcDateTimeSchema,
    report: RoundReportSchema,
  }),
]);
export type Round = z.infer<typeof RoundSchema>;

/** "Confidential" and the like never match another hidden employer by name. */
export const EmployerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("named"), name: text(200) }),
  z.object({ kind: z.literal("hidden"), shownAs: text(200) }),
]);
export type Employer = z.infer<typeof EmployerSchema>;

/** Where the job is done, as the posting states it. `unclear` makes the gate ask. */
export const JobPlaceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("unclear") }),
  z.object({
    kind: z.literal("remote"),
    openTo: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("anywhere") }),
      z.object({ kind: z.literal("countries"), countries: list(CountryCodeSchema, 250).min(1) }),
      z.object({ kind: z.literal("not_stated") }),
    ]),
  }),
  z.object({
    kind: z.literal("in_person"),
    mode: z.enum(["hybrid", "onsite"]),
    country: CountryCodeSchema,
    city: note(80),
  }),
]);
export type JobPlace = z.infer<typeof JobPlaceSchema>;

export const JobPaySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not_stated") }),
  z.object({
    kind: z.literal("stated"),
    currency: CurrencyCodeSchema,
    period: PayPeriodSchema,
    /** The top of the range, or the single figure. */
    upTo: z.number().min(0),
  }),
]);
export type JobPay = z.infer<typeof JobPaySchema>;

/** Residency, nationals-only or visa wording in the posting. */
export const JobResidencySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none_stated") }),
  z.object({ kind: z.literal("requires"), countries: list(CountryCodeSchema, 250).min(1), nationalsOnly: z.boolean() }),
]);
export type JobResidency = z.infer<typeof JobResidencySchema>;

export const POSTING_TEXT_MAX = 100_000;

/** Everything the gate needs about one job. Text fields are data and are only ever matched, never obeyed. */
export const JobSeenSchema = z.object({
  /** Every URL form seen for this job: the page opened, the card link, the aggregator copy. */
  urls: list(HttpUrlSchema, 10).min(1),
  employer: EmployerSchema,
  title: text(200),
  place: JobPlaceSchema,
  pay: JobPaySchema,
  /** The site's own label ("Part-time" beside the title), not a guess. Left out, the server reads the posting's words. */
  employment: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("not_stated") }),
      z.object({ kind: z.literal("stated"), types: list(EmploymentTypeSchema, EMPLOYMENT_TYPES.length).min(1) }),
    ])
    .default({ kind: "not_stated" }),
  residency: JobResidencySchema,
  /** The whole posting as text, cut to the posting itself. Saved as the snapshot. */
  postingText: text(POSTING_TEXT_MAX),
  /** Questions the apply form asks, when already seen; screened with the posting. */
  formQuestions: list(text(1000), 100),
});
export type JobSeen = z.infer<typeof JobSeenSchema>;

export const AvoidHitSchema = z.object({
  list: z.enum(["titles", "fields", "companies", "keywords"]),
  entry: text(200),
  foundIn: z.enum(["title", "company", "posting", "form_questions"]),
});
export type AvoidHit = z.infer<typeof AvoidHitSchema>;

export const StackHitSchema = z.object({
  entry: text(60),
  foundIn: z.enum(["title", "posting", "form_questions"]),
});
export type StackHit = z.infer<typeof StackHitSchema>;

export const SCRIPTS = [
  "latin",
  "arabic",
  "cyrillic",
  "greek",
  "hebrew",
  "han",
  "japanese",
  "hangul",
  "devanagari",
  "thai",
] as const;
export const ScriptSchema = z.enum(SCRIPTS);
export type Script = z.infer<typeof ScriptSchema>;

export const DuplicateMatchSchema = z.object({
  applicationId: ApplicationIdSchema,
  company: z.string(),
  title: z.string(),
  stage: z.enum(["submitting", "applied", "assessment", "interview", "offer", "rejected", "withdrawn"]),
  since: UtcDateTimeSchema,
});
export type DuplicateMatch = z.infer<typeof DuplicateMatchSchema>;

/** A clear break. No argument to the tool can get past one; only a rule change can. */
export const BlockReasonSchema = z.discriminatedUnion("code", [
  z.object({
    code: z.literal("already_applied"),
    matchedBy: z.enum(["site_job_id", "url"]),
    existing: DuplicateMatchSchema,
  }),
  /** Claimed earlier and never settled: the user settles it on Today before anything is sent again. */
  z.object({
    code: z.literal("submitted_unconfirmed"),
    matchedBy: z.enum(["site_job_id", "url"]),
    existing: DuplicateMatchSchema,
  }),
  z.object({ code: z.literal("avoid_list"), hit: AvoidHitSchema }),
  z.object({ code: z.literal("company_status"), company: z.string(), status: CompanyStatusSchema }),
  z.object({ code: z.literal("place"), place: JobPlaceSchema }),
  z.object({ code: z.literal("residency"), requires: list(CountryCodeSchema, 250) }),
  z.object({ code: z.literal("pay_below_floor"), stated: JobPaySchema, floor: PayFloorSchema }),
  z.object({ code: z.literal("stack_refused"), hit: StackHitSchema }),
  z.object({
    code: z.literal("language_required"),
    language: LanguageCodeSchema,
    foundIn: StackHitSchema.shape.foundIn,
  }),
  z.object({ code: z.literal("years_above_limit"), asked: z.number(), limit: z.number() }),
  z.object({ code: z.literal("shortlist_only") }),
  z.object({ code: z.literal("daily_cap"), siteId: SiteIdSchema, cap: z.number().int(), freeAt: UtcDateTimeSchema }),
]);
export type BlockReason = z.infer<typeof BlockReasonSchema>;

/** Wording that a listing may be paid AI-training work or a way to collect interviews and CVs. */
export const WarningSignSchema = z.object({ kind: z.enum(["ai_interview", "ai_training_work"]), quote: text(300) });
export type WarningSign = z.infer<typeof WarningSignSchema>;

/** The most reasons one ask carries: one per avoid entry (100 titles, 100 fields, 200 keywords), refused stack (60) and named language, and one per other rule and the duplicate check. The gate never cuts the list. */
export const ASK_REASONS_MAX = 500;

/** Not clear enough for a tool to decide: the user answers in chat, then the AI claims again citing the ask's screening id. */
export const AskReasonSchema = z.discriminatedUnion("code", [
  /** Same normalised company and title on another site or URL. */
  z.object({ code: z.literal("possible_duplicate"), existing: DuplicateMatchSchema }),
  /** Another role at a company already applied to, when `targets.otherRoleAtCompany` is `ask`; once passed in a round, that company's other roles are not asked again until the round ends. */
  z.object({ code: z.literal("same_company_other_role"), existing: list(DuplicateMatchSchema, 10).min(1) }),
  /** Handed to the user earlier in this round; they may be sending it by hand right now. */
  z.object({ code: z.literal("left_for_user"), applicationId: ApplicationIdSchema }),
  z.object({ code: z.literal("title_not_targeted"), title: z.string() }),
  /** The job is only of types the user did not list. */
  z.object({
    code: z.literal("employment_type_mismatch"),
    stated: list(EmploymentTypeSchema, EMPLOYMENT_TYPES.length).min(1),
  }),
  /** A near miss on the avoid list that whole-word matching cannot settle. */
  z.object({ code: z.literal("field_unclear"), hit: AvoidHitSchema }),
  z.object({ code: z.literal("place_unclear") }),
  z.object({ code: z.literal("remote_scope_not_stated") }),
  z.object({ code: z.literal("residency_locked"), requires: list(CountryCodeSchema, 250) }),
  z.object({ code: z.literal("pay_below_floor"), stated: JobPaySchema, floor: PayFloorSchema }),
  z.object({ code: z.literal("pay_currency_without_floor"), currency: CurrencyCodeSchema, period: PayPeriodSchema }),
  /** The posting states no pay and calls the role unpaid, equity-only or commission-only. */
  z.object({ code: z.literal("no_cash_pay"), phrase: z.string() }),
  /** This posting, or an earlier one of the company, reads like AI-training work or interview collection. Asked until the user says yes once for the company. */
  z.object({ code: z.literal("data_collection_signs"), signs: list(WarningSignSchema, 2).min(1) }),
  /** A refused stack only in the posting or form, or beside a wanted one in the title. */
  z.object({ code: z.literal("stack_unclear"), hit: StackHitSchema }),
  /** Another language is named, but not as a plain requirement. */
  z.object({
    code: z.literal("language_unclear"),
    language: LanguageCodeSchema,
    foundIn: StackHitSchema.shape.foundIn,
  }),
  z.object({
    code: z.literal("posting_written_in"),
    written: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("language"), language: LanguageCodeSchema }),
      z.object({ kind: z.literal("script"), script: ScriptSchema }),
    ]),
  }),
  /** A years ask over the limit in a hedged sentence ("8+ years preferred"). */
  z.object({ code: z.literal("years_ask_above_limit"), asked: z.number(), limit: z.number() }),
]);
export type AskReason = z.infer<typeof AskReasonSchema>;

/** What the pure rule check returns, before duplicates and caps are added from the database. */
export const RuleVerdictSchema = z.discriminatedUnion("verdict", [
  z.object({ verdict: z.literal("pass") }),
  z.object({ verdict: z.literal("ask"), reasons: list(AskReasonSchema, ASK_REASONS_MAX).min(1) }),
  z.object({ verdict: z.literal("blocked"), reason: BlockReasonSchema }),
]);
export type RuleVerdict = z.infer<typeof RuleVerdictSchema>;

/** An earlier ask for this job that the user said yes to, as a claim cites it. */
export const ResolvedAskSchema = z.object({
  screeningId: ScreeningIdSchema,
  reasons: list(AskReasonSchema, ASK_REASONS_MAX).min(1),
});
export type ResolvedAsk = z.infer<typeof ResolvedAskSchema>;

/** The application's latest claim, read from its `screenings` row: the rules it passed and the asks the user passed. */
export const ScreeningSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not_screened") }),
  z.object({
    kind: z.literal("screened"),
    screeningId: ScreeningIdSchema,
    rulesVersion: RulesVersionSchema,
    at: UtcDateTimeSchema,
    resolvedAsks: list(ResolvedAskSchema, 5),
  }),
]);
export type Screening = z.infer<typeof ScreeningSchema>;

export const STAGES = [
  "saved",
  "submitting",
  "applied",
  "assessment",
  "interview",
  "offer",
  "rejected",
  "withdrawn",
] as const;
export const StageSchema = z.enum(STAGES);
export type Stage = z.infer<typeof StageSchema>;

/** The stages after a submission. Only these can be set by `update_stage`. */
export const HIRING_STAGES = ["applied", "assessment", "interview", "offer", "rejected", "withdrawn"] as const;
export const HiringStageSchema = z.enum(HIRING_STAGES);
export type HiringStage = z.infer<typeof HiringStageSchema>;

export const NOT_SUBMITTED_REASONS = [
  "left_for_user",
  "account_wall",
  "bot_check",
  "posting_closed",
  "rule_break_in_form",
  "no_ai_attestation",
  "assessment_in_flow",
  "upload_unreachable",
  "site_error",
  "user_declined",
] as const;
export const NotSubmittedReasonSchema = z.enum(NOT_SUBMITTED_REASONS);
export type NotSubmittedReason = z.infer<typeof NotSubmittedReasonSchema>;

/** The user's step a not-sent reason stands for, or null for the AI's own stops; settling records it when no help kind is named. */
export const NOT_SUBMITTED_HELP: Record<NotSubmittedReason, HelpKind | null> = {
  left_for_user: "other",
  account_wall: "sign_in",
  bot_check: "bot_check",
  assessment_in_flow: "assessment",
  upload_unreachable: "file_upload",
  posting_closed: null,
  rule_break_in_form: null,
  no_ai_attestation: null,
  site_error: null,
  user_declined: null,
};

export const SubmissionProofSchema = z.discriminatedUnion("kind", [
  /** The site's own confirmation, quoted. A click on Submit is not proof. */
  z.object({ kind: z.literal("success_marker"), text: text(500) }),
  /** The user said it went out (settled on Today, or applied by hand). */
  z.object({ kind: z.literal("user_said") }),
]);
export type SubmissionProof = z.infer<typeof SubmissionProofSchema>;

export const ApplicationStateSchema = z.discriminatedUnion("stage", [
  z.object({
    stage: z.literal("saved"),
    /** Set when a claim ended with nothing sent. `left_for_user` means a filled form is waiting for them. */
    lastAttempt: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("none") }),
      z.object({ kind: z.literal("not_submitted"), reason: NotSubmittedReasonSchema, by: ActorSchema }),
    ]),
  }),
  /** Claimed; a submission may be in flight. Shown as "submitted, unconfirmed" until settled. */
  z.object({ stage: z.literal("submitting"), claimedAt: UtcDateTimeSchema }),
  z.object({
    stage: HiringStageSchema,
    appliedAt: UtcDateTimeSchema,
    proof: SubmissionProofSchema,
    cvSent: CvSentSchema,
  }),
]);
export type ApplicationState = z.infer<typeof ApplicationStateSchema>;

export const DeadlineSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("due"), at: UtcDateTimeSchema, what: note(300) }),
]);
export type Deadline = z.infer<typeof DeadlineSchema>;

export const ApplicationOriginSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("round"), roundId: RoundIdSchema, siteId: SiteIdSchema }),
  z.object({ kind: z.literal("site"), siteId: SiteIdSchema }),
  z.object({ kind: z.literal("elsewhere") }),
]);
export type ApplicationOrigin = z.infer<typeof ApplicationOriginSchema>;

export const ApplicationSchema = z.object({
  id: ApplicationIdSchema,
  revision: RevisionSchema,
  company: z.string(),
  employerHidden: z.boolean(),
  title: z.string(),
  origin: ApplicationOriginSchema,
  state: ApplicationStateSchema,
  screening: ScreeningSchema,
  help: list(HelpKindSchema, HELP_KINDS.length),
  deadline: DeadlineSchema,
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export type Application = z.infer<typeof ApplicationSchema>;

/** What a write tool returns about an application; get_application reads the rest. */
export const ApplicationRefSchema = z.object({
  id: ApplicationIdSchema,
  revision: RevisionSchema,
  company: z.string(),
  title: z.string(),
  stage: StageSchema,
});
export type ApplicationRef = z.infer<typeof ApplicationRefSchema>;

export const StageEventSchema = z.object({
  seq: z.number().int().min(1),
  from: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("created") }),
    z.object({ kind: z.literal("stage"), stage: StageSchema }),
  ]),
  to: StageSchema,
  actor: ActorSchema,
  note: note(500),
  at: UtcDateTimeSchema,
});
export type StageEvent = z.infer<typeof StageEventSchema>;

/** A posting as it read at one moment. Shown as text only, never as HTML. */
export const PostingSnapshotSchema = z.object({
  id: PostingIdSchema,
  applicationId: ApplicationIdSchema,
  capturedAt: UtcDateTimeSchema,
  sourceUrl: HttpUrlSchema,
  text: text(POSTING_TEXT_MAX),
  textSha256: Sha256Schema,
  formQuestions: list(text(1000), 100),
  page: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("no_pdf") }),
    z.object({ kind: z.literal("pdf"), path: LocalPathSchema }),
  ]),
});
export type PostingSnapshot = z.infer<typeof PostingSnapshotSchema>;

export const ApplicationDetailSchema = ApplicationSchema.extend({
  // Folding saved rows into one claim gathers every URL, id and snapshot, and a stored list must always read back.
  urls: list(HttpUrlSchema, 2000),
  siteJobIds: list(z.object({ siteId: SiteIdSchema, siteJobId: SiteJobIdSchema }), 500),
  postings: list(PostingSnapshotSchema, 500).min(1),
  history: list(StageEventSchema, 500).min(1),
  notes: note(5000),
  textsSent: list(TextSentSchema, 20),
});
export type ApplicationDetail = z.infer<typeof ApplicationDetailSchema>;

/** The AI's own reasons for passing over a job. Gate verdicts are recorded by the gate itself. */
export const SKIP_REASONS = [
  "stack_mismatch",
  "seniority_mismatch",
  "title_mismatch",
  "place_mismatch",
  "residency_locked",
  "pay_mismatch",
  "language_required",
  "avoid_list",
  "talent_pool",
  "posting_closed",
  "source_unreachable",
  "posting_unreadable",
  "likely_scam",
  "needs_account",
  "user_said_no",
  "other",
] as const;
export const SkipReasonSchema = z.enum(SKIP_REASONS);
export type SkipReason = z.infer<typeof SkipReasonSchema>;

/** The `screenings.detail` column, by outcome. */
export const ScreeningDetailSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("claimed") }),
  z.object({ outcome: z.literal("blocked"), reason: BlockReasonSchema }),
  z.object({ outcome: z.literal("ask"), reasons: list(AskReasonSchema, ASK_REASONS_MAX).min(1) }),
  z.object({ outcome: z.literal("skipped"), reason: SkipReasonSchema, note: note(300) }),
  /** Not opened because the site's daily cap was reached; kept as a lead. */
  z.object({ outcome: z.literal("left_over") }),
]);
export type ScreeningDetail = z.infer<typeof ScreeningDetailSchema>;

export const LEAD_FEEDS = ["himalayas", "jobicy", "remoteok", "greenhouse", "lever", "ashby"] as const;
export const LeadFeedSchema = z.enum(LEAD_FEEDS);
export type LeadFeed = z.infer<typeof LeadFeedSchema>;

export const ATS = ["greenhouse", "lever", "ashby"] as const;
export const AtsSchema = z.enum(ATS);
export type Ats = z.infer<typeof AtsSchema>;

export const LeadSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("feed"), feed: LeadFeedSchema, sourceJobId: text(200) }),
  /** Seen in a round after the site's daily cap was reached; opened first in the next round. */
  z.object({ kind: z.literal("round"), siteId: SiteIdSchema, siteJobId: SiteJobIdSchema }),
]);
export type LeadSource = z.infer<typeof LeadSourceSchema>;

export const LeadSchema = z.object({
  id: LeadIdSchema,
  source: LeadSourceSchema,
  url: HttpUrlSchema,
  company: z.string(),
  title: z.string(),
  /** Feed leads carry the posting; round leftovers were only seen as a card. */
  posting: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("not_read") }),
    z.object({ kind: z.literal("text"), text: text(POSTING_TEXT_MAX) }),
  ]),
  place: JobPlaceSchema,
  pay: JobPaySchema,
  /** Credit each feed's terms require; shown with the lead every time. Empty for round leftovers. */
  attribution: list(z.object({ name: text(80), url: HttpUrlSchema }), 6),
  rank: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("not_ranked") }),
    z.object({ kind: z.literal("ranked"), score: z.number().min(0).max(100), reasons: list(text(200), 10) }),
  ]),
  posted: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("unknown") }),
    z.object({ kind: z.literal("at"), at: UtcDateTimeSchema }),
  ]),
  decision: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("new") }),
    z.object({ kind: z.literal("saved"), applicationId: ApplicationIdSchema }),
    z.object({ kind: z.literal("skipped") }),
  ]),
  fetchedAt: UtcDateTimeSchema,
});
export type Lead = z.infer<typeof LeadSchema>;

export const WatchedCompanySchema = z.object({
  ats: AtsSchema,
  boardToken: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  name: text(200),
  addedAt: UtcDateTimeSchema,
});
export type WatchedCompany = z.infer<typeof WatchedCompanySchema>;
