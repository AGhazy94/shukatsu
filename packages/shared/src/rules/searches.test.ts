import { describe, expect, it } from "vitest";
import { type CountryCode, type Rules, type SearchCoverage, SiteSearchesSchema } from "../domain";
import { sampleRules } from "../testing/rules";
import { missingSearches, searchesFor, searchWords } from "./searches";

const country = (code: string) => code as CountryCode;
const titles = (...list: [name: string, wordings: string[], searchAlone?: boolean][]): Rules["targets"]["titles"] =>
  list.map(([name, wordings, searchAlone = true]) => ({ name, wordings, searchAlone }));
const rules = (places: Partial<Rules["places"]> = {}, list = titles(["Frontend Engineer", ["React Developer"]])) => {
  const base = sampleRules();
  return { ...base, targets: { ...base.targets, titles: list }, places: { ...base.places, ...places } };
};
const inPerson = (...codes: string[]) =>
  codes.map((c) => ({ country: country(c), modes: ["onsite" as const], cities: [] }));
const byPlace: SearchCoverage = {
  kind: "by_place",
  wordings: "covered_by_title",
  known: [],
  elsewhere: "look_up",
  latinWordsOnly: false,
};
const names = (r: Rules, coverage: SearchCoverage, home: CountryCode | null = null) =>
  searchesFor(r, coverage, home).places.map((p) => p.name);

describe("the words to search", () => {
  it("is each title alone where the site searches by meaning", () => {
    const list = titles(
      ["Frontend Engineer", ["React Developer"]],
      ["AI Engineer", []],
      ["Software Engineer", [], false],
    );
    expect(searchWords(list, "covered_by_title")).toEqual(["Frontend Engineer", "AI Engineer"]);
  });

  it("joins two titles and their wordings in one OR search where the site can group them", () => {
    const list = titles(
      ["Full Stack Engineer", ["Full Stack Developer", "Full-Stack Engineer"]],
      ["AI Engineer", ["AI Developer"]],
      ["Forward Deployed Engineer", ["FDE"]],
      ["Software Engineer", [], false],
    );
    expect(searchWords(list, "grouped")).toEqual([
      '"Full Stack Engineer" OR "AI Engineer" OR "Full Stack Developer" OR "AI Developer"',
      '"Forward Deployed Engineer" OR "FDE"',
    ]);
    expect(searchWords(titles(["AI Engineer", []]), "grouped")).toEqual(["AI Engineer"]);
  });

  it("names every title in some group, however many wordings there are, and keeps each search short enough to store", () => {
    const many = Array.from({ length: 20 }, (_, i) => `Another Rather Long Wording Of The Same Job ${i}`);
    const list = titles(["Frontend Engineer", many], ["Backend Engineer", many], ["C++ Developer", ["C# Developer"]]);
    const words = searchWords(list, "grouped");
    for (const t of list) expect(words.filter((w) => w.includes(t.name))).toHaveLength(1);
    for (const w of words) {
      expect(w.split(" OR ").length).toBeLessThanOrEqual(10);
      expect(() => SiteSearchesSchema.parse({ words: [w], places: [], notCovered: [] })).not.toThrow();
    }
    const needed = { words, places: [{ name: "Egypt", value: "1" }], notCovered: [] };
    expect(missingSearches(needed, [{ place: "Egypt", words: words.slice(0, 1) }])).toEqual([
      { place: "Egypt", words: words.slice(1) },
    ]);
  });

  it("adds the other wordings where it matches words, without those a shorter one already covers", () => {
    const list = titles(
      ["Frontend Engineer", ["Frontend", "Front-End Developer", "React", "UI Engineer", "UX/UI Engineer"]],
      ["AI Engineer", ["AI Agent Engineer", "LLM Engineer"]],
    );
    expect(searchWords(list, "search_each")).toEqual([
      "Frontend",
      "React",
      "UI Engineer",
      "AI Engineer",
      "LLM Engineer",
    ]);
  });

  it("keeps one of two spellings of the same words, and every title in another script", () => {
    const list = titles(["Full Stack Engineer", ["Full-Stack Engineer", "Fullstack Engineer"]], ["مطور واجهات", []]);
    expect(searchWords(list, "search_each")).toEqual(["Full Stack Engineer", "مطور واجهات"]);
  });

  it("keeps C++ and C# apart", () => {
    const list = titles(["C++ Developer", ["C# Developer"]]);
    expect(searchWords(list, "search_each")).toEqual(["C++ Developer", "C# Developer"]);
    const both = {
      words: ["C++ Developer", "C# Developer"],
      places: [{ name: "Whole site", value: null }],
      notCovered: [],
    };
    expect(missingSearches(both, [{ place: "Whole site", words: ["C++ Developer"] }])).toEqual([
      { place: "Whole site", words: ["C# Developer"] },
    ]);
  });

  it("covers every wording it drops: some kept words are all in it", () => {
    const pool = [
      "Frontend",
      "Frontend Engineer",
      "Senior Frontend Engineer",
      "React",
      "React Native Developer",
      "Web",
    ];
    const kept = searchWords(titles(["Web", pool]), "search_each").map((w) => w.toLowerCase().split(" "));
    for (const wording of pool)
      expect(
        kept.some((k) => k.every((w) => wording.toLowerCase().split(" ").includes(w))),
        wording,
      ).toBe(true);
  });
});

