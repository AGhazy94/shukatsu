// Type imports only, so plain Node scripts (verify-shukatsu, the fake board) can import this .ts file as it is.
import type { SiteId, SiteSearches } from "../domain.js";

/** A `searched` outcome for finish_site that ran every search `start_round` listed for the site. */
export function searchedWhole(round: { sites: readonly { siteId: SiteId; toSearch: SiteSearches }[] }, siteId: string) {
  const site = round.sites.find((s) => s.siteId === siteId);
  if (!site) throw new Error(`the round has no site ${siteId}`);
  const { words, places } = site.toSearch;
  return {
    kind: "searched" as const,
    reachedBackTo: { kind: "whole_window" as const },
    searches: places.map((p) => ({ place: p.name, words: [...words] })),
  };
}
