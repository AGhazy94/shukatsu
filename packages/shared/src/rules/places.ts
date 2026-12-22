import type { CountryCode, JobPlace, NormalisedText } from "../domain.js";
import { isHedged, normaliseForMatch, phraseAt, sentences } from "./text.js";

// Names, demonyms, capitals and Arabic forms a posting uses for a country. "US" is read case-sensitively below; bare "us" is a pronoun.
const COUNTRY_NAMES: Record<string, string[]> = {
  EG: ["egypt", "egyptian", "egyptians", "cairo", "alexandria", "مصر", "مصري", "مصريين", "المصريين", "القاهره"],
  SA: [
    "saudi arabia",
    "saudi",
    "saudis",
    "ksa",
    "riyadh",
    "jeddah",
    "السعوديه",
    "سعودي",
    "سعوديين",
    "السعوديين",
    "الرياض",
    "جده",
  ],
  AE: [
    "united arab emirates",
    "uae",
    "emirates",
    "emirati",
    "emiratis",
    "dubai",
    "abu dhabi",
    "sharjah",
    "الامارات",
    "اماراتي",
    "الاماراتيين",
    "دبي",
    "ابوظبي",
  ],
  QA: ["qatar", "qatari", "qataris", "doha", "قطر", "قطري", "القطريين", "الدوحه"],
  KW: ["kuwait", "kuwaiti", "kuwaitis", "الكويت", "كويتي", "الكويتيين"],
  BH: ["bahrain", "bahraini", "bahrainis", "manama", "البحرين", "بحريني", "البحرينيين"],
  OM: ["oman", "omani", "omanis", "muscat", "سلطنه عمان", "عماني", "العمانيين", "مسقط"],
  JO: ["jordan", "jordanian", "jordanians", "amman", "الاردن", "اردني", "الاردنيين"],
  LB: ["lebanon", "lebanese", "beirut", "لبنان", "لبناني", "اللبنانيين"],
  MA: ["morocco", "moroccan", "moroccans", "casablanca", "المغرب", "مغربي", "المغاربه"],
  TN: ["tunisia", "tunisian", "tunisians", "تونس", "تونسي", "التونسيين"],
  DZ: ["algeria", "algerian", "algerians", "الجزائر", "جزائري", "الجزائريين"],
  IQ: ["iraq", "iraqi", "iraqis", "العراق", "عراقي", "العراقيين"],
  SY: ["syria", "syrian", "syrians", "سوريا", "سوري"],
  PS: ["palestine", "palestinian", "فلسطين", "فلسطيني"],
  LY: ["libya", "libyan", "ليبيا", "ليبي"],
  SD: ["sudan", "sudanese", "السودان", "سوداني"],
  YE: ["yemen", "yemeni", "اليمن", "يمني"],
  TR: ["turkey", "türkiye", "turkiye", "turkish", "istanbul", "تركيا", "تركي"],
  IL: ["israel", "israeli"],
  IR: ["iran", "iranian", "ايران"],
  GB: [
    "united kingdom",
    "uk",
    "u k",
    "great britain",
    "britain",
    "british",
    "england",
    "scotland",
    "wales",
    "london",
    "المملكه المتحده",
    "بريطانيا",
    "لندن",
  ],
  US: [
    "united states",
    "united states of america",
    "usa",
    "u s a",
    "america",
    "american",
    "americans",
    "الولايات المتحده",
    "امريكا",
  ],
  CA: ["canada", "canadian", "canadians", "toronto", "كندا"],
  MX: ["mexico", "mexican"],
  BR: ["brazil", "brazilian"],
  DE: ["germany", "german", "germans", "deutschland", "berlin", "munich", "المانيا"],
  FR: ["france", "french", "paris", "فرنسا"],
  ES: ["spain", "spanish", "madrid", "barcelona", "اسبانيا"],
  IT: ["italy", "italian", "italians", "milan", "rome", "ايطاليا"],
  NL: ["netherlands", "the netherlands", "holland", "dutch", "amsterdam", "هولندا"],
  BE: ["belgium", "belgian", "brussels"],
  PL: ["poland", "polish", "warsaw", "krakow", "kraków", "wroclaw", "بولندا"],
  PT: ["portugal", "portuguese", "lisbon", "porto", "البرتغال"],
  IE: ["ireland", "irish", "dublin", "ايرلندا"],
  SE: ["sweden", "swedish", "stockholm", "السويد"],
  NO: ["norway", "norwegian", "oslo"],
  DK: ["denmark", "danish", "copenhagen"],
  FI: ["finland", "finnish", "helsinki"],
  CH: ["switzerland", "swiss", "zurich", "سويسرا"],
  AT: ["austria", "austrian", "vienna", "النمسا"],
  CZ: ["czech republic", "czechia", "czech", "prague"],
  HU: ["hungary", "hungarian", "budapest"],
  RO: ["romania", "romanian", "bucharest"],
  BG: ["bulgaria", "bulgarian", "sofia"],
  GR: ["greece", "greek", "athens"],
  HR: ["croatia", "croatian"],
  RS: ["serbia", "serbian"],
  SK: ["slovakia", "slovak"],
  SI: ["slovenia", "slovenian"],
  EE: ["estonia", "estonian", "tallinn"],
  LV: ["latvia", "latvian"],
  LT: ["lithuania", "lithuanian"],
  CY: ["cyprus", "cypriot", "قبرص"],
  MT: ["malta", "maltese"],
  UA: ["ukraine", "ukrainian"],
  IN: ["india", "indian", "bangalore", "bengaluru", "الهند"],
  PK: ["pakistan", "pakistani", "باكستان"],
  CN: ["china", "chinese", "الصين"],
  JP: ["japan", "japanese", "tokyo", "اليابان"],
  KR: ["south korea", "korea", "korean"],
  SG: ["singapore", "سنغافوره"],
  MY: ["malaysia", "malaysian", "ماليزيا"],
  AU: ["australia", "australian", "sydney", "استراليا"],
  NZ: ["new zealand"],
  ZA: ["south africa", "south african"],
  NG: ["nigeria", "nigerian"],
  KE: ["kenya", "kenyan"],
};

