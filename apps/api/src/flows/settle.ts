import type { AppSettlement } from "@shukatsu/shared/api";
import type { Actor, ApplicationId, ApplicationRef, LocalPath, Stage, TextSent } from "@shukatsu/shared/domain";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import type { DataFolder } from "@/lib/data-folder";
import type { Database, Reader } from "@/lib/db/database";
import { refuseFailingTexts } from "@/lib/text-rules";
import { answeredSince } from "@/modules/answers/answers.service";
import {
  claimedSince,
  dropUnheldPdf,
  type Settlement,
  settle,
  storePagePdf,
} from "@/modules/applications/applications.service";
import { cvProblem } from "@/modules/cv/cv.service";
import { readRules } from "@/modules/profile/profile.service";

/** The writing rule that governs each kind of text sent. */
const WRITING_SETTING = { cover_letter: "coverLetters", essay_answer: "essayAnswers" } as const satisfies Record<
  TextSent["kind"],
  string
>;

const FILE_PROBLEMS = {
  not_found: "There is no file at this path.",
  not_readable: "Shukatsu cannot open this file.",
  not_a_pdf: "This file is not a PDF.",
  too_large: "This file is over 20 MB.",
} as const;

/** An AI that saved the user's answer forgets it had to ask, so an answer stored during the claim counts as their help. */
function withAskedQuestions(r: Reader, id: ApplicationId, s: Settlement): Settlement {
  if (s.kind !== "applied" || s.help?.includes("unknown_question")) return s;
  const since = claimedSince(r, id);
  if (!since || !answeredSince(r, s.formQuestions, since)) return s;
  return { ...s, help: [...(s.help ?? []), "unknown_question"] };
}

/** Runs `settle` in one write; a page PDF copied for it that no posting holds afterwards is removed again. */
function settleOnce(
  db: Database,
  folder: DataFolder,
  id: ApplicationId,
  settlement: Settlement,
  actor: Actor,
): ReturnType<typeof settle> {
  try {
    return db.write((w) => settle(w, id, withAskedQuestions(w, id, settlement), actor, db.now()));
  } finally {
    const file = settlement.kind === "applied" ? settlement.pdfFile : null;
    if (file) db.read((r) => dropUnheldPdf(r, folder.postings, file));
  }
}

/** confirm_application: `applied` only with the site's success marker and the CV sent, or released with why nothing went. */
export function confirmApplication(
  db: Database,
  folder: DataFolder,
  actor: Actor,
  input: ToolInput<"confirm_application">,
): ToolOutcome<"confirm_application"> {
  const { applicationId, outcome } = input;
  const current = db.read((r) => readRules(r));
  const writing = current.state === "set" ? current.rules.writing : null;
  if (outcome.kind === "submitted" && writing) {
    const banned = outcome.textsSent.findIndex((t) => writing[WRITING_SETTING[t.kind]] === "never");
    const kind = outcome.textsSent[banned]?.kind;
    if (kind)
      return {
        error: {
          code: "writing_not_allowed",
          message: `The user's rules.writing.${WRITING_SETTING[kind]} is never, so the AI may not write this text and nothing was saved. If the user wrote it, leave it out of textsSent and add own_words_essay to help.`,
          field: `textsSent[${banned}]`,
          rule: `writing.${WRITING_SETTING[kind]}`,
        },
      };
  }
  const refused = refuseFailingTexts(
    outcome.kind === "submitted"
      ? outcome.textsSent.map((t, i) => ({
          field: `textsSent[${i}]`,
          text: t.text,
          limit: t.limit,
          maxLetterWords: t.kind === "cover_letter" ? writing?.maxLetterWords : undefined,
        }))
      : [{ field: "note", text: outcome.note }],
  );
  if (refused) return refused;
  let settlement: Settlement;
  if (outcome.kind === "submitted") {
    const problem = db.read((r) => cvProblem(r, outcome.cvSent));
    if (problem)
      return {
        error: {
          code: "cv_not_usable",
          message: problem === "unknown" ? "No CV has this id." : "This CV was never approved by the user in the app.",
          cvSent: outcome.cvSent,
          problem,
        },
      };
    let pdfFile: string | null = null;
    if (outcome.pagePdf.kind === "file") {
      const stored = storePagePdf(folder.postings, outcome.pagePdf.path);
      if ("problem" in stored)
        return {
          error: {
            code: "file_problem",
            message: FILE_PROBLEMS[stored.problem],
            path: outcome.pagePdf.path as LocalPath,
            problem: stored.problem,
          },
        };
      pdfFile = stored.file;
    }
    settlement = {
      kind: "applied",
      proof: { kind: "success_marker", text: outcome.successMarker },
      cv: outcome.cvSent,
      help: outcome.help,
      formQuestions: outcome.formQuestions,
      textsSent: outcome.textsSent.map(({ kind, question, text }) => ({ kind, question, text })),
      pdfFile,
    };
  } else settlement = { kind: "not_submitted", reason: outcome.reason, note: outcome.note, help: outcome.help };

  const settled = settleOnce(db, folder, applicationId, settlement, actor);
  if (settled.kind === "not_found")
    return {
      error: { code: "not_found", message: "No application has this id.", what: "application", id: applicationId },
    };
  if (settled.kind === "not_submitting")
    return {
      error: {
        code: "not_submitting",
        message: `This application is ${settled.stage}, not waiting to be settled.`,
        applicationId,
        stage: settled.stage,
      },
    };
  return {
    result: { kind: outcome.kind === "submitted" ? "applied" : "released", application: settled.application },
  };
}

/** The user settles an unconfirmed claim in the app: "it went" is recorded as their word, not a success marker. */
export function settleFromApp(
  db: Database,
  folder: DataFolder,
  id: ApplicationId,
  outcome: AppSettlement,
): { kind: "settled"; application: ApplicationRef } | { kind: "not_found" } | { kind: "not_submitting"; stage: Stage } {
  const settlement: Settlement =
    outcome.kind === "sent"
      ? {
          kind: "applied",
          proof: { kind: "user_said" },
          cv: { kind: "keep" },
          help: null,
          formQuestions: [],
          textsSent: [],
          pdfFile: null,
        }
      : { kind: "not_submitted", reason: outcome.reason, note: outcome.note, help: null };
  return settleOnce(db, folder, id, settlement, "user");
}
