import type { FieldLimit, TextCheck, TextKind, WritingRuleId } from "@shukatsu/shared/domain";
import { checkText } from "@shukatsu/shared/rules/writing";
import { Fragment } from "react";
import { cn } from "@/utils/cn";
import { Bdi } from "./bdi";
import { SealMark } from "./seal-mark";

const RULE_NAMES: Record<WritingRuleId, string> = {
  ai_vocabulary: "Generated word",
  inflated_verb: "Inflated verb",
  stock_trait: "Stock trait",
  letter_opener: "Stock opening",
  letter_closer: "Stock closing",
  self_praise: "Unchecked praise",
  filler: "Filler",
  sweeping_opener: "Sweeping opening",
  not_just_but: "“Not just, but”",
  copula_dodge: "Dodged “is”",
  transition_opener: "Signpost word",
  long_dash: "Long dash",
  chatbot_phrase: "Chat assistant line",
  empty_ing_tail: "Empty “-ing” tail",
  vague_source: "Unnamed source",
  stacked_hedge: "Stacked hedge",
  exclamation: "Exclamation mark",
  emoji: "Emoji",
  figurative: "Figure of speech",
  arabic_filler: "Stock Arabic phrase",
};

/** check_text in the browser: the same shared rule the server refuses with. */
export const checkWriting = (text: string, kind: TextKind = "body", limit: FieldLimit = { kind: "none" }) =>
  checkText({ text, kind, limit });

function Count({ check }: { check: TextCheck }) {
  const over = check.overBy.words > 0 || check.overBy.characters > 0;
  const marks = check.hits.length;
  return (
    <p role="status" aria-atomic className={cn("text-sm", over || marks ? "text-seal" : "text-muted-foreground")}>
      {(over || marks > 0) && <SealMark />}
      {check.maxWords !== null && (
        <span>
          <span className="font-mono">{check.words}</span> of <span className="font-mono">{check.maxWords}</span> words
        </span>
      )}
      {check.maxWords !== null && check.maxCharacters !== null && " · "}
      {check.maxCharacters !== null && (
        <span>
          <span className="font-mono">{check.characters}</span> of{" "}
          <span className="font-mono">{check.maxCharacters}</span> characters
        </span>
      )}
      {over && " · over the limit"}
      {marks > 0 && ` · ${marks} ${marks === 1 ? "phrase" : "phrases"} to rewrite`}
    </p>
  );
}

/** The text read back with each hit underlined and numbered, then each number's rule and what to do instead. */
function Marked({ text, check }: { text: string; check: TextCheck }) {
  const pieces: { start: number; text: string; mark: number | null }[] = [];
  let at = 0;
  check.hits.forEach((hit, i) => {
    if (hit.start < at) return;
    if (hit.start > at) pieces.push({ start: at, text: text.slice(at, hit.start), mark: null });
    pieces.push({ start: hit.start, text: text.slice(hit.start, hit.end), mark: i + 1 });
    at = hit.end;
  });
  if (at < text.length) pieces.push({ start: at, text: text.slice(at), mark: null });
  return (
    <div className="border-rule-strong grid gap-3 border-l pl-4">
      <p className="whitespace-pre-line" dir="auto">
        {pieces.map((piece) =>
          piece.mark === null ? (
            <Fragment key={piece.start}>{piece.text}</Fragment>
          ) : (
            <Fragment key={piece.start}>
              <span className="decoration-seal underline decoration-wavy decoration-1 underline-offset-[0.25em]">
                {piece.text}
              </span>
              <sup className="text-seal ml-0.5 font-mono text-xs">{piece.mark}</sup>
            </Fragment>
          ),
        )}
      </p>
      <ol className="grid gap-1.5 text-sm">
        {check.hits.map((hit, i) => (
          <li key={`${hit.rule}-${hit.start}`} className="grid grid-cols-[1.5rem_minmax(0,1fr)]">
            <span className="text-seal font-mono">{i + 1}</span>
            <span>
              <span className="font-semibold">{RULE_NAMES[hit.rule]}</span> “<Bdi>{hit.text}</Bdi>”.{" "}
              <span className="text-muted-foreground">{hit.why}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Counts against the limit and underlines each phrase Shukatsu's writing check flags, as the user types. */
export function WritingMarks({ id, text, check }: { id: string; text: string; check: TextCheck }) {
  return (
    <div id={id} className="grid gap-3">
      <Count check={check} />
      {check.hits.length > 0 && <Marked text={text} check={check} />}
    </div>
  );
}
