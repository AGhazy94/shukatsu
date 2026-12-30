import type { AnswerValue, FieldKind, NormalisedText, SavedAnswer, TypedFactTopic } from "../domain.js";
import { wholeTitle } from "./identity.js";
import { foldText, normaliseForMatch } from "./text.js";

// "3. " and "7 - " number a question; "2.5 years" and "3-5 years" start one with an amount.
const QUESTION_NUMBER = /^\s*(?:q(?:uestion)?\s*)?\d+\s*(?:[.:)](?!\d)|[-–](?!\s*\d))\s*/i;

/** `normaliseForMatch` plus a trailing "?", ":" or "*" and a leading question number dropped. Words are never removed or reordered: "with sponsorship" and "without sponsorship" stay different. */
export function normaliseQuestion(question: string): NormalisedText {
  const unnumbered = question.normalize("NFKC").replace(QUESTION_NUMBER, "");
  return normaliseForMatch(unnumbered.replace(/[\s?:*]+$/, ""));
}

// Checked in order: sponsorship questions mention work and countries too, so they come first.
const TYPED: [TypedFactTopic, RegExp][] = [
  ["sponsorship", /\b(sponsor|sponsorship|sponsored)\b|\bvisa\b|كفاله|تاشيره/],
  [
    "work_rights",
    /\b(authori[sz]ed|eligible|permitted|entitled|legally (able|allowed)) to work\b|\bright to work\b|\bwork (permit|authori[sz]ation)\b|تصريح عمل/,
  ],
  [
    "pay",
    /\b(salary|salaries|compensation|pay|wage|wages|remuneration|ctc|package|(hourly|daily|day|monthly) rate|rate per (hour|day|month))\b|\byour (current |expected |desired )?rate$|راتب|الراتب|الاجر|اجر/,
  ],
  [
    "total_years",
    /\b(total|overall|professional|relevant|work) (years|experience)\b.*\b(years|experience)\b|^years of (professional |work |relevant )?experience$|^how many years of (professional |work |relevant )?experience (do you have)?$|سنوات الخبره$/,
  ],
  ["skill_years", /\byears\b.*\b(experience|exp|using|with|working|in)\b|\b(experience|exp)\b.*\byears\b|سنوات/],
  [
    "start_date",
    /\bnotice period\b|\bstart date\b|\bwhen can you (start|join)\b|\b(available|availability) to (start|join)\b|\bearliest (start|joining)\b|\bjoining date\b|فتره الاشعار|تاريخ البدء/,
  ],
  [
    "contact",
    /\b(phone|mobile|telephone|cell|e ?mail|email address)\b|رقم الهاتف|البريد الالكتروني|الجوال|\b(first|last|given|family|full|middle|sur) ?name\b|\bforename\b|^(your )?name$|\bgender\b|^sex$|^(current |your )?(city|location|country)( of residence)?$|\bcountry of residence\b|الاسم|الجنس|^المدينه$|^الدوله$|بلد الاقامه/,
  ],
];

const SALARY = "(?:salary|salaries|compensation|pay|wages?|remuneration|ctc|package|الراتب|راتبك|راتب|الاجر|اجرك)";
const NOW = "(?:current|currently|present|last|latest|previous|existing|الحالي|الاخير|السابق)";
const WANTED = /\b(expected|expect|expectations?|desired|asking|target|required|preferred|want)\b|المتوقع|المطلوب/;
const EARNED = new RegExp(`${NOW}(?: \\S+){0,4} ${SALARY}|${SALARY}(?: \\S+){0,2} ${NOW}`, "u");

/** Whether a pay question is about what the user earns now, what they ask for, or both at once. */
export function payAsked(question: string): "current" | "wanted" | "both" {
  const q = normaliseQuestion(question);
  if (!EARNED.test(q)) return "wanted";
  return WANTED.test(q) ? "both" : "current";
}

/** The typed profile field a question asks for ("expected salary in AED", "years of React", "authorised to work in the UAE", "do you need sponsorship", "notice period", "phone"), or "none". save_answer refuses a typed one; find_answer answers it from the profile. Errs toward "typed": a wrong "typed" costs one profile edit, a wrong "none" stores a fact in two places. */
export function typedFactTopic(question: string): { kind: "none" } | { kind: "typed"; topic: TypedFactTopic } {
  const q = normaliseQuestion(question);
  for (const [topic, pattern] of TYPED) if (pattern.test(q)) return { kind: "typed", topic };
  return { kind: "none" };
}

