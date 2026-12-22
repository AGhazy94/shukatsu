import type { WarningSign } from "../domain.js";
import { sentences } from "./text.js";

const AI_INTERVIEW =
  /\bAI[- ](?:interviewer|avatar interview|(?:led|driven|powered|based|conducted|assisted)[- ](?:\w+ )?interview|(?:voice|video|screening) interview|interview\b)|\binterview(?:ed)? (?:with|by|conducted by|led by) (?:an? |the |our )?(?:AI|virtual|automated|bot)\b|مقابل[ةه] (?:مع |عبر )?(?:ال)?ذكاء (?:ال)?اصطناعي/i;
const MODEL = String.raw`(?:AI|LLMs?|language|machine[- ]learning|generative|foundation|frontier)(?:[- ]\w+)?[- ](?:models?|systems?|agents?|assistants?|outputs?|responses?)|AI|LLMs?`;
const TRAINING = new RegExp(
  String.raw`\b(?:train|training|teach|teaching|improve|improving|build and test|test|testing|evaluate|evaluating|rate|rating|rank|ranking|review|reviewing|label|labell?ing|annotate|annotating) (?:\w+[- ]){0,3}?(?:${MODEL})\b|\b(?:data (?:annotation|label+ing)|annotators?|RLHF|human feedback)\b`,
  "i",
);
// Real AI teams train and evaluate models too; paid piecework talks about experts, tasks and hours.
const PIECEWORK =
  /\b(?:(?:approved|domain|subject[- ]matter|other|human|vetted) experts?|experts? (?:solve|review|begin|complete)|contributors?|annotators?|raters?|per (?:task|hour|approved)|paid (?:hourly|per)|\d+\+? hours (?:per|a) week|project platform|begin tasks|tasks? (?:are|is) (?:available|assigned)|flexible (?:hours|schedule))\b/i;

/** Wording that says a listing may be paid AI-training work, or a way to collect interviews and CVs, rather than a job: each with the sentence that says it. It cannot tell which one it is, and a real employer can use an AI interviewer. */
export function warningSigns(text: string): WarningSign[] {
  const lines = sentences(text);
  const quote = (pattern: RegExp) => lines.find((line) => pattern.test(line))?.slice(0, 300);
  const interview = quote(AI_INTERVIEW);
  const training = PIECEWORK.test(text) ? quote(TRAINING) : undefined;
  return [
    ...(interview ? [{ kind: "ai_interview" as const, quote: interview }] : []),
    ...(training ? [{ kind: "ai_training_work" as const, quote: training }] : []),
  ];
}