const EU = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE";
const EUROPE = `${EU} AL AD BY BA IS LI MD MC ME MK NO RU SM RS CH UA GB VA`;
const MIDDLE_EAST = "AE BH CY EG IR IQ IL JO KW LB OM PS QA SA SY TR YE";
const NORTH_AFRICA = "DZ EG LY MA TN SD MR";
const AFRICA = `${NORTH_AFRICA} AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ GQ ER SZ ET GA GM GH GN GW KE LS LR MG MW ML MU MZ NA NE NG RW ST SN SC SL SO ZA SS TZ TG UG ZM ZW`;
const GCC = "SA AE QA KW BH OM";
const ARAB_LEAGUE = "DZ BH KM DJ EG IQ JO KW LB LY MR MA OM PS QA SA SO SD SY TN AE YE";

const REGION_NAMES: [string, string[]][] = [
  [`${EUROPE} ${MIDDLE_EAST} ${AFRICA}`, ["emea"]],
  [`${MIDDLE_EAST} ${NORTH_AFRICA}`, ["mena", "middle east and north africa"]],
  [MIDDLE_EAST, ["middle east", "الشرق الاوسط"]],
  [GCC, ["gcc", "gulf", "gulf region", "الخليج", "دول الخليج"]],
  [EU, ["eu", "european union"]],
  [EUROPE, ["europe", "european", "اوروبا"]],
  [AFRICA, ["africa", "african", "افريقيا"]],
  [NORTH_AFRICA, ["north africa", "شمال افريقيا"]],
  [ARAB_LEAGUE, ["arab world", "arab countries", "الوطن العربي", "الدول العربيه"]],
  ["US CA", ["north america"]],
];

type Place = { codes: CountryCode[]; name: NormalisedText };
const places = (entries: [string, string[]][]): Place[] =>
  entries.flatMap(([codes, names]) =>
    names.map((name) => ({ codes: codes.split(" ") as CountryCode[], name: normaliseForMatch(name) })),
  );
// Longest first, so "south africa" is read before "africa".
const byLength = (a: Place, b: Place) => b.name.split(" ").length - a.name.split(" ").length;
const COUNTRIES = places(Object.entries(COUNTRY_NAMES)).sort(byLength);
const REGIONS = places(REGION_NAMES).sort(byLength);

const normalise = (sentence: string) =>
  normaliseForMatch(sentence.replace(/(?<![A-Za-z])U\.?S\.?(?![A-Za-z])/g, " usa "))
    .split(" ")
    .filter(Boolean);

const WORK_MODES = new Set(["remote", "hybrid", "onsite", "on site", "عن بعد"].map(normaliseForMatch));

/** Whether the whole text names a country, city, region or work mode: "Dubai", "UAE", "Remote". */
export function isPlaceOrMode(text: string): boolean {
  const name = normalise(text).join(" ") as NormalisedText;
  return WORK_MODES.has(name) || [...COUNTRIES, ...REGIONS].some((place) => place.name === name);
}

type Found = { codes: CountryCode[]; start: number; end: number };