const NOT_A_SIGNATURE = /\bsign(?:s|ed|ing)? (?:in|up|on|out)\b|\bsigning bonus\b/g;
const SIGNATURE =
  /\b(?:sign|signs|signed|signing|signature|signatures|esignature|initials|attest|attests|attested|attestation|certify|certifies|declare|declares|declaration|affirm|affirms|affirmation|swear|sworn)\b|توقيع|اقرار/;

/** A question that asks the applicant to sign, attest or declare something: only the user does that, each time, so no profile fact or saved answer fills it. */
export function asksForSignature(question: string): boolean {
  return SIGNATURE.test(normaliseQuestion(question).replace(NOT_A_SIGNATURE, " "));
}

const sameOption = (a: string, b: string) => normaliseForMatch(a) === normaliseForMatch(b);
const offered = (option: string, options: readonly string[]) => options.some((o) => sameOption(o, option));

/** The saved answer whose normalised question equals this one and whose kind is this field's kind; for choice fields its option or options must also be among `options` after normalisation. Anything less is "none". */
export function findExactAnswer(
  bank: readonly SavedAnswer[],
  question: string,
  fieldKind: FieldKind,
  options: readonly string[],
): { kind: "exact"; answer: SavedAnswer } | { kind: "none" } {
  const q = normaliseQuestion(question);
  const answer = bank.find(
    (saved) => normaliseQuestion(saved.question) === q && answerFitsField(saved.answer, fieldKind, options),
  );
  return answer ? { kind: "exact", answer } : { kind: "none" };
}

// Words every form question shares; counting them would make everything a lookalike.
const FILLER = new Set(
  "a an and are as at be by can do does for from have how i if in is it of on or our please the this to us we what when where which who why will with would you your".split(
    " ",
  ),
);

/** One spelling for a plural and its singular: "teams" and "team", "libraries" and "library". */
const singular = (word: string) =>
  /^[a-z]{4,}$/.test(word) ? word.replace(/ies$/, "y").replace(/(?<=ss|sh|ch|x)es$|(?<![su])s$/, "") : word;

const contentWords = (text: string) =>
  new Set(
    normaliseQuestion(text)
      .split(" ")
      .filter((w) => w && !FILLER.has(w))
      .map(singular),
  );

/** The answer a wording was matched to, or the answer itself. */
const originalId = (answer: SavedAnswer) =>
  answer.source.kind === "same_question" ? answer.source.answerId : answer.id;

/** Up to `limit` saved answers that share words with the question, any field kind. A word few saved questions hold counts more than a common one. A wording matched earlier finds its original, which is what is returned, once. */
export function answerCandidates(
  bank: readonly SavedAnswer[],
  question: string,
  limit: number,
): { answer: SavedAnswer; sharedWords: number }[] {
  const asked = contentWords(question);
  const saved = bank.map((answer) => ({ answer, words: contentWords(answer.question) }));
  const weight = new Map(
    [...asked].map((w) => [w, Math.log((bank.length + 1) / (saved.filter((s) => s.words.has(w)).length + 0.5))]),
  );
  const best = new Map<string, { answer: SavedAnswer; sharedWords: number; score: number }>();
  for (const { answer, words } of saved) {
    const shared = [...words].filter((w) => asked.has(w));
    const id = originalId(answer);
    const original = bank.find((a) => a.id === id);
    const score = shared.reduce((sum, w) => sum + (weight.get(w) ?? 0), 0);
    if (original && shared.length && score > (best.get(id)?.score ?? Number.NEGATIVE_INFINITY))
      best.set(id, { answer: original, sharedWords: shared.length, score });
  }
  return [...best.values()]
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map(({ answer, sharedWords }) => ({ answer, sharedWords }));
}

/** Whether an answer can go into a field of this kind with these options as it stands. */
export function answerFitsField(answer: AnswerValue, fieldKind: FieldKind, options: readonly string[]): boolean {
  if (answer.kind !== fieldKind) return false;
  if (answer.kind === "single_choice") return offered(answer.option, options);
  if (answer.kind === "multi_choice") return answer.options.every((option) => offered(option, options));
  return true;
}

