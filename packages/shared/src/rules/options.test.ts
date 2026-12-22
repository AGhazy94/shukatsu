import { describe, expect, it } from "vitest";
import type { CountryCode } from "../domain";
import { countryOption, meetsYearsAsked, noticeOption, phoneCodeOption, placeOption, yearsOption } from "./options";

const one = (option: string) => ({ kind: "one", option });
const several = (...options: string[]) => ({ kind: "several", options });
const none = { kind: "none" };

describe("yearsOption", () => {
  const bayt = ["Less than 1 year", "1 to 3 years", "3 to 5 years", "5 to 10 years", "More than 10 years"];

  it.each([
    [4, "3 to 5 years"],
    [0, "Less than 1 year"],
    [0.5, "Less than 1 year"],
    [7, "5 to 10 years"],
    [10, "5 to 10 years"],
    [11, "More than 10 years"],
  ])("puts %s years in %s", (years, option) => {
    expect(yearsOption(years, bayt)).toEqual(one(option));
  });

  it("returns both options when the years sit on a shared bound", () => {
    expect(yearsOption(3, bayt)).toEqual(several("1 to 3 years", "3 to 5 years"));
  });

  it.each([
    [["0-1", "1-3", "3-5", "5+"], 6, "5+"],
    [["0-2", "3-5", "6-9", "10 years or more"], 12, "10 years or more"],
    [["Fresh graduate", "1 year", "2 years", "3 years"], 0, "Fresh graduate"],
    [["Under 2 years", "2 - 4 years", "Over 4 years"], 4, "2 - 4 years"],
    [["At least 8 years", "Up to 7 years"], 7, "Up to 7 years"],
    [["أقل من سنة", "من 1 إلى 3 سنوات", "من 3 إلى 5 سنوات", "أكثر من 5 سنوات"], 4, "من 3 إلى 5 سنوات"],
    [["أقل من سنة", "سنتين", "٣-٥ سنوات", "١٠ سنوات فأكثر"], 12, "١٠ سنوات فأكثر"],
    [["Select", "one to three years", "four to six years"], 5, "four to six years"],
    [["6 months - 1 year", "1-2 years"], 0.75, "6 months - 1 year"],
  ])("reads %j for %s years", (options, years, option) => {
    expect(yearsOption(years, options)).toEqual(one(option));
  });

  it("is a gap, never a guess, when the years fall between the options", () => {
    expect(yearsOption(2.5, ["0-2", "3-5", "6+"])).toEqual(none);
    expect(yearsOption(4, ["Select", "Prefer not to say"])).toEqual(none);
  });
});

describe("meetsYearsAsked", () => {
  it.each([
    ["Do you have at least 3 years of professional experience in Web Development?", 3, true],
    ["Do you have at least 3 years of professional experience in Web Development?", 2, false],
    ["Do you have 3+ years of experience designing and building web apps?", 7, true],
    ["Do you have 3 years of experience with React?", 5, true],
    ["Do you have a minimum of five years with Node.js and SQL?", 4, false],
    ["Do you have more than 3 years with React?", 3, false],
    ["Do you have 5 years or more with React?", 5, true],
    ["Do you have 6 months with React?", 1, true],
    ["Do you have less than 2 years with React?", 5, false],
    ["هل لديك ٣ سنوات على الأقل من الخبرة؟", 2, false],
  ])("%s with %s years: %s", (question, years, meets) => expect(meetsYearsAsked(years, question)).toBe(meets));

  it.each([
    "Do you have experience with React?",
    "Do you have 3 to 5 years with React?",
    "Do you have 3 years with React and 2 with Vue?",
    "Do you not have 3 years with React?",
    "Have you led 3 people?",
  ])("does not read one amount of years in: %s", (question) => expect(meetsYearsAsked(4, question)).toBeNull());
});