/** Every place name in the words, longest names first, never two overlapping. */
function findPlaces(words: readonly string[], table: readonly Place[]): Found[] {
  const found: Found[] = [];
  for (const place of table) {
    const length = place.name.split(" ").length;
    for (const start of phraseAt(words, place.name)) {
      const end = start + length;
      if (!found.some((f) => start < f.end && f.start < end)) found.push({ codes: place.codes, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

const ANYWHERE = [
  "anywhere",
  "worldwide",
  "world wide",
  "globally",
  "global",
  "any country",
  "any location",
  "location independent",
  "من اي مكان",
].map(normaliseForMatch);
const REMOTE_WORDS = [
  "remote",
  "remotely",
  "work from home",
  "wfh",
  "distributed",
  "location",
  "عن بعد",
  "من المنزل",
].map(normaliseForMatch);

const has = (words: readonly string[], phrases: readonly NormalisedText[]) =>
  phrases.some((p) => phraseAt(words, p).length > 0);

/**
 * The remote scope a posting states in words, read only in sentences that talk about remote work or
 * location: country and region names ("EMEA", "MENA", "GCC") give their countries, and "anywhere" or
 * "worldwide" with no name gives anywhere. Names win over "anywhere" ("anywhere in the UK").
 */
export function remoteScopeFromText(text: string): Extract<JobPlace, { kind: "remote" }>["openTo"] {
  const codes = new Set<CountryCode>();
  let anywhere = false;
  for (const sentence of sentences(text)) {
    const words = normalise(sentence);
    if (!has(words, REMOTE_WORDS)) continue;
    for (const f of [...findPlaces(words, COUNTRIES), ...findPlaces(words, REGIONS)])
      for (const c of f.codes) codes.add(c);
    anywhere ||= has(words, ANYWHERE);
  }
  if (codes.size) return { kind: "countries", countries: [...codes].sort() };
  return anywhere ? { kind: "anywhere" } : { kind: "not_stated" };
}

/** The countries a short text names, a capital or big city counting as its country ("Dubai" is AE), each once. */
export function countriesNamed(text: string): CountryCode[] {
  return [...new Set(findPlaces(normalise(text), COUNTRIES).flatMap((f) => f.codes))];
}

/** The one country a whole short text is a name for, a big city counting as its country; undefined for "Latin America" or two places. */
export function countryCalled(text: string): CountryCode | undefined {
  const words = normalise(text);
  const [found] = findPlaces(words, COUNTRIES);
  return found?.start === 0 && found.end === words.length && found.codes.length === 1 ? found.codes[0] : undefined;
}

const phrases = (list: string[]) => list.map(normaliseForMatch);
// Words right before a country that limit the job to people there.
const RESIDENT_BEFORE = phrases([
  "live in",
  "living in",
  "reside in",
  "residing in",
  "based in",
  "located in",
  "resident of",
  "residents of",
  "resident in",
  "residents in",
  "tax resident of",
  "tax resident in",
  "remote within",
  "مقيم في",
  "مقيمين في",
  "المقيمين في",
  "للمقيمين في",
  "مقيما في",
  "مقيمه في",
  "يقيم في",
]);
const PLACED_IN = phrases(["based in", "located in"]);
// "A team based in Dubai" says where the employer sits, not where the applicant must.
const EMPLOYER = new Set(
  "team teams company companies startup startups studio agency firm office offices hq headquarters headquartered organisation organization business we client clients".split(
    " ",
  ),
);
const LINKS = new Set(["is", "are", "re", "was", "currently", "mainly", "and"]);
// Words that turn "based in" into something asked of the applicant.
const DEMAND =
  /\b(must|should|need|needs|required?|only|currently|already|you|your|you're|candidates?|applicants?|individuals?|people|talents?)\b/i;
const RIGHT_TO_WORK_BEFORE = phrases([
  "right to work in",
  "authorised to work in",
  "authorized to work in",
  "eligible to work in",
  "permit to work in",
  "work permit for",
  "work permit in",
]);
const NATIONAL_BEFORE = phrases([
  "citizen of",
  "citizens of",
  "national of",
  "nationals of",
  "للمواطنين",
  "مواطن",
  "مواطنين",
  "المواطنين",
]);
const RESIDENT_AFTER = phrases(["residents", "resident only", "based candidates", "based applicants", "only", "فقط"]);
const NATIONAL_AFTER = phrases([
  "nationals",
  "national",
  "citizens",
  "citizenship",
  "nationality",
  "passport holders",
  "الجنسيه",
]);
const NATIONALISATION: [string, string[]][] = [
  ["SA", ["saudization", "saudisation", "saudiization", "سعوده", "السعوده"]],
  ["AE", ["emiratisation", "emiratization"]],
  ["OM", ["omanisation", "omanization", "تعمين"]],
  ["KW", ["kuwaitisation", "kuwaitization", "تكويت"]],
  ["BH", ["bahrainisation", "bahrainization", "بحرنه"]],
  ["QA", ["qatarisation", "qatarization", "تقطير"]],
];
const NATIONALISATIONS = places(NATIONALISATION);
const NO_COUNTRY = phrases(["nationals only", "citizens only", "citizenship required", "للمواطنين فقط"]);
const LIST_GLUE = new Set(["or", "and", "the", "او", "و"]);

const endsWith = (words: readonly string[], at: number, list: readonly NormalisedText[]) =>
  list.some((p) => {
    const length = p.split(" ").length;
    const start = at - length;
    return start >= 0 && phraseAt(words.slice(start, at), p).includes(0);
  });
const startsWith = (words: readonly string[], at: number, list: readonly NormalisedText[]) =>
  list.some((p) => phraseAt(words.slice(at, at + p.split(" ").length), p).includes(0));

export type ResidencyLock = {
  /** Countries the posting limits the job to; empty when it limits it without naming one ("citizens only"). */
  countries: CountryCode[];
  nationalsOnly: boolean;
  /** It does not ask anyone to live there already: a right to work, or a role or office "based in" the country. */
  mild: boolean;
  hedged: boolean;
};

/** Whether the words before "based in" or "located in" name the employer: "our team is based in", "we're a startup located in". */
function employerPlaced(words: readonly string[], country: number): boolean {
  let at = country - (words[country - 1] === "the" ? 4 : 3);
  while (at > 0 && LINKS.has(words[at] as string)) at--;
  return EMPLOYER.has(words[at] as string);
}

/**
 * Residency, nationals-only and right-to-work wording, one lock per sentence that has it, in
 * English and Arabic: "must already live in the United Kingdom", "UK residents only", "tax resident
 * of Poland", "Saudi nationals only", "Saudization", "للمواطنين السعوديين فقط". A country list joined by
 * "or" / "and" counts as one lock. Never reads meaning beyond the words: "right to work in the UK
 * is not required" is a hedged lock.
 */
export function residencyLocks(text: string): ResidencyLock[] {
  const locks: ResidencyLock[] = [];
  for (const sentence of sentences(text)) {
    const words = normalise(sentence);
    const countries = findPlaces(words, COUNTRIES);
    const codes = new Set<CountryCode>();
    let nationalsOnly = false;
    let locked = false;
    let resident = false;
    let onlyPlaced = true;
    countries.forEach((found, i) => {
      // A country joined to its neighbours by "or", "and" or nothing reads with them: "the UK or Egypt".
      let first = i;
      while (
        first > 0 &&
        words.slice(countries[first - 1]?.end, countries[first]?.start).every((w) => LIST_GLUE.has(w))
      )
        first--;
      let last = i;
      while (
        last < countries.length - 1 &&
        words.slice(countries[last]?.end, countries[last + 1]?.start).every((w) => LIST_GLUE.has(w))
      )
        last++;
      const head = countries[first] as Found;
      const tail = countries[last] as Found;
      const before = (list: readonly NormalisedText[]) =>
        endsWith(words, head.start, list) || (words[head.start - 1] === "the" && endsWith(words, head.start - 1, list));
      const national = before(NATIONAL_BEFORE) || startsWith(words, tail.end, NATIONAL_AFTER);
      const living =
        (before(RESIDENT_BEFORE) && !(before(PLACED_IN) && employerPlaced(words, head.start))) ||
        startsWith(words, tail.end, RESIDENT_AFTER);
      if (national || living || before(RIGHT_TO_WORK_BEFORE)) {
        locked = true;
        resident ||= national || living;
        if (living && !before(PLACED_IN)) onlyPlaced = false;
        nationalsOnly ||= national;
        for (const c of found.codes) codes.add(c);
      }
    });
    for (const found of findPlaces(words, NATIONALISATIONS)) {
      locked = nationalsOnly = true;
      for (const c of found.codes) codes.add(c);
    }
    if (!locked && has(words, NO_COUNTRY)) locked = nationalsOnly = true;
    // "Work from anywhere, but we prefer candidates in the US" shuts nobody out.
    if (locked && !(isHedged(sentence) && has(words, ANYWHERE)))
      locks.push({
        countries: [...codes].sort(),
        nationalsOnly,
        mild: !nationalsOnly && (!resident || (onlyPlaced && !DEMAND.test(sentence))),
        hedged: isHedged(sentence),
      });
  }
  return locks;
}
