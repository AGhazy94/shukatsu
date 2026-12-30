import {
  type CountryCode,
  type Rules,
  SEARCH_WORDS_MAX,
  type SearchCoverage,
  type SearchedPlace,
  type SiteSearches,
} from "../domain.js";
import { wholeTitle } from "./identity.js";
import { countryCalled } from "./places.js";
import { normaliseForMatch } from "./text.js";

type Titles = Rules["targets"]["titles"];

const WHOLE_SITE = { name: "Whole site", value: null };
const REMOTE_ANYWHERE = "Remote, anywhere";
const LATIN = /\p{Script=Latin}/u;
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (code: CountryCode) => regionNames.of(code) ?? code;

// "C++" and "C#" are different searches, though matching drops their signs.
const withSigns = (words: string) => words.replace(/\+/g, " plus ").replace(/#/g, " sharp ");
const wordsOf = (title: string) => new Set(wholeTitle(withSigns(title)).split(" ").filter(Boolean));
const covers = (a: ReadonlySet<string>, b: ReadonlySet<string>) => [...a].every((w) => b.has(w));

type Wordings = Exclude<SearchCoverage, { kind: "lists_every_job" }>["wordings"];

/** Leaves out any words that hold every word of a shorter one. */
function withoutCovered(texts: readonly string[]): string[] {
  const all = texts.map((text) => ({ text, words: wordsOf(text) }));
  return all
    .filter((a, i) => {
      if (!a.words.size) return true;
      return !all.some(
        (b, k) => k !== i && b.words.size && covers(b.words, a.words) && (b.words.size < a.words.size || k < i),
      );
    })
    .map((a) => a.text);
}

const TITLES_PER_GROUP = 2;
const PHRASES_PER_GROUP = 10;

/** One OR search for a few titles: every title's name, then as many of their wordings as fit. */
function groupSearch(titles: Titles): string {
  const names = titles.map((t) => t.name);
  const spelled = new Set(names.map((n) => [...wordsOf(n)].sort().join(" ")));
  const quoted = (texts: readonly string[]) => texts.map((t) => `"${t.replaceAll('"', "")}"`).join(" OR ");
  const phrases = [...names];
  for (const wording of titles.flatMap((t) => t.wordings)) {
    const key = [...wordsOf(wording)].sort().join(" ");
    if (spelled.has(key) || phrases.length >= PHRASES_PER_GROUP) continue;
    if (quoted([...phrases, wording]).length > SEARCH_WORDS_MAX) continue;
    spelled.add(key);
    phrases.push(wording);
  }
  return phrases.length === 1 ? (phrases[0] as string) : quoted(phrases);
}

/** The words to search: each title alone, a few titles in one search, or every title and wording by itself. */
export function searchWords(titles: Titles, wordings: Wordings): string[] {
  const alone = titles.filter((t) => t.searchAlone);
  if (wordings === "covered_by_title") return alone.map((t) => t.name);
  if (wordings === "search_each") return withoutCovered(alone.flatMap((t) => [t.name, ...t.wordings]));
  const groups: string[] = [];
  for (let i = 0; i < alone.length; i += TITLES_PER_GROUP)
    groups.push(groupSearch(alone.slice(i, i + TITLES_PER_GROUP)));
  return groups;
}

/** Where to look for remote jobs: the user's own list, else the countries the rules name, else the user's country and anywhere. */
function remotePlaces({ places }: Rules, home: CountryCode | null): string[] {
  if (places.remote.kind === "not_wanted") return [];
  if (places.remoteSearchIn.length) return [...places.remoteSearchIn];
  if (places.remote.kind === "open_to") return places.remote.countries.map(countryName);
  return home && !places.inPerson.length ? [countryName(home), REMOTE_ANYWHERE] : [REMOTE_ANYWHERE];
}

const ANYWHERE = /^(remote )?(worldwide|world|global|globally|anywhere|everywhere)$/;

/** "UAE" and "United Arab Emirates" are one place to search, and so are "Worldwide" and "Anywhere". */
function placeName(name: string): string {
  if (ANYWHERE.test(normaliseForMatch(name))) return REMOTE_ANYWHERE;
  const code = countryCalled(name);
  return code ? countryName(code) : name;
}

/** What a whole search of one site is made of, from the user's rules and what its guide says about the site. */
export function searchesFor(rules: Rules, coverage: SearchCoverage, home: CountryCode | null): SiteSearches {
  if (coverage.kind === "lists_every_job") return { words: ["Every job"], places: [WHOLE_SITE], notCovered: [] };
  const wanted = searchWords(rules.targets.titles, coverage.wordings);
  const words = coverage.latinWordsOnly ? wanted.filter((w) => LATIN.test(w)) : wanted;
  const notCovered = new Set(wanted.filter((w) => !words.includes(w)));
  if (coverage.kind === "one_place") return { words, places: [WHOLE_SITE], notCovered: [...notCovered] };
  const known = new Map(coverage.known.map((k) => [normaliseForMatch(k.name), k]));
  const remote = remotePlaces(rules, home);
  const spelled = (name: string) => known.get(normaliseForMatch(name))?.name ?? placeName(name);
  const inPerson = new Set(rules.places.inPerson.map((p) => spelled(countryName(p.country))));
  const names = [...inPerson, ...remote.map(spelled)];
  const remoteOnly = (name: string) => (inPerson.has(name) ? {} : { remoteOnly: true as const });
  const places = new Map<string, SiteSearches["places"][number]>();
  for (const name of names) {
    const key = normaliseForMatch(name);
    const site = known.get(key);
    const canLookUp =
      // No site has an id for "anywhere", so it is searched there only when nothing narrower is.
      (coverage.elsewhere === "look_up" && (name !== REMOTE_ANYWHERE || names.length === 1)) ||
      (coverage.elsewhere === "countries_only" && countryCalled(name));
    if (site || canLookUp)
      places.set(key, { name: site?.name ?? name, value: site?.value ?? null, ...remoteOnly(name) });
    else notCovered.add(name);
  }
  const ownRemote = known.get(normaliseForMatch(REMOTE_ANYWHERE));
  if (ownRemote && remote.some((name) => notCovered.has(spelled(name))))
    places.set(normaliseForMatch(REMOTE_ANYWHERE), ownRemote);
  return { words, places: [...places.values()], notCovered: [...notCovered] };
}

/** The searches still to run, by place; empty when every set of words ran in every place. */
export function missingSearches(needed: SiteSearches, done: readonly SearchedPlace[]): SearchedPlace[] {
  const ran = new Set(
    done.flatMap((d) => d.words.map((w) => `${normaliseForMatch(d.place)}|${normaliseForMatch(withSigns(w))}`)),
  );
  return needed.places.flatMap(({ name }) => {
    const words = needed.words.filter((w) => !ran.has(`${normaliseForMatch(name)}|${normaliseForMatch(withSigns(w))}`));
    return words.length ? [{ place: name, words }] : [];
  });
}
