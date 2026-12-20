import { describe, expect, it } from "vitest";
import type { CountryCode } from "../domain";
import { forAll, type Rng, randomCase } from "../testing/generate";
import { noticeOption, phoneCodeOption, placeOption, yearsOption } from "./options";

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const digits = (r: Rng, n: number) =>
  r.chance(0.3) ? String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d) : String(n);

const shuffle = <T>(r: Rng, items: readonly T[]) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

const NOISE = ["Select", "Select an option", "Prefer not to say", "اختر"];
const withNoise = (r: Rng, options: string[]) => shuffle(r, r.chance(0.5) ? [...options, r.pick(NOISE)] : options);

type Bin = { label: string; lo: number; loIn: boolean; hi: number; hiIn: boolean };
const holds = (b: Bin, x: number) => (b.loIn ? x >= b.lo : x > b.lo) && (b.hiIn ? x <= b.hi : x < b.hi);

/** A years ladder as forms print it: "less than" the first cut, ranges between cuts, then an open top. */
function yearsLadder(r: Rng): Bin[] {
  const cuts = [...new Set(Array.from({ length: 2 + r.int(4) }, () => 1 + r.int(20)))].sort((a, b) => a - b);
  const n = (v: number) => digits(r, v);
  const first = cuts[0] as number;
  const last = cuts.at(-1) as number;
  const bins: Bin[] = [
    {
      label: r.pick([`Less than ${n(first)} years`, `Under ${n(first)} years`, `أقل من ${n(first)} سنوات`]),
      lo: 0,
      loIn: true,
      hi: first,
      hiIn: false,
    },
  ];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i] as number, cuts[i + 1] as number];
    bins.push({
      label: r.pick([
        `${n(a)} to ${n(b)} years`,
        `${n(a)}-${n(b)}`,
        `${n(a)} - ${n(b)} yrs`,
        `${n(a)}–${n(b)} years`,
        `من ${n(a)} إلى ${n(b)} سنوات`,
      ]),
      lo: a,
      loIn: true,
      hi: b,
      hiIn: true,
    });
  }
  const open = r.pick([
    { label: `More than ${n(last)} years`, loIn: false },
    { label: `أكثر من ${n(last)} سنوات`, loIn: false },
    { label: `${n(last)}+`, loIn: true },
    { label: `${n(last)} years or more`, loIn: true },
    { label: `${n(last)} سنوات فأكثر`, loIn: true },
  ]);
  bins.push({ label: open.label, lo: last, loIn: open.loIn, hi: Number.POSITIVE_INFINITY, hiIn: false });
  return bins.map((b) => ({ ...b, label: randomCase(r, b.label) }));
}

describe("yearsOption, generated", () => {
  it("picks exactly the options whose range holds the years, never a neighbour", () => {
    forAll(
      (r) => {
        const bins = yearsLadder(r);
        return {
          bins,
          years: r.int(25) + (r.chance(0.3) ? 0.5 : 0),
          options: withNoise(
            r,
            bins.map((b) => b.label),
          ),
        };
      },
      ({ bins, years, options }) => {
        const holding = options.filter((o) => bins.some((b) => b.label === o && holds(b, years)));
        const picked = yearsOption(years, options);
        if (!holding.length) expect(picked).toEqual({ kind: "none" });
        else if (holding.length === 1) expect(picked).toEqual({ kind: "one", option: holding[0] });
        else expect(picked).toEqual({ kind: "several", options: holding });
      },
    );
  });
});

const NOTICE_FORMS: [number, (r: Rng, n: number) => string][] = [
  [1, (r, n) => r.pick([`${digits(r, n)} Days`, `${digits(r, n)} days`, `${digits(r, n)} يوم`])],
  [7, (r, n) => r.pick([`${digits(r, n)} weeks`, `${digits(r, n)} Weeks`, `${digits(r, n)} أسابيع`])],
  [30, (r, n) => r.pick([`${digits(r, n)} Months`, `${digits(r, n)} months`, `${digits(r, n)} أشهر`])],
];

