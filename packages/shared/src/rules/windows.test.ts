import { describe, expect, it } from "vitest";
import type { DateFilter, IsoDate, SearchWindow, UtcDateTime } from "../domain";
import { chooseSearchFilter, planSearchWindow, postedInsideWindow, windowCoverage } from "./windows";

const t = (s: string) => s as UtcDateTime;
const HOUR = 3600;
const DAY = 24 * HOUR;
const filter = (label: string, coversSeconds: number): DateFilter => ({
  label,
  coversSeconds,
  parameter: "f_TPR",
  value: `r${coversSeconds}`,
  lastVerified: "2026-12-01" as IsoDate,
});
const day = filter("Past 24 hours", DAY);
const week = filter("Past week", 7 * DAY);
const month = filter("Past month", 30 * DAY);
const now = t("2026-12-20T12:00:00.000Z");

describe("planSearchWindow", () => {
  it("starts where the last finished search ended, or as far back as the user asks", () => {
    const at = t("2026-12-17T12:00:00.000Z");
    const plan = (days?: number) =>
      planSearchWindow({ kind: "through", at }, now, days ? { kind: "days", days } : { kind: "not_given" });
    const window = (from: string) => ({ kind: "window", window: { from, to: now }, firstSearch: false });
    expect(plan()).toEqual({ ...window(at), leftOut: null });
    expect(plan(10)).toEqual({ ...window("2026-12-10T12:00:00.000Z"), leftOut: null });
    const from = "2026-12-19T12:00:00.000Z";
    expect(plan(1)).toEqual({ ...window(from), leftOut: { from: at, to: from } });
  });

  it("asks for a look-back on a first search, then uses it", () => {
    expect(planSearchWindow({ kind: "never" }, now, { kind: "not_given" })).toEqual({ kind: "needs_look_back" });
    expect(planSearchWindow({ kind: "never" }, now, { kind: "days", days: 3 })).toEqual({
      kind: "window",
      window: { from: "2026-12-17T12:00:00.000Z", to: now },
      firstSearch: true,
      leftOut: null,
    });
  });

  it("ignores a searched-through time in the future", () => {
    const stored = t("2026-12-21T00:00:00.000Z");
    expect(planSearchWindow({ kind: "through", at: stored }, now, { kind: "days", days: 3 })).toEqual({
      kind: "in_future",
      stored,
    });
  });
});

describe("chooseSearchFilter", () => {
  const window = (days: number): SearchWindow => ({
    from: t(new Date(Date.parse(now) - days * DAY * 1000).toISOString()),
    to: now,
  });

  it("picks the smallest filter that covers the whole window, never the nearest", () => {
    expect(chooseSearchFilter([month, day, week], window(1))).toEqual({ kind: "covers_window", filter: day });
    // Eight days is nearest to "past week" but a week leaves a day unsearched.
    expect(chooseSearchFilter([day, week, month], window(8))).toEqual({ kind: "covers_window", filter: month });
  });

  it("falls back to the widest filter with a read-back when none covers it", () => {
    const wide = window(45);
    expect(chooseSearchFilter([day, week, month], wide)).toEqual({
      kind: "widest_then_read_back",
      filter: month,
      readBackTo: wide.from,
    });
  });

  it("reads back with no filter when the site has none", () => {
    const w = window(2);
    expect(chooseSearchFilter([], w)).toEqual({ kind: "no_filter_read_back", readBackTo: w.from });
  });
});

describe("windowCoverage", () => {
  const window = { from: t("2026-12-10T00:00:00.000Z"), to: now };
  it("is complete when the site reached the start of the window", () => {
    expect(windowCoverage(window, t("2026-12-09T00:00:00.000Z"))).toEqual({ kind: "complete" });
    expect(windowCoverage(window, window.from)).toEqual({ kind: "complete" });
  });

  it("names the days the site could not show", () => {
    expect(windowCoverage(window, t("2026-12-15T00:00:00.000Z"))).toEqual({
      kind: "partial",
      uncovered: { from: window.from, to: "2026-12-15T00:00:00.000Z" },
    });
  });
});

describe("postedInsideWindow", () => {
  const window = { from: t("2026-12-10T00:00:00.000Z"), to: now };
  it("keeps cards after the start, up to and including the end", () => {
    expect(postedInsideWindow(window, { kind: "at", at: window.from })).toBe(false);
    expect(postedInsideWindow(window, { kind: "at", at: t("2026-12-10T00:00:00.001Z") })).toBe(true);
    expect(postedInsideWindow(window, { kind: "at", at: now })).toBe(true);
    expect(postedInsideWindow(window, { kind: "at", at: t("2026-12-20T12:00:00.001Z") })).toBe(false);
  });

  it("counts an unknown date as inside, so nothing is dropped on a guess", () => {
    expect(postedInsideWindow(window, { kind: "unknown" })).toBe(true);
  });
});
