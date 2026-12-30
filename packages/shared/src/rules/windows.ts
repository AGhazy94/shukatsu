import type { DateFilter, FilterChoice, SearchedThrough, SearchWindow, UtcDateTime } from "../domain.js";

export type WindowPlan =
  /** `leftOut`: days since the last search that a shorter look-back leaves out. */
  | { kind: "window"; window: SearchWindow; firstSearch: boolean; leftOut: SearchWindow | null }
  /** Never searched and no look-back given: the user says how far back to go. */
  | { kind: "needs_look_back" }
  /** `searchedThrough` is later than `now`: ignored, and the user picks a look-back again. */
  | { kind: "in_future"; stored: UtcDateTime };

const DAY_MS = 86_400_000;
const at = (ms: number) => new Date(ms).toISOString() as UtcDateTime;

/** The window a site search must cover: from `now - lookBackDays` when the user named days, else from `searchedThrough`, to `now`. */
export function planSearchWindow(
  searchedThrough: SearchedThrough,
  now: UtcDateTime,
  lookBack: { kind: "not_given" } | { kind: "days"; days: number },
): WindowPlan {
  if (searchedThrough.kind === "through") {
    if (searchedThrough.at > now) return { kind: "in_future", stored: searchedThrough.at };
    const from = lookBack.kind === "days" ? at(Date.parse(now) - lookBack.days * DAY_MS) : searchedThrough.at;
    const leftOut = from > searchedThrough.at ? { from: searchedThrough.at, to: from } : null;
    return { kind: "window", window: { from, to: now }, firstSearch: false, leftOut };
  }
  if (lookBack.kind === "not_given") return { kind: "needs_look_back" };
  const from = at(Date.parse(now) - lookBack.days * DAY_MS);
  return { kind: "window", window: { from, to: now }, firstSearch: true, leftOut: null };
}

/** The smallest filter whose reach covers the whole window, never the nearest; when none does, the widest with a read-back mark; when the list is empty, read-back with no filter. Filters the guide marks as not working must be left out by the caller. */
export function chooseSearchFilter(filters: readonly DateFilter[], window: SearchWindow): FilterChoice {
  const span = (Date.parse(window.to) - Date.parse(window.from)) / 1000;
  const bySize = [...filters].sort((a, b) => a.coversSeconds - b.coversSeconds);
  const covering = bySize.find((filter) => filter.coversSeconds >= span);
  if (covering) return { kind: "covers_window", filter: covering };
  const widest = bySize.at(-1);
  if (widest) return { kind: "widest_then_read_back", filter: widest, readBackTo: window.from };
  return { kind: "no_filter_read_back", readBackTo: window.from };
}

/** What part of the window stayed unsearched when the site could only show postings back to `reachedBackTo`; "complete" when that is at or before `window.from`. */
export function windowCoverage(
  window: SearchWindow,
  reachedBackTo: UtcDateTime,
): { kind: "complete" } | { kind: "partial"; uncovered: SearchWindow } {
  if (reachedBackTo <= window.from) return { kind: "complete" };
  return { kind: "partial", uncovered: { from: window.from, to: reachedBackTo } };
}

/** Whether a card's posted date falls inside the window; an unreadable or missing date counts as inside, so nothing is dropped on a guess. */
export function postedInsideWindow(
  window: SearchWindow,
  posted: { kind: "at"; at: UtcDateTime } | { kind: "unknown" },
): boolean {
  return posted.kind === "unknown" || (posted.at > window.from && posted.at <= window.to);
}
