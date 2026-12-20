/**
 * Shapes the public-feed adapters and the ranking read. They predate the domain model and stay inside
 * this module: `rankingProfile` builds the ranking's view of the user from the facts and rules.
 */
import { z } from "zod";

export type FeedName = "himalayas" | "jobicy" | "remoteok" | "greenhouse" | "lever" | "ashby";
export type Workplace = "remote" | "hybrid" | "onsite" | "unknown";
export type WorkMode = "remote" | "hybrid" | "onsite";
export type LeadSeniority =
  | "intern"
  | "entry"
  | "junior"
  | "mid"
  | "senior"
  | "staff"
  | "lead"
  | "manager"
  | "director"
  | "executive"
  | "unknown";
export type EmploymentType = "full_time" | "part_time" | "contract" | "internship" | "temporary" | "unknown";

export type Salary = {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: "hour" | "day" | "month" | "year" | null;
  annualMinUsd: number | null;
  annualMaxUsd: number | null;
  raw: string | null;
};

export type JobLead = {
  id: string;
  source: FeedName;
  sourceId: string;
  sourceUrl: string;
  applyUrl: string;
  /** One entry per source that listed this role; each must be shown with the lead. */
  attribution: { name: string; url: string }[];
  title: string;
  company: string;
  companySlug: string;
  locations: string[];
  countries: string[];
  workplace: Workplace;
  remoteRegions: string[];
  timezones: { minUtcOffset: number; maxUtcOffset: number } | null;
  seniority: LeadSeniority;
  employmentType: EmploymentType;
  salary: Salary | null;
  tags: string[];
  descriptionText: string;
  postedAt: string;
  expiresAt: string | null;
  fetchedAt: string;
  closedAt: string | null;
  dedupeKey: string;
};

export type RankedLead = { lead: JobLead; score: number; reasons: string[]; gaps: string[]; blockers: string[] };

const str = (max: number) => z.string().trim().min(1).max(max);
const list = <T extends z.ZodType>(item: T, max = 50) => z.array(item).max(max).default([]);
const country = () => z.string().trim().toUpperCase().length(2);
const WORK_MODES = ["remote", "hybrid", "onsite"] as const;
const SENIORITY_LEVELS = ["intern", "junior", "mid", "senior", "lead", "principal"] as const;
const CONTRACT_TYPES = ["full_time", "part_time", "contract", "temporary", "freelance", "internship"] as const;

/** The ranking's view of the user; every field has a default so `parse({})` is a complete empty profile. */
export const ProfileSchema = z.object({
  homeCountry: country().optional(),
  timezone: z.string().trim().max(60).default(""),
  yearsExperience: z.number().min(0).max(60).nullable().default(null),
  targets: z
    .object({
      titles: list(
        z.object({
          name: str(100),
          wordings: list(str(100), 20),
          searchAlone: z.boolean().default(true),
          note: z.string().trim().max(300).default(""),
        }),
        20,
      ),
    })
    .prefault({}),
  skills: z
    .object({
      inside: list(str(60), 100),
      outside: list(str(60), 100),
      conditional: list(z.object({ skill: str(60), onlyWith: str(120) }), 20),
      unbackedClaims: list(str(120), 20),
    })
    .prefault({}),
  seniority: z
    .object({ levels: list(z.enum(SENIORITY_LEVELS), 6), applyToStretch: z.boolean().default(true) })
    .prefault({}),
  contractTypes: z.array(z.enum(CONTRACT_TYPES)).default(["full_time"]),
  locations: list(z.object({ country: country(), modes: z.array(z.enum(WORK_MODES)).min(1).default(["remote"]) }), 60),
  remoteWorldwide: z.boolean().default(true),
  workAuthorization: list(country(), 60),
  salary: z
    .object({
      floors: list(
        z.object({
          region: str(60).default("default"),
          modes: z.array(z.enum(WORK_MODES)).default([...WORK_MODES]),
          currency: z.string().trim().toUpperCase().length(3),
          min: z.number().int().nonnegative(),
          max: z.number().int().nonnegative().nullable().default(null),
          period: z.enum(["hour", "month", "year"]).default("month"),
        }),
        20,
      ),
    })
    .prefault({}),
  exclusions: z
    .object({
      keywords: list(str(80), 100),
      companies: list(str(120), 200),
      roleKinds: list(str(80), 20),
      onsiteCountries: list(country(), 60),
      residencyLocked: z.boolean().default(true),
    })
    .prefault({}),
  doNotReapply: list(z.object({ company: str(200), title: z.string().trim().max(200).default("") }), 2000),
});
export type Profile = z.output<typeof ProfileSchema>;
