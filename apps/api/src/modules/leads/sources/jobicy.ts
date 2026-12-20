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
  id: z.number(),
  url: z.url(),
  jobTitle: z.string(),
  companyName: z.string(),
  companySlug: z.string().nullish(),
  jobIndustry: z.array(z.string()).nullish(),
  jobType: z.array(z.string()).nullish(),
  jobGeo: z.string().nullish(),
  jobLevel: z.string().nullish(),
  jobDescription: z.string().nullish(),
  pubDate: z.string(),
  expiryDate: z.string().nullish(),
  salaryMin: z.number().nullish(),
  salaryMax: z.number().nullish(),
  salaryCurrency: z.string().nullish(),
  salaryPeriod: z.string().nullish(),
});

export async function jobicy(fetchImpl: Fetch, title: string, fx: FxTable): Promise<LeadDraft[]> {
  const url = `https://jobicy.com/api/jobs?${new URLSearchParams({ count: "50", tag: title })}`;
  const body = (await getJson(fetchImpl, url)) as { jobs?: unknown };
  return items(body.jobs, Job).map((job) => {
    const geo = job.jobGeo ? job.jobGeo.split(/,\s*/) : [];
    return {
      source: "jobicy",
      sourceId: String(job.id),
      sourceUrl: job.url,
      applyUrl: job.url,
      attribution: [{ name: "Jobicy", url: job.url }],
      title: job.jobTitle,
      company: job.companyName,
      companySlug: job.companySlug ?? slug(job.companyName),
      locations: geo,
      ...place(geo, "remote"),
      timezones: null,
      seniority: seniority(job.jobLevel, job.jobTitle),
      employmentType: employmentType(job.jobType?.[0]),
      salary: salary(
        { min: job.salaryMin, max: job.salaryMax, currency: job.salaryCurrency, period: period(job.salaryPeriod) },
        fx,
      ),
      tags: (job.jobIndustry ?? []).map((tag) => tag.toLowerCase()),
      descriptionText: htmlToText(job.jobDescription),
      postedAt: iso(job.pubDate) ?? new Date().toISOString(),
      expiresAt: iso(job.expiryDate),
      board: null,
    };
  });
}
