/** Country and region names as job boards write them, mapped to ISO 3166-1 alpha-2 codes. */

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
// Groupings and withdrawn codes that Intl still names; they would shadow the current code.
const NOT_COUNTRIES = new Set("EU EZ UN QO ZZ XA XB AA QU AN BU CS DD DY FX HV NH RH SU TP UK VD YD YU ZR".split(" "));

const byName = new Map<string, string>();
for (let a = 65; a <= 90; a++) {
  for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    if (NOT_COUNTRIES.has(code)) continue;
    const name = regionNames.of(code);
    if (name && name !== code && !byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), code);
  }
}
const ALIASES: Record<string, string> = {
  usa: "US",
  us: "US",
  "u.s.": "US",
  "united states of america": "US",
  america: "US",
  uk: "GB",
  "great britain": "GB",
  england: "GB",
  scotland: "GB",
  uae: "AE",
  "the netherlands": "NL",
  holland: "NL",
  "south korea": "KR",
  korea: "KR",
  "czech republic": "CZ",
  russia: "RU",
  turkey: "TR",
  türkiye: "TR",
  vietnam: "VN",
  ksa: "SA",
};
for (const [alias, code] of Object.entries(ALIASES)) byName.set(alias, code);

const EU = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" ");
const EUROPE = [...EU, ..."GB CH NO IS UA RS BA ME MK AL MD BY LI MC SM AD XK".split(" ")];
const MIDDLE_EAST = "AE SA QA KW BH OM JO LB IQ IL PS SY YE IR TR EG".split(" ");
const AFRICA = (
  "DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE " +
  "NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW"
).split(" ");
const NORTH_AMERICA = ["US", "CA", "MX"];
const LATAM = "MX GT BZ HN SV NI CR PA CU DO HT PR CO VE EC PE BO CL AR UY PY BR".split(" ");
const APAC = "AU NZ JP KR CN HK TW SG MY TH VN PH ID IN PK BD LK NP KH LA MM MN".split(" ");
const OCEANIA = "AU NZ FJ PG WS TO VU SB".split(" ");

const REGIONS: Record<string, string[]> = {
  eu: EU,
  "european union": EU,
  europe: EUROPE,
  emea: [...EUROPE, ...MIDDLE_EAST, ...AFRICA],
  "middle east": MIDDLE_EAST,
  mena: [...MIDDLE_EAST, "DZ", "LY", "MA", "TN"],
  gcc: "AE SA QA KW BH OM".split(" "),
  africa: AFRICA,
  "north america": NORTH_AMERICA,
  americas: [...NORTH_AMERICA, ...LATAM],
  latam: LATAM,
  "latin america": LATAM,
  "south america": LATAM,
  apac: APAC,
  asia: APAC,
  "asia pacific": APAC,
  oceania: OCEANIA,
};
const WORLDWIDE = new Set(["worldwide", "anywhere", "global", "remote", "world", "international"]);

/** "City, ST" with a US state code; Canadian provinces collide with some codes, so only unambiguous states. */
const US_STATES = new Set(
  (
    "AL AK AZ AR CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC " +
    "SD TN TX UT VT VA WA WV WI WY DC"
  ).split(" "),
);

export function countryCode(name: string): string | null {
  const key = name
    .trim()
    .toLowerCase()
    .replace(/\s+only$/, "");
  return byName.get(key) ?? null;
}

export function isWorldwide(region: string) {
  return WORLDWIDE.has(region.trim().toLowerCase());
}

/** The countries a region name covers: an ISO code, a country name, or a named region. Unknown → []. */
export function regionCountries(region: string): string[] {
  const key = region
    .trim()
    .toLowerCase()
    .replace(/\s+only$/, "");
  if (/^[a-z]{2}$/.test(key) && regionNames.of(key.toUpperCase()) !== key.toUpperCase()) return [key.toUpperCase()];
  const code = countryCode(key);
  if (code) return [code];
  return REGIONS[key] ?? [];
}

export type ParsedLocation = {
  countries: string[];
  remoteRegions: string[];
  remote: boolean;
  hybrid: boolean;
};

/** Reads free-text locations like "Remote, Netherlands", "San Francisco, CA" or "US Only". */
export function parseLocations(values: string[]): ParsedLocation {
  const countries = new Set<string>();
  const regions = new Set<string>();
  let remote = false;
  let hybrid = false;
  for (const value of values) {
    if (/\bremote\b/i.test(value)) remote = true;
    if (/\bhybrid\b/i.test(value)) hybrid = true;
    const parts = value
      .split(/[,;/|()·•-]| or /i)
      .map((part) => part.replace(/\b(remote|hybrid|on-?site|only|based)\b/gi, "").trim())
      .filter(Boolean);
    for (const part of parts) {
      const code = countryCode(part);
      if (code) countries.add(code);
      else if (REGIONS[part.toLowerCase()] || isWorldwide(part)) regions.add(part);
      else if (US_STATES.has(part) && parts.length > 1) countries.add("US");
    }
  }
  return { countries: [...countries], remoteRegions: [...regions], remote, hybrid };
}

/** UTC offset in hours of an IANA zone at `now`, or null when the zone is unknown. */
export function utcOffsetHours(timeZone: string, now: Date): number | null {
  if (!timeZone) return null;
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value;
    const match = name?.match(/GMT([+-])(\d{2}):(\d{2})/);
    if (!match) return 0;
    return (match[1] === "-" ? -1 : 1) * (Number(match[2]) + Number(match[3]) / 60);
  } catch {
    return null;
  }
}
