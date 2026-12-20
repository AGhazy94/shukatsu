import { z } from "zod";
import {
  type Fetch,
  type FxTable,
  getJson,
  htmlToText,
  iso,
  type LeadDraft,
  place,
  salary,
  seniority,
  slug,
} from "./common";
import { items } from "./items";

const Job = z.object({
  id: z.coerce.string(),
  position: z.string(),
  company: z.string(),
  tags: z.array(z.string()).nullish(),
  description: z.string().nullish(),
  location: z.string().nullish(),
  salary_min: z.number().nullish(),
  salary_max: z.number().nullish(),
  date: z.string(),
  apply_url: z.url(),
  url: z.url(),
});

/** Remote OK serves its newest jobs as one feed with no search, so the title is ignored. */
export async function remoteok(fetchImpl: Fetch, _title: string, fx: FxTable): Promise<LeadDraft[]> {
  const body = await getJson(fetchImpl, "https://remoteok.com/api");
  return items(body, Job).map((job) => {
    const locations = job.location ? [job.location] : [];
    return {
      source: "remoteok",
      sourceId: job.id,
      sourceUrl: job.url,
      applyUrl: job.apply_url,
      // Terms: name Remote OK and link back to its page with a followed link.
      attribution: [{ name: "Remote OK", url: job.url }],
      title: job.position,
      company: job.company,
      companySlug: slug(job.company),
      locations,
      ...place(locations, "remote"),
      timezones: null,
      seniority: seniority(null, job.position),
      employmentType: "unknown",
      salary: salary({ min: job.salary_min, max: job.salary_max, currency: "USD", period: "year" }, fx),
      tags: (job.tags ?? []).map((tag) => tag.toLowerCase()),
      descriptionText: htmlToText(job.description),
      postedAt: iso(job.date) ?? new Date().toISOString(),
      expiresAt: null,
      board: null,
    };
  });
}