const DIGIT_WORDS =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const ORDINALS = "first second third fourth fifth sixth seventh eighth ninth tenth".split(" ");
const SCALES: Record<string, number> = { dozen: 12, hundred: 100, thousand: 1000, million: 1_000_000 };
const ARABIC_NUMBERS =
  "واحد واحده|اثنان اثنين|ثلاث ثلاثه|اربع اربعه|خمس خمسه|ست سته|سبع سبعه|ثمان ثماني ثمانيه|تسع تسعه|عشر عشره"
    .split("|")
    .map((forms) => forms.split(" "));

/** The words of a text, "2.5" kept as one ("2p5"). */
const plainWords = (text: string) =>
  normaliseForMatch(foldText(text).replace(/(?<=\d)[.,](?=\d{1,2}(?!\d))/g, "p"))
    .split(" ")
    .filter(Boolean);
const withoutNumber = (question: string) => foldText(question).replace(QUESTION_NUMBER, "");

/** Every number a text names, smallest first: "3+", "three", "10,000", "5k", "twenty five", "ثلاث". "one of" and "no one" name none. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  // What the word before was, for numbers written as several words.
  let before: "digits" | "tens" | "number" | null = null;
  const words = plainWords(text);
  words.forEach((word, i) => {
    const last = out.length - 1;
    const add = (value: number, kind: typeof before) => {
      out.push(value);
      before = kind;
    };
    const unit = DIGIT_WORDS.indexOf(word);
    if (/^\d{3}$/.test(word) && before === "digits") out[last] = (out[last] as number) * 1000 + Number(word);
    else if (
      word === "one" &&
      (words[i + 1] === "of" || /^(?:no|which|each|any|this|that|the)$/.test(words[i - 1] ?? ""))
    )
      before = null;
    else if (unit > 0 && unit < 10 && before === "tens") {
      out[last] = (out[last] as number) + unit;
      before = "number";
    } else if (unit >= 0) add(unit, "number");
    else if (TENS.includes(word)) add((TENS.indexOf(word) + 2) * 10, "tens");
    else if (ORDINALS.includes(word)) add(ORDINALS.indexOf(word) + 1, "number");
    else if (SCALES[word]) {
      if (before) out[last] = (out[last] as number) * SCALES[word];
      else out.push(SCALES[word]);
      before = "number";
    } else if (/^\d{1,3}$/.test(word)) add(Number(word), "digits");
    else if (/^\d+p\d+$/.test(word)) add(Number(word.replace("p", ".")), "number");
    else if (/^\d+k$/.test(word)) add(Number.parseInt(word, 10) * 1000, "number");
    else if (/\d/.test(word)) for (const digits of word.match(/\d+/g) ?? []) add(Number(digits), "number");
    else {
      const arabic = ARABIC_NUMBERS.findIndex((forms) => forms.includes(word));
      if (arabic >= 0) add(arabic + 1, "number");
      else before = null;
    }
  });
  return out.sort((a, b) => a - b);
}

const NEGATIONS = new Set(
  "no not never without none neither nor cannot cant dont doesnt isnt arent wont unable unwilling ineligible unauthorised unauthorized لا لم لن ليس ليست بدون دون غير بلا".split(
    " ",
  ),
);
// "don't" normalises to "don t".
const CONTRACTED = /^(?:don|doesn|didn|isn|aren|wasn|weren|haven|hasn|hadn|can|couldn|won|wouldn|shouldn|mustn)$/;
// A choice of answers, not a negation: "(Yes/No)", "whether or not", "أم لا".
const EITHER = /(?<!\S)(?:yes (?:or )?no|whether or not|or not$|نعم (?:او |ام )?لا|(?:ام|او) لا)(?!\S)/g;

/** Whether a question is put in the negative: "not", "unable", "don't", "بدون". */
export const isNegated = (text: string) =>
  plainWords(text)
    .join(" ")
    .replace(EITHER, " ")
    .split(" ")
    .some(
      (word, i, words) =>
        NEGATIONS.has(word) ||
        NEGATIONS.has(word.replace(/^[وف](?=لا$|لم$|لن$|ليس)/, "")) ||
        (word === "t" && CONTRACTED.test(words[i - 1] ?? "")),
    );