describe("noticeOption", () => {
  const naukrigulf = ["Immediate", "15 Days", "1 Month", "2 Months", "3 Months"];

  it.each([
    [0, "Immediate"],
    [10, "15 Days"],
    [15, "15 Days"],
    [30, "1 Month"],
    [45, "2 Months"],
    [90, "3 Months"],
  ])("puts a %s-day notice in %s", (days, option) => {
    expect(noticeOption(days, naukrigulf)).toEqual(one(option));
  });

  it("never rounds a 30-day notice down to an option that promises sooner", () => {
    expect(noticeOption(30, ["Immediately", "15 Days", "2 Months"])).toEqual(one("2 Months"));
    expect(noticeOption(30, ["Immediately", "15 Days"])).toEqual(none);
  });

  it.each([
    [["Immediately", "Less than 1 month", "1-2 months", "3 Months or more"], 30, "1-2 months"],
    [["Immediately", "Less than 1 month", "1-2 months", "3 Months or more"], 20, "Less than 1 month"],
    [["Immediate", "1 Month", "2 Months", "3 Months or more"], 120, "3 Months or more"],
    [["فوراً", "أسبوعين", "شهر", "شهرين"], 30, "شهر"],
    [["Immediate", "2 weeks", "4 weeks", "8 weeks"], 10, "2 weeks"],
  ])("reads %j for a %s-day notice", (options, days, option) => {
    expect(noticeOption(days, options)).toEqual(one(option));
  });

  it("returns every option that holds the soonest truthful start", () => {
    expect(noticeOption(30, ["Immediate", "30 days", "1 Month", "2 Months"])).toEqual(several("30 days", "1 Month"));
  });

  it("is a gap when the notice falls between an option and an open-ended one", () => {
    expect(noticeOption(70, ["Immediate", "1 Month", "2 Months", "3 Months or more"])).toEqual(none);
  });
});

describe("placeOption", () => {
  const cairo = { city: "Cairo", country: "EG" as CountryCode };
  const naukrigulf = ["Cairo, Egypt", "Giza, Egypt", "Alexandria, Egypt", "Dubai, UAE", "Riyadh, Saudi Arabia"];

  it.each([
    [naukrigulf, "Cairo, Egypt"],
    [["Egypt - Giza", "Egypt - Cairo"], "Egypt - Cairo"],
    [["الجيزة، مصر", "القاهرة، مصر"], "القاهرة، مصر"],
    [["New Cairo", "Cairo"], "Cairo"],
  ])("finds the profile's city in %j", (options, option) => {
    expect(placeOption(cairo, options)).toEqual(one(option));
  });

  it("matches an Arabic city in the profile against English options", () => {
    expect(placeOption({ city: "القاهرة", country: "EG" as CountryCode }, naukrigulf)).toEqual(one("Cairo, Egypt"));
  });

  it("never picks another city or the same city name in another country", () => {
    expect(placeOption({ city: "Mansoura", country: "EG" as CountryCode }, naukrigulf)).toEqual(none);
    expect(placeOption(cairo, ["Cairo, United States", "Giza, Egypt"])).toEqual(none);
  });

  it("returns both when two options name the city", () => {
    expect(placeOption(cairo, ["Cairo", "Cairo, Egypt"])).toEqual(several("Cairo", "Cairo, Egypt"));
  });
});

describe("countryOption", () => {
  it.each([
    [["Egypt", "United Arab Emirates", "Saudi Arabia"], "Egypt"],
    [["الإمارات", "مصر"], "مصر"],
  ])("finds the country in %j", (options, option) => {
    expect(countryOption("EG" as CountryCode, options)).toEqual(one(option));
  });

  it("is a gap when the country is not offered", () => {
    expect(countryOption("EG" as CountryCode, ["Germany", "Austria", "Switzerland"])).toEqual(none);
  });
});

describe("phoneCodeOption", () => {
  it.each([
    [["Saudi Arabia (+966)", "Egypt (+20)", "United Arab Emirates (+971)"], "+201000000000", "Egypt (+20)"],
    [["+1", "+1684", "+44"], "+16845551234", "+1684"],
    [["+٢٠ مصر", "+٩٦٦ السعودية"], "+201000000000", "+٢٠ مصر"],
  ])("picks the code of the profile phone in %j", (options, phone, option) => {
    expect(phoneCodeOption(phone, options)).toEqual(one(option));
  });

  it("returns both options that share the code, and nothing when none is offered", () => {
    expect(phoneCodeOption("+15551234567", ["United States (+1)", "Canada (+1)"])).toEqual(
      several("United States (+1)", "Canada (+1)"),
    );
    expect(phoneCodeOption("+201000000000", ["+966", "+971"])).toEqual(none);
  });
});