describe("the places to search", () => {
  it("is the user's in-person countries, wherever they are, and where they look for remote jobs", () => {
    const r = rules({ inPerson: inPerson("BR", "PT"), remoteSearchIn: ["Latin America", "Europe"] });
    expect(names(r, byPlace)).toEqual(["Brazil", "Portugal", "Latin America", "Europe"]);
  });

  it("gives the site's own value for a place its guide knows, by name or country code, and null for one it does not", () => {
    const coverage: SearchCoverage = { ...byPlace, known: [{ name: "Portugal", value: "100364837" }] };
    const r = rules({ inPerson: inPerson("PT"), remoteSearchIn: ["portugal", "Chile"] });
    expect(searchesFor(r, coverage, null).places).toEqual([
      { name: "Portugal", value: "100364837" },
      { name: "Chile", value: null, remoteOnly: true },
    ]);
  });

  it("falls back for remote jobs to the countries the rules name, then to the user's own country", () => {
    const open = { kind: "open_to" as const, countries: [country("KE"), country("NG")] };
    expect(names(rules({ remote: open, inPerson: [] }), byPlace)).toEqual(["Kenya", "Nigeria"]);
    expect(names(rules({ inPerson: [] }), byPlace, country("JP"))).toEqual(["Japan"]);
    expect(names(rules({ inPerson: [] }), byPlace)).toEqual(["Remote, anywhere"]);
  });

  it("says that remote jobs elsewhere are not searched when the rules allow them anywhere and name no region", () => {
    const r = rules({ inPerson: inPerson("BR"), remoteSearchIn: [] });
    expect(searchesFor(r, byPlace, null)).toMatchObject({
      places: [{ name: "Brazil", value: null }],
      notCovered: ["Remote, anywhere"],
    });
    const known = [{ name: "Remote, anywhere", value: "-1" }];
    expect(searchesFor(r, { ...byPlace, known }, null)).toMatchObject({
      places: [{ name: "Brazil", value: null }, known[0]],
      notCovered: [],
    });
  });

  it("knows a country by the user's short name, once", () => {
    const known = [{ name: "United Arab Emirates", value: "25" }];
    const r = rules({ inPerson: inPerson("AE"), remoteSearchIn: ["UAE", "KSA"] });
    expect(searchesFor(r, { ...byPlace, known }, null).places).toEqual([
      known[0],
      { name: "Saudi Arabia", value: null, remoteOnly: true },
    ]);
  });

  it("reads Worldwide and Global as anywhere, which no site has an id for", () => {
    for (const word of ["Worldwide", "global", "Remote worldwide"]) {
      const r = rules({ inPerson: inPerson("BR"), remoteSearchIn: ["Europe", word] });
      const { places, notCovered } = searchesFor(r, byPlace, null);
      expect([places.map((p) => p.name), notCovered]).toEqual([["Brazil", "Europe"], ["Remote, anywhere"]]);
    }
  });

  it("leaves remote places out when remote is not wanted", () => {
    const r = rules({ remote: { kind: "not_wanted" }, inPerson: inPerson("DE"), remoteSearchIn: ["Europe"] });
    expect(names(r, byPlace, country("DE"))).toEqual(["Germany"]);
  });

  it("is one place on a site with no place to choose, and one search on a board that lists every job", () => {
    const r = rules({ inPerson: inPerson("BR", "PT") });
    expect(searchesFor(r, { kind: "one_place", wordings: "search_each", latinWordsOnly: false }, null)).toEqual({
      words: ["Frontend Engineer", "React Developer"],
      places: [{ name: "Whole site", value: null }],
      notCovered: [],
    });
    expect(searchesFor(r, { kind: "lists_every_job" }, null)).toEqual({
      words: ["Every job"],
      places: [{ name: "Whole site", value: null }],
      notCovered: [],
    });
  });

  it("names the places a site does not cover instead of asking for them, a region on a site split by country included", () => {
    const r = rules({ inPerson: inPerson("BR", "AE"), remoteSearchIn: ["Europe"] });
    const known = [{ name: "United Arab Emirates", value: "uae" }];
    const at = (elsewhere: "countries_only" | "not_covered") => {
      const { places, notCovered } = searchesFor(r, { ...byPlace, known, elsewhere }, null);
      return [places.map((p) => p.name), notCovered];
    };
    expect(at("countries_only")).toEqual([["Brazil", "United Arab Emirates"], ["Europe"]]);
    expect(at("not_covered")).toEqual([["United Arab Emirates"], ["Brazil", "Europe"]]);
  });

  it("leaves out words a site cannot take in its address, and says so", () => {
    const list = titles(["Frontend Engineer", ["مطور واجهات"]]);
    const site: SearchCoverage = { kind: "one_place", wordings: "search_each", latinWordsOnly: true };
    expect(searchesFor(rules({}, list), site, null)).toMatchObject({
      words: ["Frontend Engineer"],
      notCovered: ["مطور واجهات"],
    });
    expect(searchesFor(rules({}, list), { ...site, latinWordsOnly: false }, null).words).toHaveLength(2);
  });

  it("uses a site's own remote list when it knows none of the user's remote places", () => {
    const known = [{ name: "Remote, anywhere", value: "international" }];
    const site: SearchCoverage = { ...byPlace, known, elsewhere: "not_covered" };
    const r = rules({ inPerson: [], remoteSearchIn: ["Europe"] });
    expect(searchesFor(r, site, null)).toMatchObject({ places: known, notCovered: ["Europe"] });
    expect(names({ ...r, places: { ...r.places, remote: { kind: "not_wanted" } } }, site)).toEqual([]);
    const some = { ...site, known: [...known, { name: "Portugal", value: "pt" }] };
    expect(names(rules({ inPerson: [], remoteSearchIn: ["Portugal", "Europe"] }), some)).toEqual([
      "Portugal",
      "Remote, anywhere",
    ]);
  });
});

describe("what is still to search", () => {
  const needed = searchesFor(
    rules(
      { inPerson: inPerson("BR"), remoteSearchIn: ["Europe"] },
      titles(["Frontend Engineer", []], ["AI Engineer", []]),
    ),
    byPlace,
    null,
  );

  it("names each place with the words nobody searched there", () => {
    expect(missingSearches(needed, [{ place: "Brazil", words: ["Frontend Engineer"] }])).toEqual([
      { place: "Brazil", words: ["AI Engineer"] },
      { place: "Europe", words: ["Frontend Engineer", "AI Engineer"] },
    ]);
  });

  it("is empty when every pair ran, whatever the order, the case or the number of entries", () => {
    const done = [
      { place: "europe", words: ["ai engineer", "Frontend Engineer"] },
      { place: "Brazil", words: ["AI Engineer"] },
      { place: "BRAZIL", words: ["frontend  engineer", "something else"] },
    ];
    expect(missingSearches(needed, done)).toEqual([]);
  });

  it("asks for everything when nothing ran", () => {
    expect(missingSearches(needed, []).flatMap((m) => m.words)).toHaveLength(4);
  });
});
