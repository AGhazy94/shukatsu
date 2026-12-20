import type { JobSeen, LanguageCode, NormalisedText, PostingLanguages, Script, StackHit } from "../domain.js";
import { isHedged, normaliseForMatch, phraseAt, sentences } from "./text.js";

type Language = {
  code: string;
  script: Script;
  names: string[];
  /** Also an everyday word ("polish the UI"): counts only next to a language word. */
  ambiguous?: true;
  /** Function words that mark text written in it; Latin-script languages only. */
  words?: string;
};

const LANGUAGES: Language[] = [
  {
    code: "en",
    script: "latin",
    names: ["english", "الانجليزيه", "الانجليزي", "انجليزي", "الانكليزيه", "anglais", "englisch", "inglés"],
    words: "the and with for you our we will are is to of in on be this that your have",
  },
  { code: "ar", script: "arabic", names: ["arabic", "العربيه", "عربي", "arabe", "arabisch", "árabe"] },
  {
    code: "de",
    script: "latin",
    names: ["german", "deutsch", "deutschkenntnisse", "الالمانيه", "الماني", "allemand", "alemán"],
    words:
      "und der die das mit für wir sie ist ein eine einen auf zu von im dem den bei oder sowie nicht ihre unser unsere",
  },
  {
    code: "fr",
    script: "latin",
    names: ["french", "français", "francais", "الفرنسيه", "فرنسي", "französisch", "francés"],
    words: "le les et des une pour avec dans est nous vous sur du au aux qui votre notre",
  },
  {
    code: "es",
    script: "latin",
    names: ["spanish", "español", "espanol", "castellano", "الاسبانيه", "spanisch"],
    words: "el los las y del es por nuestro nuestra su se como experiencia trabajo",
  },
  {
    code: "it",
    script: "latin",
    names: ["italian", "italiano", "الايطاليه"],
    words: "gli della delle nel che sono siamo nostro nostra lavoro esperienza il",
  },
  {
    code: "pt",
    script: "latin",
    names: ["portuguese", "português", "portugues", "البرتغاليه"],
    words: "os uma dos das em não você nosso nossa experiência",
  },
  {
    code: "nl",
    script: "latin",
    names: ["dutch", "nederlands", "flemish", "الهولنديه"],
    words: "het en van een voor met wij je op te zijn niet jouw onze ervaring bij",
  },
  {
    code: "pl",
    script: "latin",
    names: ["polish", "polski", "polskiego", "البولنديه"],
    ambiguous: true,
    words: "w z na się jest oraz dla nie że jak od doświadczenie",
  },
  {
    code: "tr",
    script: "latin",
    names: ["turkish", "türkçe", "turkce", "التركيه"],
    words: "ve bir ile için bu olarak olan deneyim ekibimiz çalışma",
  },
  { code: "sv", script: "latin", names: ["swedish", "svenska", "السويديه"] },
  { code: "da", script: "latin", names: ["danish", "dansk"] },
  { code: "no", script: "latin", names: ["norwegian", "norsk"] },
  { code: "fi", script: "latin", names: ["finnish", "suomi"] },
  { code: "ro", script: "latin", names: ["romanian", "română"] },
  { code: "cs", script: "latin", names: ["czech", "čeština"] },
  { code: "hu", script: "latin", names: ["hungarian", "magyar"] },
  { code: "el", script: "greek", names: ["greek", "ελληνικά", "اليونانيه"] },
  { code: "ru", script: "cyrillic", names: ["russian", "русский", "الروسيه"] },
  { code: "uk", script: "cyrillic", names: ["ukrainian", "українська"] },
  { code: "he", script: "hebrew", names: ["hebrew", "עברית", "العبريه"] },
  { code: "fa", script: "arabic", names: ["persian", "farsi", "الفارسيه"] },
  { code: "ur", script: "arabic", names: ["urdu", "الارديه"] },
  { code: "hi", script: "devanagari", names: ["hindi", "हिंदी", "الهنديه"] },
  { code: "zh", script: "han", names: ["chinese", "mandarin", "cantonese", "中文", "الصينيه"] },
  { code: "ja", script: "japanese", names: ["japanese", "日本語", "اليابانيه"] },
  { code: "ko", script: "hangul", names: ["korean", "한국어", "الكوريه"] },
];

/** How many languages a posting can name, so how many `language_unclear` asks one job can carry. */
export const LANGUAGE_COUNT = LANGUAGES.length;

const phrases = (list: string) => list.split(",").map((p) => normaliseForMatch(p));
// Words that make a named language a requirement when within three words of it.
const REQUIRED = phrases(
  "fluent,fluency,fluently,native,mother tongue,required,requirement,requires,must,mandatory,essential,proficient,proficiency,c1,c2,b2,business level,excellent,strong command,good command,speak,speaker,speakers,fließend,verhandlungssicher,muttersprache,courant,maîtrise,obligatoire,exigé,اجاده,اتقان,يشترط,شرط,مطلوب,الزامي,ضروري,طلاقه,يجيد,تجيد",
);
const LANGUAGE_WORDS = phrases("language,languages,speaker,speaking,native,fluent,fluency,c1,c2,b2,skills,level");
const NEAR = 3;

