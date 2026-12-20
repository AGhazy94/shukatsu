import { describe, expect, it } from "vitest";
import { containsWholeWords, normaliseForMatch } from "./text";

describe("normaliseForMatch", () => {
  it("folds case, width and punctuation into single spaces", () => {
    expect(normaliseForMatch("  Senior   FRONT-END, Engineer!! ")).toBe("senior front end engineer");
    expect(normaliseForMatch("ＡＢＣ　１２３")).toBe("abc 123");
  });

  it("drops Arabic diacritics and tatweel and unifies alef, ya and ta marbuta", () => {
    expect(normaliseForMatch("ألعاب القِمار")).toBe(normaliseForMatch("العاب القمار"));
    expect(normaliseForMatch("مـــطور")).toBe("مطور");
    expect(normaliseForMatch("إدارة")).toBe(normaliseForMatch("اداره"));
    expect(normaliseForMatch("مستشفى")).toBe(normaliseForMatch("مستشفي"));
  });

  it("keeps a word whole when a combining mark cannot compose", () => {
    expect(normaliseForMatch("İstanbul")).toBe("istanbul");
    expect(containsWholeWords(normaliseForMatch("Jobs in İstanbul"), normaliseForMatch("Istanbul"))).toBe(true);
  });

  it("is idempotent", () => {
    for (const text of ["Ünïcode Café", "ألعاب القِمار", "C++ / C# dev"]) {
      const once = normaliseForMatch(text);
      expect(normaliseForMatch(once)).toBe(once);
    }
  });
});

describe("containsWholeWords", () => {
  const n = normaliseForMatch;
  it("matches whole words only", () => {
    expect(containsWholeWords(n("Alphabet Inc"), n("bet"))).toBe(false);
    expect(containsWholeWords(n("Sports bet operator"), n("bet"))).toBe(true);
  });

  it("matches a phrase in order and an Arabic word with diacritics", () => {
    expect(containsWholeWords(n("online casino games"), n("casino games"))).toBe(true);
    expect(containsWholeWords(n("games of the casino"), n("casino games"))).toBe(false);
    expect(containsWholeWords(n("ألعاب القِمار"), n("قمار"))).toBe(true);
    expect(containsWholeWords(n("ألعاب القِمار"), n("القمار"))).toBe(true);
    expect(containsWholeWords(n("مقامرة"), n("قمار"))).toBe(false);
  });

  it("matches an entry typed with the article against the bare and fused word", () => {
    expect(containsWholeWords(n("منصة قمار"), n("القمار"))).toBe(true);
    expect(containsWholeWords(n("ألعاب وِالقمار"), n("القمار"))).toBe(true);
  });

  it("never matches an empty phrase", () => {
    expect(containsWholeWords(n("anything"), n("  "))).toBe(false);
  });
});
