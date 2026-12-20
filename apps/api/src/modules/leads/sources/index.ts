import type { FeedName as LeadSource } from "@/modules/leads/feed-types";
import { ashby, greenhouse, lever } from "./boards";
import type { Fetch, FxTable, LeadDraft } from "./common";
import { himalayas } from "./himalayas";
import { jobicy } from "./jobicy";
import { remoteok } from "./remoteok";

/** Search sources take a title wording; board sources take the company's board token. */
export type Adapter = (fetchImpl: Fetch, query: string, fx: FxTable) => Promise<LeadDraft[]>;

export const SOURCES: Record<LeadSource, Adapter> = { himalayas, jobicy, remoteok, greenhouse, lever, ashby };
