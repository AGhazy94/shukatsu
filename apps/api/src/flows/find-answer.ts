import type {
  AnswerLookup,
  AnswerValue,
  CountryCode,
  FieldKind,
  Identity,
  IsoDate,
  Known,
  ProfileFacts,
  ProfileSection,
  QuestionTopic,
  Rules,
  RulesSection,
  TypedFactTopic,
  UtcDateTime,
} from "@shukatsu/shared/domain";
import {
  answerCandidates,
  answerFitsField,
  asksForSignature,
  findExactAnswer,
  findSkill,
  payAsked,
  typedFactTopic,
} from "@shukatsu/shared/rules/answers";
import { pickPayFloor } from "@shukatsu/shared/rules/claim";
import {
  countryOption,
  meetsYearsAsked,
  noticeOption,
  type OptionPick,
  phoneCodeOption,
  placeOption,
  yearsOption,
} from "@shukatsu/shared/rules/options";
import { normaliseForMatch } from "@shukatsu/shared/rules/text";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { Database } from "@/lib/db/database";
import { listAnswers } from "@/modules/answers/answers.service";
import { readProfile, readRules } from "@/modules/profile/profile.service";
import { mayBeSameQuestion, skillNames } from "./save-answer";

type Typed = Exclude<QuestionTopic, { kind: "other" }>;
/** A typed profile fact, kept as what it means so each field kind gets its own form of it. */
type Fact =
  | { kind: "number"; value: number }
  | { kind: "years"; value: number }
  | { kind: "text"; text: string }
  | { kind: "yes_no"; yes: boolean }
  | { kind: "start"; days: number; date: IsoDate | null; text: string; noticeAsked: boolean }
  | { kind: "place"; city: string; country: CountryCode | null }
  | { kind: "country"; country: CountryCode }
  | { kind: "phone_code"; phone: string };

const HOME: Record<TypedFactTopic, ProfileSection | RulesSection> = {
  pay: "pay",
  skill_years: "skills",
  total_years: "skills",
  work_rights: "workRights",
  sponsorship: "workRights",
  start_date: "availability",
  contact: "identity",
};

const countryName = (code: CountryCode) => new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;

/** The fact as a field's text, or null when it has no text form a form would take. */
function asText(fact: Fact): string | null {
  switch (fact.kind) {
    case "number":
    case "years":
      return String(fact.value);
    case "text":
      return fact.text;
    case "yes_no":
      return fact.yes ? "Yes" : "No";
    case "start":
      return fact.date ?? (fact.noticeAsked && fact.days > 0 ? String(fact.days) : fact.text);
    case "place":
      return fact.country ? `${fact.city}, ${countryName(fact.country)}` : fact.city;
    case "country":
      return countryName(fact.country);
    case "phone_code":
      return null;
  }
}

/** The options of a choice field that hold the fact; text facts only by the same wording. */
function optionsFor(fact: Fact, options: readonly string[]): OptionPick {
  if (fact.kind === "years") return yearsOption(fact.value, options);
  if (fact.kind === "start") return noticeOption(fact.days, options);
  if (fact.kind === "place") return placeOption(fact, options);
  if (fact.kind === "country") return countryOption(fact.country, options);
  if (fact.kind === "phone_code") return phoneCodeOption(fact.phone, options);
  const text = asText(fact);
  const same = options.filter((o) => text !== null && normaliseForMatch(o) === normaliseForMatch(text));
  return same.length === 1 ? { kind: "one", option: same[0] as string } : { kind: "none" };
}

type Filled =
  | { kind: "answer"; answer: AnswerValue }
  | { kind: "several"; options: [string, string, ...string[]] }
  | { kind: "none" };

/** The fact put into the field's own kind. */
function asField(fact: Fact, fieldKind: FieldKind, options: readonly string[]): Filled {
  let answer: AnswerValue | null = null;
  if (fieldKind === "single_choice") {
    const pick = optionsFor(fact, options);
    if (pick.kind === "several") return pick;
    if (pick.kind === "one") answer = { kind: "single_choice", option: pick.option };
  } else if (fieldKind === "number") {
    if (fact.kind === "number" || fact.kind === "years") answer = { kind: "number", value: fact.value };
    else if (fact.kind === "start" && fact.noticeAsked) answer = { kind: "number", value: fact.days };
  } else if (fieldKind === "yes_no") {
    if (fact.kind === "yes_no") answer = { kind: "yes_no", yes: fact.yes };
  } else if (fieldKind === "date") {
    if (fact.kind === "start" && fact.date) answer = { kind: "date", date: fact.date };
  } else if (fieldKind === "short_text" || fieldKind === "long_text") {
    const text = asText(fact);
    if (text !== null) answer = { kind: fieldKind, text };
  }
  return answer && answerFitsField(answer, fieldKind, options) ? { kind: "answer", answer } : { kind: "none" };
}

