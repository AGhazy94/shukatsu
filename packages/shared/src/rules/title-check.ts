import { MISSED_TITLES_MAX, type TargetTitle, type TitleCheck } from "../domain.js";
import { matchTargetTitle } from "./claim.js";
import { normaliseTitle } from "./identity.js";

/** Which of these job titles the target titles match, by the gate's own rule. Spellings the gate reads as one title count as one, shown as first met. */
export function checkTitles(titles: readonly TargetTitle[], jobTitles: readonly string[]): TitleCheck {
  const missed = jobTitles.filter((title) => matchTargetTitle(titles, title).kind === "none");
  const counts = new Map<string, { title: string; count: number }>();
  for (const title of missed) {
    const key = normaliseTitle(title);
    const seen = counts.get(key);
    if (seen) seen.count += 1;
    else counts.set(key, { title, count: 1 });
  }
  const missedTitles = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, MISSED_TITLES_MAX);
  return {
    pastApplications: jobTitles.length,
    matched: jobTitles.length - missed.length,
    missed: missed.length,
    missedTitles,
    titlesLeftOut: counts.size - missedTitles.length,
  };
}
