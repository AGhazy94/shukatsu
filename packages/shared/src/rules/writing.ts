import type { FieldLimit, TextCheck, TextKind, WritingHit, WritingRuleId } from "../domain.js";

/** A body is under 100 words; a title under 30 characters (owner's rule). */
export const BODY_MAX_WORDS = 99;
export const TITLE_MAX_CHARACTERS = 29;

const COUNTS_AS_WORD = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

/** Words split on whitespace, a dash or bullet alone not counted; characters as `maxlength` counts them (UTF-16 units, a line break is one). */
export function countText(text: string): { words: number; characters: number } {
  return {
    words: text.split(/\s+/).filter((token) => COUNTS_AS_WORD.test(token)).length,
    characters: text.replace(/\r\n/g, "\n").length,
  };
}

type WritingRule = {
  /** What to do instead; returned with every hit. */
  why: string;
  pattern: RegExp;
  /** Text the rule must flag, and text it must leave alone. */
  fail: string;
  pass: string;
};

const START = "(?<![\\p{L}\\p{N}])";
const END = "(?![\\p{L}\\p{N}])";

/** Whole-word alternatives, any case; a space in an entry matches any whitespace, an apostrophe either kind. */
const words = (...entries: string[]) =>
  new RegExp(`${START}(?:${entries.map((e) => e.replace(/ /g, "\\s+").replace(/'/g, "['’]")).join("|")})${END}`, "giu");