const fromKnown = <T>(field: Known<T>, fact: (value: T) => Fact): Fact | "gap" | "ask" =>
  field.state === "answered" ? fact(field.value) : field.state === "declined" ? "ask" : "gap";

const text = (value: string): Fact => ({ kind: "text", text: value });

/** The identity field a contact question names, checked most specific first: "phone country code" before "phone". */
function contactFact(question: string, id: Identity): Fact | "gap" | "ask" {
  const q = normaliseForMatch(question);
  if (/\bcode\b|رمز|مفتاح/.test(q) && /phone|mobile|country|dial|calling|الدوله|الهاتف/.test(q))
    return fromKnown(id.phone, (phone) => ({ kind: "phone_code", phone }));
  if (/phone|mobile|whatsapp|cell|الهاتف|الجوال/.test(q)) return fromKnown(id.phone, text);
  if (/mail|البريد/.test(q)) return fromKnown(id.email, text);
  if (/linkedin/.test(q)) return fromKnown(id.linkedinUrl, text);
  if (/\b(first|given|fore) ?name\b|الاسم الاول/.test(q)) return fromKnown(id.givenName, text);
  if (/\b(last|family|sur) ?name\b|اسم العائله|الاسم الاخير/.test(q)) return fromKnown(id.familyName, text);
  if (/\bmiddle name\b/.test(q)) return "ask";
  if (/\bname\b|الاسم/.test(q)) return fromKnown(id.fullName, text);
  if (/\bgender\b|\bsex\b|الجنس/.test(q)) return fromKnown(id.gender, text);
  if (/\bcountry\b|الدوله|البلد/.test(q)) return fromKnown(id.country, (country) => ({ kind: "country", country }));
  if (/\bcity\b|المدينه/.test(q)) return fromKnown(id.city, text);
  if (/\blocation\b|\bbased\b|\blive\b|الاقامه|السكن/.test(q))
    return fromKnown(id.city, (city) => ({
      kind: "place",
      city,
      country: id.country.state === "answered" ? id.country.value : null,
    }));
  return "ask";
}

const DAY_MS = 86_400_000;

/** The typed profile field behind a question: the fact, "gap" when it is empty, or "ask" when the user decides each time. */
function typedFact(
  topic: Typed,
  facts: ProfileFacts,
  rules: Rules | null,
  question: string,
  now: UtcDateTime,
): Fact | "gap" | "ask" {
  switch (topic.kind) {
    case "pay": {
      if (!rules) return "gap";
      const asked = payAsked(question);
      // One figure cannot answer both, and what the user earns is never worked out from what they ask.
      if (asked === "both") return "ask";
      if (asked === "current") {
        const now = rules.pay.currentSalary;
        const fits =
          now.state === "answered" && now.value.currency === topic.currency && now.value.period === topic.period;
        return fits ? { kind: "number", value: now.value.amount } : "gap";
      }
      const place =
        topic.mode === "remote"
          ? ({ kind: "remote", openTo: { kind: "not_stated" } } as const)
          : topic.country.state === "answered"
            ? ({ kind: "in_person", mode: topic.mode, country: topic.country.value, city: "" } as const)
            : ({ kind: "unclear" } as const);
      const found = pickPayFloor(
        rules.pay.floors,
        { kind: "stated", currency: topic.currency, period: topic.period, upTo: 0 },
        place,
      );
      return found.kind === "floor" ? { kind: "number", value: found.floor.ask } : "gap";
    }
    case "skill_years": {
      const skill = findSkill(facts.skills.items, topic.skill);
      return skill?.years.state === "answered" ? { kind: "years", value: skill.years.value } : "gap";
    }
    case "total_years":
      return fromKnown(facts.skills.totalYears, (value) => ({ kind: "years", value }));
    case "work_rights":
      if (facts.reviewed.workRights.state !== "confirmed" && !facts.workRights.authorisedIn.length) return "gap";
      return { kind: "yes_no", yes: facts.workRights.authorisedIn.includes(topic.country) };
    case "sponsorship": {
      if (facts.reviewed.workRights.state !== "confirmed" && !facts.workRights.authorisedIn.length) return "gap";
      if (facts.workRights.authorisedIn.includes(topic.country)) return { kind: "yes_no", yes: false };
      const answer = facts.workRights.sponsorshipAnswer;
      return answer === "ask_each_time" ? "ask" : { kind: "yes_no", yes: answer === "yes_where_not_authorised" };
    }
    case "start_date": {
      const noticeAsked = /notice/i.test(question);
      return fromKnown(facts.availability.start, (start): Fact => {
        if (start.kind === "immediately")
          return { kind: "start", days: 0, date: null, text: "Immediately", noticeAsked };
        if (start.kind === "after_notice")
          return {
            kind: "start",
            days: start.noticeDays,
            date: null,
            text: `${start.noticeDays} days notice`,
            noticeAsked,
          };
        const days = Math.max(0, Math.ceil((Date.parse(start.date) - Date.parse(now.slice(0, 10))) / DAY_MS));
        return { kind: "start", days, date: start.date, text: start.date, noticeAsked };
      });
    }
    case "contact":
      return contactFact(question, facts.identity);
  }
}