describe("noticeOption, generated", () => {
  it("picks the soonest option that is not sooner than the notice, or nothing", () => {
    forAll(
      (r) => {
        const values = new Map<number, string>();
        if (r.chance(0.5)) values.set(0, r.pick(["Immediate", "Immediately", "فوراً"]));
        for (let i = 0; i < 2 + r.int(4); i++) {
          const [unit, form] = r.pick(NOTICE_FORMS);
          const n = 2 + r.int(unit === 30 ? 4 : unit === 7 ? 10 : 60);
          if (!values.has(n * unit)) values.set(n * unit, form(r, n));
        }
        return { values, days: r.int(150), options: withNoise(r, [...values.values()]) };
      },
      ({ values, days, options }) => {
        const soonest = Math.min(...[...values.keys()].filter((v) => v >= days));
        const picked = noticeOption(days, options);
        expect(picked).toEqual(
          Number.isFinite(soonest) ? { kind: "one", option: values.get(soonest) } : { kind: "none" },
        );
      },
    );
  });
});

const CITIES: [string, string, CountryCode, string, string][] = [
  ["Cairo", "القاهرة", "EG" as CountryCode, "Egypt", "مصر"],
  ["Giza", "الجيزة", "EG" as CountryCode, "Egypt", "مصر"],
  ["Alexandria", "الإسكندرية", "EG" as CountryCode, "Egypt", "مصر"],
  ["Dubai", "دبي", "AE" as CountryCode, "UAE", "الإمارات"],
  ["Riyadh", "الرياض", "SA" as CountryCode, "Saudi Arabia", "السعودية"],
  ["Jeddah", "جدة", "SA" as CountryCode, "Saudi Arabia", "السعودية"],
  ["Doha", "الدوحة", "QA" as CountryCode, "Qatar", "قطر"],
];

const placeLabel = (r: Rng, [city, cityAr, , country, countryAr]: (typeof CITIES)[number]) =>
  r.pick([`${city}, ${country}`, `${country} - ${city}`, `${cityAr}، ${countryAr}`, `${city} (${country})`]);

describe("placeOption, generated", () => {
  it("picks the profile city's option in any wording and nothing for another city", () => {
    forAll(
      (r) => {
        const home = r.pick(CITIES);
        const others = shuffle(
          r,
          CITIES.filter((c) => c !== home),
        ).slice(0, 1 + r.int(4));
        const mine = r.chance(0.7) ? placeLabel(r, home) : null;
        const options = withNoise(r, [...others.map((c) => placeLabel(r, c)), ...(mine ? [mine] : [])]);
        return { profile: { city: r.chance(0.5) ? home[0] : home[1], country: home[2] }, mine, options };
      },
      ({ profile, mine, options }) => {
        expect(placeOption(profile, options)).toEqual(mine ? { kind: "one", option: mine } : { kind: "none" });
      },
    );
  });
});

// Real calling codes, no one a prefix of another.
const CODES = ["20", "966", "971", "974", "965", "973", "968", "962", "961", "44", "49", "33", "1", "91", "212", "216"];

describe("phoneCodeOption, generated", () => {
  it("picks the option carrying the phone's own code", () => {
    forAll(
      (r) => {
        const code = r.pick(CODES);
        const offered = shuffle(r, CODES).slice(0, 2 + r.int(6));
        const label = (c: string) => r.pick([`+${c}`, `Country (+${c})`, `+${c} Country`]);
        const options = offered.map((c) => ({ c, label: label(c) }));
        const phone = `+${code}${Array.from({ length: 8 }, () => r.int(10)).join("")}`;
        return { phone, mine: options.find((o) => o.c === code)?.label ?? null, options: options.map((o) => o.label) };
      },
      ({ phone, mine, options }) => {
        expect(phoneCodeOption(phone, options)).toEqual(mine ? { kind: "one", option: mine } : { kind: "none" });
      },
    );
  });
});
