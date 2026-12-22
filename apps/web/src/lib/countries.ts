import type { CountryCode } from "@shukatsu/shared/domain";

const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const NOT_COUNTRIES = new Set(["EU", "EZ", "UN", "QO", "XA", "XB", "ZZ"]);
const names = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
const shortNames = new Intl.DisplayNames(["en"], { type: "region", style: "short", fallback: "none" });
const canonical = (code: string) => new Intl.Locale(`und-${code}`).region ?? code;

/** Every country and territory the browser can name, by name. */
export const COUNTRIES: readonly { code: CountryCode; name: string }[] = LETTERS.flatMap((a) =>
  LETTERS.map((b) => a + b),
)
  .filter((code) => names.of(code) && canonical(code) === code && !NOT_COUNTRIES.has(code))
  .map((code) => ({ code: code as CountryCode, name: names.of(code) ?? code }))
  .sort((a, b) => a.name.localeCompare(b.name));

export const COUNTRY_NAMES: readonly string[] = COUNTRIES.map(({ name }) => name);

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();

const CODE_BY_NAME = new Map<string, string>([
  ...COUNTRIES.flatMap(({ code, name }) => [
    [plain(shortNames.of(code) ?? name), code] as const,
    [plain(name), code] as const,
  ]),
  ["usa", "US"],
  ["uae", "AE"],
  ["turkey", "TR"],
]);

/** The code for a country's name or its own two-letter code; "" when it is neither. */
export function asCountry(text: string): CountryCode | "" {
  const typed = text.trim().toUpperCase();
  const code = /^[A-Z]{2}$/.test(typed) ? canonical(typed) : CODE_BY_NAME.get(plain(text));
  return COUNTRIES.some((country) => country.code === code) ? (code as CountryCode) : "";
}

/** "Egypt"; a code the browser cannot name stays as it is. */
export const countryName = (code: string) => names.of(code) ?? code;

/** "Egypt (EG)" */
export const countryLabel = (code: string) => (names.of(code) ? `${names.of(code)} (${code})` : code);

export const COUNTRY_PROBLEM = "Enter a country, like Egypt or Germany, or its two-letter code.";