/** Shukatsu's own patterns that make a job letter or answer read as generated, checked by check_text. */
export const WRITING_RULES: Record<WritingRuleId, WritingRule> = {
  ai_vocabulary: {
    why: "A word generated text leans on. Say the plain thing it stands for.",
    pattern: words(
      "delv(?:e|es|ed|ing)",
      "tapestr(?:y|ies)",
      "testament",
      "multifaceted",
      "pivotal",
      "paramount",
      "realms?",
      "vibrant",
      "bustling",
      "intricate",
      "meticulous(?:ly)?",
      "seamless(?:ly)?",
      "synerg(?:y|ies)",
      "holistic",
      "crucial",
      "invaluable",
      "robust",
    ),
    fail: "I delved into the logs to find the leak.",
    pass: "I read the logs and found the leak.",
  },
  inflated_verb: {
    why: "Use the plain verb: use, build, lead, show, help.",
    pattern: words(
      "leverag(?:e|es|ed|ing)",
      "utili[sz](?:e|es|ed|ing)",
      "foster(?:s|ed|ing)?",
      "embark(?:s|ed|ing)?",
      "elevat(?:e|es|ed|ing)",
      "empower(?:s|ed|ing)?",
      "spearhead(?:s|ed|ing)?",
      "showcas(?:e|es|ed|ing)",
      "underscor(?:e|es|ed|ing)",
    ),
    fail: "I leveraged Redis to cut response times.",
    pass: "I used Redis to cut response times.",
  },
  stock_trait: {
    why: "A trait every letter claims. Show it with a fact instead.",
    pattern: words(
      "passionate",
      "results[- ]driven",
      "detail[- ]oriented",
      "self[- ]starter",
      "team player",
      "go[- ]getter",
      "proven track record",
      "hit the ground running",
      "think outside the box",
      "wear many hats",
      "fast[- ]paced",
      "thrive in",
    ),
    fail: "I am a passionate, detail-oriented engineer.",
    pass: "I have shipped payment code for six years.",
  },
  letter_opener: {
    why: "A stock opening line. Start with why this company, or what you did.",
    pattern: words(
      "I am writing to",
      "I'm writing to",
      "I (?:am|'m) (?:excited|thrilled|delighted|eager) to (?:apply|submit|express)",
      "I came across (?:your|the|this) (?:posting|opening|job|role|position|vacancy|advert)",
      "I hope this (?:message|email|letter|note) finds you well",
      "please accept (?:this letter|my application)",
    ),
    fail: "I am writing to express my interest in the role.",
    pass: "Your team runs the payments API I used at Delta.",
  },
  letter_closer: {
    why: "A stock closing line. End with a fact: when you can start, or what you would do first.",
    pattern: words(
      "I look forward to (?:hearing|the opportunity|discussing|speaking|meeting)",
      "thank you for (?:your )?(?:time and )?consideration",
      "thank you for considering",
      "I would welcome the (?:opportunity|chance)",
      "(?:do not|don't) hesitate to",
      "feel free to (?:reach out|contact)",
    ),
    fail: "I look forward to hearing from you.",
    pass: "I can start in March.",
  },
  self_praise: {
    why: "A claim the reader cannot check. Give the result that would make them think it.",
    pattern: words(
      "perfect fit",
      "ideal candidate",
      "unique blend",
      "valuable asset",
      "(?:great|strong|excellent) fit",
      "I (?:am|'m) confident (?:that )?(?:I|my)",
      "I (?:am|'m) uniquely",
    ),
    fail: "I am confident I would be a valuable asset to your team.",
    pass: "I cut checkout errors by a third at Delta.",
  },
  filler: {
    why: "Filler that adds no fact. Cut it.",
    pattern: words(
      "it is worth noting",
      "it's worth noting",
      "it is important to note",
      "needless to say",
      "at the end of the day",
      "in order to",
      "the fact that",
      "when it comes to",
    ),
    fail: "I moved the jobs to a queue in order to stop timeouts.",
    pass: "I moved the jobs to a queue to stop timeouts.",
  },
  sweeping_opener: {
    why: "A sweeping opening about the world. Open with the job or with what you did.",
    pattern: words(
      "in today's (?:fast|rapidly|ever|digital|competitive|modern)[\\p{L}-]*",
      "in the (?:ever[- ]evolving|ever[- ]changing|rapidly (?:evolving|changing)|fast[- ]moving) (?:world|landscape|field|industry)",
      "in an era (?:of|where)",
      "ever[- ]evolving landscape",
    ),
    fail: "In today's fast-moving world, teams need reliable data.",
    pass: "Your data team ships a release every week.",
  },
  not_just_but: {
    why: "A 'not just X, but Y' turn. State the point once.",
    pattern: new RegExp(
      `${START}(?:not|isn't|is not) (?:just|only|merely|simply)${END}[^.!?\\n]{1,80}?${START}but${END}`,
      "giu",
    ),
    fail: "This is not just a job, but a chance to grow.",
    pass: "I want to build payment systems.",
  },
  copula_dodge: {
    why: "Say 'is' or 'has'.",
    pattern: words("serves as", "stands as", "boasts?"),
    fail: "The service boasts a 99.9% uptime.",
    pass: "The service has 99.9% uptime.",
  },
  transition_opener: {
    why: "A signpost word at the start of a sentence. Join the sentences or drop the word.",
    pattern: new RegExp(
      `(?<=^|[.!?]\\s+|\\n\\s*)(?:moreover|furthermore|additionally|in conclusion|ultimately|notably|importantly)${END}`,
      "giu",
    ),
    fail: "I led the move. Moreover, I trained the team.",
    pass: "I led the move and trained the team.",
  },
  long_dash: {
    why: "A long dash used as a connector. Use a full stop or a comma.",
    pattern: /—|--|(?<=\p{L})\s+–\s+(?=\p{L})/gu,
    fail: "I fixed the build — and the tests.",
    pass: "I fixed the build and the tests.",
  },
  chatbot_phrase: {
    why: "A chat assistant's line. It does not belong in a letter.",
    pattern: words(
      "I hope this helps",
      "great question",
      "as an AI",
      "as of my last (?:update|knowledge)",
      "let me know if",
      "happy to help",
    ),
    fail: "I hope this helps with your decision.",
    pass: "My notice period is two weeks.",
  },
  empty_ing_tail: {
    why: "A trailing '-ing' phrase that adds no fact. Give the result as its own sentence.",
    pattern: new RegExp(
      `(?<=,\\s*)(?:ensuring|highlighting|showcasing|underscoring|reflecting|demonstrating|fostering|solidifying|cementing)${END}`,
      "giu",
    ),
    fail: "I wrote the tests, ensuring quality across the board.",
    pass: "I wrote the tests, and billing bugs fell by half.",
  },
  vague_source: {
    why: "A source with no name. Name it or cut the claim.",
    pattern: words(
      "experts (?:say|believe|agree|suggest)",
      "studies (?:show|suggest)",
      "research (?:shows|suggests)",
      "many (?:believe|agree)",
      "it is widely (?:known|believed|accepted)",
    ),
    fail: "Studies show that code review cuts bugs.",
    pass: "Code review caught 30 bugs on my team last year.",
  },
  stacked_hedge: {
    why: "Two hedges in a row. Keep one, or give the number.",
    pattern: words("(?:could|may|might|can) (?:potentially|possibly)"),
    fail: "This could potentially save time.",
    pass: "This saved two hours a week.",
  },
  exclamation: {
    why: "An exclamation mark reads as forced enthusiasm in a letter. Use a full stop.",
    pattern: /!/gu,
    fail: "I would love to join your team!",
    pass: "I would like to join your team.",
  },
  emoji: {
    why: "No emoji in a letter or an answer.",
    pattern: /\p{Extended_Pictographic}/gu,
    fail: "Shipped the release 🚀",
    pass: "Shipped the release.",
  },
  figurative: {
    why: "A figure of speech where a literal phrase exists. Say what happened.",
    pattern: words(
      "my journey",
      "journey (?:of|into|in)",
      "a beacon",
      "north star",
      "unlock(?:s|ed|ing)? (?:the |my |your |their |its )?(?:full )?potential",
      "game[- ]changer",
      "deep dive",
      "dive (?:into|deep)",
    ),
    fail: "My journey in tech began in 2015.",
    pass: "I started writing code in 2015.",
  },
  arabic_filler: {
    why: "عبارة جاهزة تتكرر في النصوص المولدة. اكتب الحقيقة مباشرة.",
    pattern: words(
      "[وف]?لا يخفى على أحد",
      "[وف]?تجدر الإشارة",
      "[وف]?في عالم اليوم",
      "[وف]?في ظل التطورات?",
      "[وف]?بكل شغف",
      "[وف]?شغوفة?",
    ),
    fail: "لا يخفى على أحد أن البيانات مهمة.",
    pass: "نقلت قاعدة البيانات إلى خادم جديد.",
  },
};

