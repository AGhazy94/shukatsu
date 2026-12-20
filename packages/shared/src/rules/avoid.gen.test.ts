import { describe, expect, it } from "vitest";
import type { AvoidList, IsoDate } from "../domain";
import { embedded, forAll, latinWord, wordsAndRendering } from "../testing/generate";
import { matchAvoidList } from "./avoid";

const today = "2026-12-20" as IsoDate;
const fields = (text: string): AvoidList => ({
  titles: [],
  fields: [{ text, note: "", addedOn: today }],
  companies: [],
  keywords: [],
});
// Title and employer normalise to nothing, so every hit is in the generated posting.
const posting = (postingText: string) => ({
  employer: { kind: "named" as const, name: "—" },
  title: "—",
  postingText,
  formQuestions: [],
});

describe("matchAvoidList, generated", () => {
  it("never blocks a word embedded in a longer word, and asks about it", () => {
    forAll(embedded, ({ wanted, text }) => {
      const result = matchAvoidList(fields(wanted), posting(text), today);
      expect(result.clear).toEqual([]);
      expect(result.unclear).toEqual([{ list: "fields", entry: wanted, foundIn: "posting" }]);
    });
  });

  it("blocks an entry however the posting spells it", () => {
    forAll(
      (r) => ({
        ...wordsAndRendering(r),
        before: r.chance(0.5) ? latinWord(r) : "",
        after: r.chance(0.5) ? latinWord(r) : "",
      }),
      ({ plain, rendered, before, after }) => {
        const result = matchAvoidList(fields(plain), posting(`${before} ${rendered} ${after}`), today);
        expect(result.clear).toEqual([{ list: "fields", entry: plain, foundIn: "posting" }]);
      },
    );
  });

  it("holds a company through its cooldown's last day and frees it the next", () => {
    forAll(
      (r) => {
        const until = new Date(Date.UTC(2026, 11, 20) + (r.int(61) - 30) * 86_400_000).toISOString().slice(0, 10);
        return { until: until as IsoDate };
      },
      ({ until }) => {
        const list: AvoidList = {
          ...fields("unused entry"),
          companies: [{ name: "Lumen Grid", status: { kind: "cooldown", until }, note: "", addedOn: today }],
        };
        const job = { ...posting(""), employer: { kind: "named" as const, name: "Lumen Grid LLC" } };
        expect(matchAvoidList(list, job, today).company.kind).toBe(until >= today ? "listed" : "none");
      },
    );
  });
});