const NAMES = LANGUAGES.flatMap((l) => l.names.map((name) => ({ language: l, name: normaliseForMatch(name) })));

const near = (words: readonly string[], at: readonly number[], list: readonly NormalisedText[], distance: number) =>
  list.some((p) => phraseAt(words, p).some((start) => at.some((a) => Math.abs(a - start) <= distance)));

function mentions(sentence: string): { language: Language; required: boolean }[] {
  const words = normaliseForMatch(sentence).split(" ").filter(Boolean);
  const found = new Map<Language, number[]>();
  for (const { language, name } of NAMES) {
    const at = phraseAt(words, name);
    if (!at.length || (language.ambiguous && !near(words, at, LANGUAGE_WORDS, 1))) continue;
    found.set(language, [...(found.get(language) ?? []), ...at]);
  }
  return [...found].map(([language, at]) => ({ language, required: near(words, at, REQUIRED, NEAR) }));
}

const SCRIPT_PATTERNS: [Script, RegExp][] = [
  ["latin", /\p{Script=Latin}/u],
  ["arabic", /\p{Script=Arabic}/u],
  ["cyrillic", /\p{Script=Cyrillic}/u],
  ["greek", /\p{Script=Greek}/u],
  ["hebrew", /\p{Script=Hebrew}/u],
  ["han", /\p{Script=Han}/u],
  ["japanese", /[\p{Script=Hiragana}\p{Script=Katakana}]/u],
  ["hangul", /\p{Script=Hangul}/u],
  ["devanagari", /\p{Script=Devanagari}/u],
  ["thai", /\p{Script=Thai}/u],
];

/** The script over half the letters are in, when there are at least 30 letters. */
function mainScript(text: string): Script | null {
  const counts = new Map<Script, number>();
  let letters = 0;
  for (const c of text) {
    if (!/\p{L}/u.test(c)) continue;
    letters++;
    const script = SCRIPT_PATTERNS.find(([, pattern]) => pattern.test(c))?.[0];
    if (script) counts.set(script, (counts.get(script) ?? 0) + 1);
  }
  const [script, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return letters >= 30 && count * 2 > letters ? script : null;
}

const WORD_SETS = LANGUAGES.filter((l) => l.words).map((l) => ({ language: l, set: new Set(l.words?.split(" ")) }));

/** The Latin-script language whose function words clearly lead: at least 8 of them and twice the next language's count. */
function mainLatinLanguage(text: string): Language | null {
  const words = normaliseForMatch(text).split(" ");
  const counts = WORD_SETS.map(({ language, set }) => ({
    language,
    count: words.filter((w) => set.has(w)).length,
  })).sort((a, b) => b.count - a.count);
  const [first, second] = counts;
  return first && first.count >= 8 && first.count >= 2 * (second?.count ?? 0) ? first.language : null;
}

type Named = { language: LanguageCode; foundIn: StackHit["foundIn"] };
export type LanguageMatch = {
  /** Named as a requirement, in a sentence that names no accepted language and is not hedged. */
  clear: Named[];
  unclear: Named[];
  written: { kind: "language"; language: LanguageCode } | { kind: "script"; script: Script } | null;
};

/** Screens the title, posting and form questions against the languages the user works in. "Fluent German required" is clear; "German is a plus", "English or German" and a bare mention are unclear; a posting written mostly in another script, or in another Latin-script language by its function words, is `written`. */
export function matchLanguages(
  rule: PostingLanguages,
  job: Pick<JobSeen, "title" | "postingText" | "formQuestions">,
): LanguageMatch {
  const result: LanguageMatch = { clear: [], unclear: [], written: null };
  if (rule.kind === "any") return result;
  const accepted = (l: Language) => rule.languages.includes(l.code as LanguageCode);
  const haystacks: [StackHit["foundIn"], string[]][] = [
    ["title", [job.title]],
    ["posting", sentences(job.postingText)],
    ["form_questions", job.formQuestions.flatMap(sentences)],
  ];
  const key = (n: Named) => `${n.language} ${n.foundIn}`;
  const clear = new Map<string, Named>();
  const unclear = new Map<string, Named>();
  for (const [foundIn, list] of haystacks) {
    for (const sentence of list) {
      const named = mentions(sentence);
      const namesAccepted = named.some((m) => accepted(m.language));
      for (const { language, required } of named) {
        if (accepted(language)) continue;
        const hit = { language: language.code as LanguageCode, foundIn };
        if (required && !namesAccepted && !isHedged(sentence)) clear.set(key(hit), hit);
        else unclear.set(key(hit), hit);
      }
    }
  }
  result.clear = [...clear.values()];
  result.unclear = [...unclear.values()].filter((u) => !clear.has(key(u)));

  const script = mainScript(job.postingText);
  const scripts = new Set(LANGUAGES.filter(accepted).map((l) => l.script));
  if (script && !scripts.has(script)) result.written = { kind: "script", script };
  else if (script === "latin") {
    const main = mainLatinLanguage(job.postingText);
    if (main && !accepted(main)) result.written = { kind: "language", language: main.code as LanguageCode };
  }
  return result;
}