const RULE_ENTRIES = Object.entries(WRITING_RULES) as [WritingRuleId, WritingRule][];

/** Every place a rule matches, in text order. */
function findHits(text: string): WritingHit[] {
  const hits: WritingHit[] = [];
  for (const [rule, { pattern, why }] of RULE_ENTRIES)
    for (const match of text.matchAll(new RegExp(pattern.source, pattern.flags)))
      hits.push({ rule, start: match.index, end: match.index + match[0].length, text: match[0], why });
  return hits.sort((a, b) => a.start - b.start || a.end - b.end);
}

const lower = (own: number | null, field: number | null) =>
  own === null ? field : field === null ? own : Math.min(own, field);

/** Counts a text and checks it against its limits and the rules table; the lowest limit wins: Shukatsu's, the field's, or for a letter the user's `maxLetterWords`. */
export function checkText({
  text,
  kind,
  limit,
  maxLetterWords,
}: {
  text: string;
  kind: TextKind;
  limit: FieldLimit;
  maxLetterWords?: number;
}): TextCheck {
  const { words: wordCount, characters } = countText(text);
  const maxWords = lower(
    lower(kind === "body" ? BODY_MAX_WORDS : null, maxLetterWords ?? null),
    limit.kind === "words" ? limit.max : null,
  );
  const maxCharacters = lower(
    kind === "title" ? TITLE_MAX_CHARACTERS : null,
    limit.kind === "characters" ? limit.max : null,
  );
  const overBy = {
    words: maxWords === null ? 0 : Math.max(0, wordCount - maxWords),
    characters: maxCharacters === null ? 0 : Math.max(0, characters - maxCharacters),
  };
  const hits = findHits(text);
  return {
    passes: hits.length === 0 && overBy.words === 0 && overBy.characters === 0,
    words: wordCount,
    characters,
    maxWords,
    maxCharacters,
    overBy,
    hits,
    oneWord: kind === "body" || wordCount <= 1,
  };
}
