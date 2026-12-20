import { z } from "zod";
import type { Workplace } from "@/modules/leads/feed-types";
import {
  employmentType,
  type Fetch,
  type FxTable,
  getJson,
  htmlToText,
  iso,
  type LeadDraft,
  period,
  place,
  salary,
  seniority,
  slug,
} from "./common";
import { items } from "./items";

/** Company career boards: the user names the company, so every lead is first-party. */

const GreenhouseJob = z.object({
  id: z.number(),
  title: z.string(),
  company_name: z.string().nullish(),
  absolute_url: z.url(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  first_published: z.string().nullish(),
  updated_at: z.string(),
  content: z.string().nullish(),
  departments: z.array(z.object({ name: z.string() })).nullish(),
});

export async function greenhouse(fetchImpl: Fetch, board: string, _fx: FxTable): Promise<LeadDraft[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`;
  const body = (await getJson(fetchImpl, url)) as { jobs?: unknown };
  return items(body.jobs, GreenhouseJob).map((job) => {
    const company = job.company_name ?? board;
    const locations = job.location?.name ? [job.location.name] : [];
    return {
      source: "greenhouse",
      sourceId: String(job.id),
      sourceUrl: job.absolute_url,
      applyUrl: job.absolute_url,
      attribution: [{ name: `${company} careers`, url: job.absolute_url }],
      title: job.title,
      company,
      companySlug: slug(company),
      locations,
      ...place(locations),
      timezones: null,
      seniority: seniority(null, job.title),
      employmentType: "unknown",
      salary: null,
      tags: (job.departments ?? []).map((d) => d.name.toLowerCase()),
      descriptionText: htmlToText(job.content),
      postedAt: iso(job.first_published ?? job.updated_at) ?? new Date().toISOString(),
      expiresAt: null,
      board,
    };
  });
}

const LeverJob = z.object({
  id: z.string(),
  text: z.string(),
  categories: z
    .object({
      commitment: z.string().nullish(),
      location: z.string().nullish(),
      team: z.string().nullish(),
      allLocations: z.array(z.string()).nullish(),
    })
    .nullish(),
  country: z.string().nullish(),
  workplaceType: z.string().nullish(),
  createdAt: z.number(),
  descriptionPlain: z.string().nullish(),
  lists: z.array(z.object({ text: z.string(), content: z.string() })).nullish(),
  additionalPlain: z.string().nullish(),
  hostedUrl: z.url(),
  applyUrl: z.url(),
  salaryRange: z
    .object({
      min: z.number().nullish(),
      max: z.number().nullish(),
      currency: z.string().nullish(),
      interval: z.string().nullish(),
    })
    .nullish(),
});

const WORKPLACES: Record<string, Workplace> = {
  remote: "remote",
  hybrid: "hybrid",
  onsite: "onsite",
  "on-site": "onsite",
};

export async function lever(fetchImpl: Fetch, board: string, fx: FxTable): Promise<LeadDraft[]> {
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`;
  return items(await getJson(fetchImpl, url), LeverJob).map((job) => {
    const locations = job.categories?.allLocations ?? (job.categories?.location ? [job.categories.location] : []);
    const located = place(locations, WORKPLACES[job.workplaceType?.toLowerCase() ?? ""]);
    const sections = (job.lists ?? []).map((list) => `${list.text}\n${htmlToText(list.content)}`);
    return {
      source: "lever",
      sourceId: job.id,
      sourceUrl: job.hostedUrl,
      applyUrl: job.applyUrl,
      attribution: [{ name: `${board} careers`, url: job.hostedUrl }],
      title: job.text,
      company: board,
      companySlug: slug(board),
      locations,
      ...located,
      countries: job.country ? [job.country.toUpperCase()] : located.countries,
      timezones: null,
      seniority: seniority(null, job.text),
      employmentType: employmentType(job.categories?.commitment),
      salary: job.salaryRange ? salary({ ...job.salaryRange, period: period(job.salaryRange.interval) }, fx) : null,
      tags: job.categories?.team ? [job.categories.team.toLowerCase()] : [],
      descriptionText: [job.descriptionPlain ?? "", ...sections, job.additionalPlain ?? ""]
        .join("\n\n")
        .trim()
        .slice(0, 20_000),
      postedAt: iso(job.createdAt) ?? new Date().toISOString(),
      expiresAt: null,
      board,
    };
  });
}

const Component = z.object({
  compensationType: z.string(),
  interval: z.string().nullish(),
  currencyCode: z.string().nullish(),
  minValue: z.number().nullish(),
  maxValue: z.number().nullish(),
});

const AshbyJob = z.object({
  id: z.string(),
  title: z.string(),
  team: z.string().nullish(),
  department: z.string().nullish(),
  employmentType: z.string().nullish(),
  location: z.string().nullish(),
  secondaryLocations: z.array(z.object({ location: z.string() })).nullish(),
  isRemote: z.boolean().nullish(),
  workplaceType: z.string().nullish(),
  publishedAt: z.string(),
  isListed: z.boolean().nullish(),
  jobUrl: z.url(),
  applyUrl: z.url(),
  descriptionPlain: z.string().nullish(),
  compensation: z
    .object({ compensationTierSummary: z.string().nullish(), summaryComponents: z.array(Component).nullish() })
    .nullish(),
});

export async function ashby(fetchImpl: Fetch, board: string, fx: FxTable): Promise<LeadDraft[]> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`;
  const body = (await getJson(fetchImpl, url)) as { jobs?: unknown };
  return items(body.jobs, AshbyJob)
    .filter((job) => job.isListed !== false)
    .map((job) => {
      const locations = [job.location, ...(job.secondaryLocations ?? []).map((s) => s.location)].filter(
        (value): value is string => Boolean(value),
      );
      const pay = job.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary");
      return {
        source: "ashby",
        sourceId: job.id,
        sourceUrl: job.jobUrl,
        applyUrl: job.applyUrl,
        attribution: [{ name: `${board} careers`, url: job.jobUrl }],
        title: job.title,
        company: board,
        companySlug: slug(board),
        locations,
        ...place(locations, job.isRemote ? "remote" : WORKPLACES[job.workplaceType?.toLowerCase() ?? ""]),
        timezones: null,
        seniority: seniority(null, job.title),
        employmentType: employmentType(job.employmentType),
        salary: pay
          ? salary(
              {
                min: pay.minValue,
                max: pay.maxValue,
                currency: pay.currencyCode,
                period: period(pay.interval?.replace(/^1 /, "")),
                raw: job.compensation?.compensationTierSummary,
              },
              fx,
            )
          : null,
        tags: [job.team, job.department].filter((tag): tag is string => Boolean(tag)).map((tag) => tag.toLowerCase()),
        descriptionText: (job.descriptionPlain ?? "").trim().slice(0, 20_000),
        postedAt: iso(job.publishedAt) ?? new Date().toISOString(),
        expiresAt: null,
        board,
      };
    });
}