/** The topic the caller sent, else the one the question reads as; a typed fact that needs a currency, skill or country cannot be guessed. */
function topicOf(input: ToolInput<"find_answer">): QuestionTopic | { needs: TypedFactTopic } {
  if (input.topic) return input.topic;
  const typed = typedFactTopic(input.question);
  if (typed.kind === "none") return { kind: "other" };
  const topic = typed.topic;
  return topic === "total_years" || topic === "start_date" || topic === "contact" ? { kind: topic } : { needs: topic };
}

const asksYesOrNo = ({ fieldKind, options }: ToolInput<"find_answer">) =>
  fieldKind === "yes_no" ||
  (fieldKind === "single_choice" &&
    ["yes", "no"].every((word) => options.some((option) => normaliseForMatch(option) === word)));

export function findAnswer(db: Database, input: ToolInput<"find_answer">): ToolOutcome<"find_answer"> {
  if (asksForSignature(input.question)) return { result: { kind: "answer", lookup: { kind: "none" } } };
  const topic = topicOf(input);
  if ("needs" in topic)
    return {
      error: {
        code: "typed_fact_question",
        message: "This question asks for a typed profile fact. Call find_answer again with `topic` set.",
        topic: topic.needs,
      },
    };
  const now = db.now();
  return db.read((r) => {
    const answer = (lookup: AnswerLookup) => ({ result: { kind: "answer" as const, lookup } });
    if (topic.kind !== "other") {
      const rules = readRules(r);
      const facts = readProfile(r).facts;
      const fact = typedFact(topic, facts, rules.state === "set" ? rules.rules : null, input.question, now);
      if (fact === "gap") {
        const known = skillNames(r);
        const unmatched = topic.kind === "skill_years" && known.length && !findSkill(facts.skills.items, topic.skill);
        return answer({
          kind: "profile_gap",
          topic: topic.kind,
          section: HOME[topic.kind],
          ...(unmatched && { knownSkills: known }),
        });
      }
      if (fact === "ask") return answer({ kind: "none" });
      const meets = fact.kind === "years" && asksYesOrNo(input) ? meetsYearsAsked(fact.value, input.question) : null;
      const filled = asField(meets === null ? fact : { kind: "yes_no", yes: meets }, input.fieldKind, input.options);
      if (filled.kind === "several")
        return answer({ kind: "option_candidates", topic: topic.kind, options: filled.options });
      return answer(
        filled.kind === "answer" ? { kind: "from_profile", topic: topic.kind, answer: filled.answer } : filled,
      );
    }
    const bank = listAnswers(r);
    const exact = findExactAnswer(bank, input.question, input.fieldKind, input.options);
    if (exact.kind === "exact") return answer(exact);
    const skills = skillNames(r);
    const untyped = typedFactTopic(input.question).kind === "none";
    const candidates = answerCandidates(bank, input.question, bank.length)
      .map((c) => ({
        ...c,
        reusable:
          untyped &&
          answerFitsField(c.answer.answer, input.fieldKind, input.options) &&
          mayBeSameQuestion(input.question, c.answer, skills),
      }))
      .sort((a, b) => Number(b.reusable) - Number(a.reusable))
      .slice(0, 5);
    const [first, ...rest] = candidates;
    return answer(first ? { kind: "candidates", candidates: [first, ...rest] } : { kind: "none" });
  });
}
