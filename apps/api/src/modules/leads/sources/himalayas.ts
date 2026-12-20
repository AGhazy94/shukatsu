import { z } from "zod";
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

const Job = z.object({
  guid: z.url(),
  title: z.string(),
  companyName: z.string(),
  companySlug: z.string().nullish(),
  employmentType: z.string().nullish(),
  minSalary: z.number().nullish(),
  maxSalary: z.number().nullish(),
  salaryPeriod: z.string().nullish(),
  currency: z.string().nullish(),
  seniority: z.array(z.string()).nullish(),
  locationRestrictions: z.array(z.string()).nullish(),
  timezoneRestrictions: z.array(z.number()).nullish(),
  categories: z.array(z.string()).nullish(),
  description: z.string().nullish(),
  pubDate: z.number(),
  expiryDate: z.number().nullish(),
  applicationLink: z.url(),
});

export async function himalayas(fetchImpl: Fetch, title: string, fx: FxTable): Promise<LeadDraft[]> {
  const url = `https://himalayas.app/jobs/api/search?${new URLSearchParams({ q: title, sort: "recent" })}`;
  const body = (await getJson(fetchImpl, url)) as { jobs?: unknown };
  return items(body.jobs, Job).map((job) => {
    const restrictions = job.locationRestrictions ?? [];
    const zones = job.timezoneRestrictions ?? [];
    return {
      source: "himalayas",
      sourceId: job.guid,
      sourceUrl: job.guid,
      // Himalayas' terms require the apply link exactly as given.
      applyUrl: job.applicationLink,
      attribution: [{ name: "Himalayas", url: job.guid }],
      title: job.title,
      company: job.companyName,
      companySlug: job.companySlug ?? slug(job.companyName),
      locations: restrictions,
      // Every Himalayas job is remote; no restriction means anywhere.
      ...place(restrictions.length ? restrictions : ["Worldwide"], "remote"),
      timezones: zones.length ? { minUtcOffset: Math.min(...zones), maxUtcOffset: Math.max(...zones) } : null,
      seniority: seniority(job.seniority?.[0], job.title),
      employmentType: employmentType(job.employmentType),
      salary: salary(
        { min: job.minSalary, max: job.maxSalary, currency: job.currency, period: period(job.salaryPeriod) },
        fx,
      ),
      tags: (job.categories ?? []).map((tag) => tag.toLowerCase()),
      descriptionText: htmlToText(job.description),
      postedAt: iso(job.pubDate) ?? new Date().toISOString(),
      expiresAt: iso(job.expiryDate),
      board: null,
    };
  });
}