/** A skill's or product's name as compared: "Front-End" as "Frontend", "React.js" as "React", and C, C++ and C# apart. Angular.js and Angular are two products. */
const nameKey = (name: string) =>
  wholeTitle(
    name
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}+#)]+$/u, "")
      .replace(/(?<!angular)\.js$/i, "")
      .replace(/\+/g, " plus ")
      .replace(/#/g, " sharp "),
  );

/** The name, and its short or long form when a trailing bracket gives one: "Large Language Models (LLM)" is also "LLM". Any other bracket narrows the name ("React (Native)") and stays part of it. */
function nameKeys(name: string): string[] {
  const [, outside = "", inside = ""] = name.match(/^(.+?)\s*\(([^()]+)\)\s*$/) ?? [];
  const initials = (words: string) =>
    nameKey(words)
      .split(" ")
      .map((w) => w[0])
      .join("");
  const shortens = (short: string, long: string) => [short, short.replace(/s$/, "")].includes(initials(long));
  const paired = outside && (shortens(nameKey(inside), outside) || shortens(nameKey(outside), inside));
  return paired ? [nameKey(outside), nameKey(inside)] : [nameKey(name)];
}

/** The one stored skill with this name, however it is spelled, or null when none or several could be meant. */
export function findSkill<T extends { name: string }>(skills: readonly T[], name: string): T | null {
  const asked = nameKeys(name).filter(Boolean);
  const same = skills.filter((s) => nameKeys(s.name).some((key) => asked.includes(key)));
  return same.find((s) => nameKey(s.name) === nameKey(name)) ?? (same.length === 1 ? (same[0] ?? null) : null);
}

const NOT_NAMES = new Set(["yes", "no", "ok", "i"]);

/** The words of a question as written, each with whether it starts a sentence. */
function writtenWords(question: string) {
  let starts = true;
  return question
    .normalize("NFKC")
    .replace(QUESTION_NUMBER, "")
    .split(/([\s,;:()"“”/|]+)/)
    .flatMap((piece) => {
      const word = piece.replace(/^[^\p{L}\p{N}.]+|(?:['’]s)?[^\p{L}\p{N}+#]+$/gu, "");
      const out = word ? [{ word, starts }] : [];
      if (word) starts = /[.?!؟]$/.test(piece);
      return out;
    });
}

/** The names a question holds: the known ones, words with inner capitals or signs (AWS, Next.js, C++), and words capitalised inside a sentence (Angular, Riyadh). */
function namesIn(question: string, known: readonly string[]) {
  const words = writtenWords(question);
  const joined = (name: string) => nameKey(name).replaceAll(" ", "");
  const runs = new Set(
    words.flatMap((_, i) =>
      [1, 2, 3, 4].map((n) =>
        joined(
          words
            .slice(i, i + n)
            .map((w) => w.word)
            .join(" "),
        ),
      ),
    ),
  );
  const inside = words.filter((w) => !w.starts && /\p{L}/u.test(w.word));
  const upper = inside.filter((w) => /^\p{Lu}/u.test(w.word)).length;
  // In "Years Of Experience With Angular" a capital says nothing.
  const plainCapitalsCount = upper * 2 <= inside.length;
  const lower = /\p{Ll}/u.test(question);
  const names = words
    .filter(
      ({ word, starts }) =>
        (lower && /\p{L}.*\p{Lu}/u.test(word)) ||
        /\p{L}[+#]+$/u.test(word) ||
        /^\.\p{Lu}|\p{L}{2}\.\p{L}/u.test(word) ||
        (plainCapitalsCount && !starts && /^\p{Lu}/u.test(word)),
    )
    .map(({ word }) => joined(word));
  return {
    runs,
    names: [...names, ...known.map(joined).filter((k) => runs.has(k))].filter((n) => n && !NOT_NAMES.has(n)),
  };
}

/** Whether two questions cannot be the same one in other words: other numbers, only one negated, or each names a skill, product or place the other lacks. It misses opposites with no negation ("remote" and "on-site"), a name only one side adds, and a lower-case name not in `known`. */
export function clearlyDiffers(a: string, b: string, known: readonly string[] = []): boolean {
  if (numbersIn(withoutNumber(a)).join() !== numbersIn(withoutNumber(b)).join() || isNegated(a) !== isNegated(b))
    return true;
  const [x, y] = [namesIn(a, known), namesIn(b, known)];
  return x.names.some((n) => !y.runs.has(n)) && y.names.some((n) => !x.runs.has(n));
}
