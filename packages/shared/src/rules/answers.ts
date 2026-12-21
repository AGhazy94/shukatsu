import type { AnswerValue, FieldKind, NormalisedText, SavedAnswer, TypedFactTopic } from "../domain.js";
import { normaliseForMatch } from "./text.js";

/** `normaliseForMatch` plus a trailing "?", ":" or "*" and a leading question number dropped. Words are never removed or reordered: "with sponsorship" and "without sponsorship" stay different. */
export function normaliseQuestion(question: string): NormalisedText {
  const unnumbered = question.normalize("NFKC").replace(/^\s*(?:q(?:uestion)?\s*)?\d+\s*[.):\-–]\s*/i, "");
  return normaliseForMatch(unnumbered.replace(/[\s?:*]+$/, ""));
}

// Checked in order: sponsorship questions mention work and countries too, so they come first.
const TYPED: [TypedFactTopic, RegExp][] = [
  ["sponsorship", /\b(sponsor|sponsorship|sponsored)\b|\bvisa\b|كفاله|تاشيره/],
  [
    "work_rights",
    /\b(authori[sz]ed|eligible|permitted|entitled|legally (able|allowed)) to work\b|\bright to work\b|\bwork (permit|authori[sz]ation)\b|تصريح عمل/,
  ],
  ["pay", /\b(salary|salaries|compensation|pay|wage|wages|remuneration|ctc|package|rate)\b|راتب|الراتب|الاجر|اجر/],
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
    /\b(phone|mobile|telephone|cell|whatsapp|e ?mail|email address)\b|رقم الهاتف|البريد الالكتروني|الجوال|\b(first|last|given|family|full|middle|sur) ?name\b|\bforename\b|^(your )?name$|\bgender\b|^sex$|^(current |your )?(city|location|country)( of residence)?$|\bcountry of residence\b|الاسم|الجنس|^المدينه$|^الدوله$|بلد الاقامه/,
  ],
];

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

const contentWords = (text: string) =>
  new Set(
    normaliseQuestion(text)
      .split(" ")
      .filter((w) => w && !FILLER.has(w)),
  );

/** Up to `limit` saved answers that share words with the question, most shared words first, any field kind. For showing to the user only; the caller must never fill a field from one. */
export function answerCandidates(
  bank: readonly SavedAnswer[],
  question: string,
  limit: number,
): { answer: SavedAnswer; sharedWords: number }[] {
  const words = contentWords(question);
  return bank
    .map((answer) => ({ answer, sharedWords: [...contentWords(answer.question)].filter((w) => words.has(w)).length }))
    .filter((c) => c.sharedWords > 0)
    .sort((a, b) => b.sharedWords - a.sharedWords)
    .slice(0, limit);
}

/** Whether an answer can go into a field of this kind with these options as it stands. */
export function answerFitsField(answer: AnswerValue, fieldKind: FieldKind, options: readonly string[]): boolean {
  if (answer.kind !== fieldKind) return false;
  if (answer.kind === "single_choice") return offered(answer.option, options);
  if (answer.kind === "multi_choice") return answer.options.every((option) => offered(option, options));
  return true;
}
