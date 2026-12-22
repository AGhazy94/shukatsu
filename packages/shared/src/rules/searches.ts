import type { CountryCode, Rules, SearchCoverage, SearchedPlace, SiteSearches } from "../domain.js";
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

/** The words to search: each title alone, or with its other wordings, leaving out any that hold every word of a shorter one. */
export function searchWords(titles: Titles, wordings: "covered_by_title" | "search_each"): string[] {
  const alone = titles.filter((t) => t.searchAlone);
  if (wordings === "covered_by_title") return alone.map((t) => t.name);
  const all = alone.flatMap((t) => [t.name, ...t.wordings]).map((text) => ({ text, words: wordsOf(text) }));
  return all
    .filter((a, i) => {
      if (!a.words.size) return true;
      return !all.some(
        (b, k) => k !== i && b.words.size && covers(b.words, a.words) && (b.words.size < a.words.size || k < i),
      );
    })
    .map((a) => a.text);
}

/** Where to look for remote jobs: the user's own list, else the countries the rules name, else the user's country and anywhere. */
function remotePlaces({ places }: Rules, home: CountryCode | null): string[] {
  if (places.remote.kind === "not_wanted") return [];
  if (places.remoteSearchIn.length) return [...places.remoteSearchIn];
  if (places.remote.kind === "open_to") return places.remote.countries.map(countryName);
  return home && !places.inPerson.length ? [countryName(home), REMOTE_ANYWHERE] : [REMOTE_ANYWHERE];
}

/** "UAE" and "United Arab Emirates" are one place to search. */
function placeName(name: string): string {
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
  const names = [...rules.places.inPerson.map((p) => countryName(p.country)), ...remote].map(
    (name) => known.get(normaliseForMatch(name))?.name ?? placeName(name),
  );
  const places = new Map<string, SiteSearches["places"][number]>();
  for (const name of names) {
    const key = normaliseForMatch(name);
    const site = known.get(key);
    const canLookUp =
      // No site has an id for "anywhere", so it is searched there only when nothing narrower is.
      (coverage.elsewhere === "look_up" && (name !== REMOTE_ANYWHERE || names.length === 1)) ||
      (coverage.elsewhere === "countries_only" && countryCalled(name));
    if (site || canLookUp) places.set(key, { name: site?.name ?? name, value: site?.value ?? null });
    else notCovered.add(name);
  }
  const ownRemote = known.get(normaliseForMatch(REMOTE_ANYWHERE));
  if (ownRemote && remote.some((name) => notCovered.has(name)))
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
