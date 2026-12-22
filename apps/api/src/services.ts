import type { AppSettlement } from "@shukatsu/shared/api";
import type { Actor, AnswerId, ApplicationId, CvVariantId, SiteId } from "@shukatsu/shared/domain";
import { playbooks } from "@shukatsu/shared/playbooks";
import { typedFactTopic } from "@shukatsu/shared/rules/answers";
import { classifyDuplicate, savedRowsFor } from "@shukatsu/shared/rules/claim";
import { personStem } from "@shukatsu/shared/rules/cv";
import { canMoveStage } from "@shukatsu/shared/rules/profile";
import { checkTitles } from "@shukatsu/shared/rules/title-check";
import { checkText } from "@shukatsu/shared/rules/writing";
import type { ToolHandlers, ToolName, ToolOk, ToolOutcome } from "@shukatsu/shared/tools";
import { claimApplication } from "@/flows/claim";
import { decideLead } from "@/flows/decide-lead";
import { findAnswer } from "@/flows/find-answer";
import { makeCv } from "@/flows/make-cv";
import { getProfile, saveProfile } from "@/flows/profile";
import { finishRound, finishSite, listRounds, skipJob, startRound } from "@/flows/round";
import { saveRules } from "@/flows/save-rules";
import { confirmApplication, settleFromApp } from "@/flows/settle";
import type { DataFolder } from "@/lib/data-folder";
import { type Database, DatabaseError } from "@/lib/db/database";
import { refuseFailingTexts } from "@/lib/text-rules";
import {
  deleteAnswer,
  findAnswerById,
  findSameQuestion,
  insertAnswer,
  listAnswers,
  replaceAnswer,
} from "@/modules/answers/answers.service";
import {
  type ApplicationQuery,
  addPosting,
  changeStage,
  dropStalePdfs,
  dropUnheldPdf,
  existingFor,
  identify,
  insertApplication,
  keptFirst,
  listApplications,
  readDetail,
  ref,
  sameJob,
  sentJobs,
  sentTitles,
  storePagePdf,
} from "@/modules/applications/applications.service";
import { clearStoredFiles, countStored, exportData, folderBytes, importData } from "@/modules/backup/backup.service";
import { approveCvVariant, cvVariantPath, nameKeptResumes, readCv, readCvBytes } from "@/modules/cv/cv.service";
import { type ChromeLookup, chromeCandidates, findChrome } from "@/modules/cv/render-pdf";
import { refreshLeads, watchCompany } from "@/modules/leads/leads.service";
import { rankingProfile } from "@/modules/leads/ranking-profile";
import type { Fetch } from "@/modules/leads/sources/common";
import { hasStarted, listRulesVersions, readProfile, readRules } from "@/modules/profile/profile.service";
import { latestClaim } from "@/modules/screenings/screenings.service";
import {
  approveGuide,
  ensureBuiltinSites,
  getSiteGuide,
  guideVersion,
  jobIdRules,
  latestGuide,
  listSites,
  saveSiteGuide,
  setSiteEnabled,
} from "@/modules/sites/sites.service";

/** The tools served so far; the rest of `tools.ts` arrives with its milestone. */
export const SERVED_TOOLS = [
  "get_playbook",
  "open_app",
  "get_profile",
  "save_profile",
  "save_rules",
  "check_titles",
  "read_cv",
  "make_cv",
  "find_answer",
  "save_answer",
  "already_applied",
  "claim_application",
  "confirm_application",
  "save_job",
  "update_stage",
  "save_posting",
  "get_application",
  "get_site_guide",
  "save_site_guide",
  "start_round",
  "finish_site",
  "finish_round",
  "skip_job",
  "check_text",
  "find_jobs",
  "decide_job_match",
  "watch_company",
] as const satisfies readonly ToolName[];

export type ServedToolName = (typeof SERVED_TOOLS)[number];
export type ServedHandlers = Pick<ToolHandlers, ServedToolName>;

/** Tools only the AI calls: opening the app, a file by path (the app uploads instead), and the round and its gate. */
const AI_ONLY = new Set<ServedToolName>([
  "open_app",
  "read_cv",
  "claim_application",
  "confirm_application",
  "save_site_guide",
  "start_round",
  "finish_site",
  "finish_round",
  "skip_job",
]);

/** The tools the web app may call; the app settles a claim and approves a guide through its own routes. */
export const WEB_TOOLS = SERVED_TOOLS.filter((name) => !AI_ONLY.has(name));

export type ServiceDeps = {
  db: Database;
  folder: DataFolder;
  fetch: Fetch;
  /** Starts or finds the web server and opens the browser; the web door lives above the services. */
  openApp: ToolHandlers["open_app"];
  /** Where Chrome is for make_cv; tests pass one that finds none. */
  chrome?: () => ChromeLookup;
};

/** A résumé file's label from its file name: "Mona Ali CV.pdf" is "Mona Ali CV". */
const resumeLabel = (name: string) => {
  const label = name.replace(/\.pdf$/i, "").trim();
  return label.slice(0, 60) || "CV";
};

/** A database failure as the tool error every database tool may return; anything else is rethrown. */
function databaseError(error: unknown) {
  // A damaged file has no tool error of its own: its message tells the AI what the user can do.
  if (!(error instanceof DatabaseError) || error.failure.kind === "not_a_backup" || error.failure.kind === "damaged")
    throw error;
  const failure = error.failure;
  if (failure.kind === "busy")
    return {
      error: { code: "database_busy", message: "Another Shukatsu window is saving. Try again in a moment." },
    } as const;
  return {
    error: {
      code: "update_required",
      message: "Your Shukatsu data was saved by a newer version. Update Shukatsu, then try again.",
      fileSchemaVersion: failure.fileVersion,
      serverSchemaVersion: failure.codeVersion,
    },
  } as const;
}

/** Runs a database tool and turns a busy or too-new file into its tool error. */
async function guarded<N extends ServedToolName>(
  run: () => ToolOutcome<N> | Promise<ToolOutcome<N>>,
): Promise<ToolOutcome<N>> {
  try {
    return await run();
  } catch (error) {
    return databaseError(error) as ToolOutcome<N>;
  }
}

/** Puts the built-in sites into a new, wiped or imported database; a file this code cannot write is left alone. */
function seedBuiltinSites(db: Database) {
  try {
    db.write((w) => ensureBuiltinSites(w, db.now()));
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error;
  }
}

/** Renames résumés L4 kept under their hash; a file this code cannot write is left alone. */
function nameResumes(db: Database, folder: DataFolder) {
  try {
    nameKeptResumes(
      db,
      folder.resumes,
      db.read((r) => personStem(readProfile(r).facts.identity)),
    );
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error;
  }
}

/** Removes page PDFs a killed process left behind; a file this code cannot write is left alone. */
function sweepPagePdfs(db: Database, folder: DataFolder) {
  try {
    db.read((r) => dropStalePdfs(r, folder.postings, Date.now()));
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error;
  }
}

export function createServices({
  db,
  folder,
  fetch: fetchImpl,
  openApp,
  chrome = () => findChrome(chromeCandidates()),
}: ServiceDeps) {
  seedBuiltinSites(db);
  nameResumes(db, folder);
  sweepPagePdfs(db, folder);
  const person = () => db.read((r) => personStem(readProfile(r).facts.identity));
  /** `client` names the MCP client (its clientInfo name) once the session has started; rounds record it. */
  const as = (actor: Actor, session: { client: () => string } = { client: () => "" }): ServedHandlers => ({
    open_app: openApp,

    get_playbook: async ({ name }) => {
      const text =
        name === "round" || name === "setup"
          ? playbooks[name]
          : `The ${name} playbook arrives in a later Shukatsu version. Tell the user it is not available yet.`;
      return { result: { kind: "playbook", name, text } };
    },

    get_profile: (input) => guarded(() => getProfile(db, folder, input)),

    save_profile: (input) => guarded(() => saveProfile(db, input)),

    save_rules: (input) => guarded(() => saveRules(db, actor, input)),

    check_titles: ({ titles }) =>
      guarded(() => {
        const past = db.read((r) => sentTitles(r));
        if (!past.length) return { result: { kind: "no_past_applications" } };
        return { result: { kind: "compared", ...checkTitles(titles, past) } };
      }),

    read_cv: (input) => guarded(() => readCv(db, folder.resumes, input, person())),

    make_cv: (input) => guarded(() => makeCv(db, folder.cvs, chrome, input)),

    find_answer: (input) => guarded(() => findAnswer(db, input)),

    save_answer: (input) =>
      guarded(() => {
        const answer = input.answer;
        const refused =
          answer.kind === "short_text" || answer.kind === "long_text"
            ? refuseFailingTexts([{ field: "answer", text: answer.text }])
            : null;
        if (refused) return refused;
        return db.write((w) => {
          const typed = typedFactTopic(input.question);
          if (typed.kind === "typed")
            return {
              error: {
                code: "typed_fact_question",
                message: "This question asks for a typed profile fact; save it with save_profile or save_rules.",
                topic: typed.topic,
              },
            };
          const now = db.now();
          const same = findSameQuestion(w, input.question, input.answer);
          if (input.onExisting.kind === "fail") {
            if (same)
              return {
                error: { code: "already_saved", message: "This question already has a saved answer.", existing: same },
              };
            return {
              result: { kind: "saved", answer: insertAnswer(w, input.question, input.answer, now), replaced: false },
            };
          }
          const target = findAnswerById(w, input.onExisting.answerId);
          if (!target)
            return {
              error: {
                code: "not_found",
                message: "No saved answer has this id.",
                what: "answer",
                id: input.onExisting.answerId,
              },
            };
          if (same && same.id !== target.id)
            return {
              error: { code: "already_saved", message: "Another saved answer holds this question.", existing: same },
            };
          return {
            result: {
              kind: "saved",
              answer: replaceAnswer(w, target.id, input.question, input.answer, now),
              replaced: true,
            },
          };
        });
      }),

    already_applied: ({ jobs }) =>
      guarded(() =>
        db.read((r) => {
          const rules = jobIdRules(r);
          const results = jobs.map((job): ToolOk<"already_applied">["jobs"][number] => {
            const identity = identify(rules, job);
            const existing = existingFor(r, identity);
            const verdict = classifyDuplicate(
              { keys: identity.keys, urlNorms: identity.urlNorms, employer: job.employer, title: job.title },
              existing,
            );
            if (verdict.kind === "same_job")
              return { found: "same_job" as const, matchedBy: verdict.matchedBy, existing: verdict.existing };
            if (verdict.kind === "possible")
              return { found: "possible_duplicate" as const, existing: verdict.existing };
            const [saved] = keptFirst(r, savedRowsFor(identity, existing));
            if (saved) return { found: "saved_not_applied" as const, application: ref(r, saved) as never };
            if (verdict.kind === "same_company_other_role")
              return { found: "same_company_other_role" as const, existing: verdict.existing };
            return { found: "nothing" as const };
          });
          return { result: { kind: "checked", jobs: results } };
        }),
      ),

    save_job: (input) =>
      guarded(() =>
        db.write((w) => {
          const identity = identify(jobIdRules(w), input.job);
          const recorded = sameJob(existingFor(w, identity), identity);
          if (recorded)
            return {
              result: {
                kind: "already_recorded",
                matchedBy: recorded.matchedBy,
                application: ref(w, recorded.application.id) as never,
              },
            };
          const application = insertApplication(w, { ...input, identity, actor, now: db.now() });
          return { result: { kind: "saved", application } };
        }),
      ),

    update_stage: (input) =>
      guarded(() => {
        const refused = refuseFailingTexts([{ field: "note", text: input.note }]);
        if (refused) return refused;
        return db.write((w) => {
          const current = ref(w, input.applicationId);
          if (!current)
            return {
              error: {
                code: "not_found",
                message: "No application has this id.",
                what: "application",
                id: input.applicationId,
              },
            };
          if (current.revision !== input.baseRevision)
            return {
              error: {
                code: "stale_revision",
                message: "The application changed since you read it. Read it again.",
                current: current.revision,
              },
            };
          if (input.change.kind === "stage") {
            const to = input.change.stage;
            // A claim is settled by confirm_application or in the app, never here.
            if (current.stage === "submitting" || !canMoveStage(current.stage, to))
              return {
                error: {
                  code: "illegal_stage_change",
                  message: `An application cannot move from ${current.stage} to ${to}.`,
                  from: current.stage,
                  to,
                },
              };
          }
          const application = changeStage(w, {
            id: input.applicationId,
            stage: input.change.kind === "stage" ? { kind: "move", to: input.change.stage } : { kind: "keep" },
            deadline: input.deadline,
            note: input.note,
            actor,
            now: db.now(),
          });
          return { result: { kind: "updated", application } };
        });
      }),

    get_application: ({ applicationId }) =>
      guarded(() =>
        db.read((r) => {
          const detail = readDetail(r, applicationId, folder.postings);
          if (!detail)
            return {
              error: {
                code: "not_found",
                message: "No application has this id.",
                what: "application",
                id: applicationId,
              },
            };
          return {
            result: { kind: "application", application: { ...detail, screening: latestClaim(r, applicationId) } },
          };
        }),
      ),

    claim_application: (input) => guarded(() => claimApplication(db, folder, actor, input)),

    confirm_application: (input) => guarded(() => confirmApplication(db, folder, actor, input)),

    save_posting: (input) =>
      guarded(() => {
        let pdfFile: string | null = null;
        if (input.pagePdf.kind === "file") {
          const stored = storePagePdf(folder.postings, input.pagePdf.path);
          if ("problem" in stored)
            return {
              error: {
                code: "file_problem",
                message: "The page PDF could not be read from this path.",
                path: input.pagePdf.path,
                problem: stored.problem,
              },
            };
          pdfFile = stored.file;
        }
        let saved: ReturnType<typeof addPosting>;
        try {
          saved = db.write((w) => addPosting(w, { ...input, pdfFile, now: db.now() }));
        } finally {
          const file = pdfFile;
          if (file) db.read((r) => dropUnheldPdf(r, folder.postings, file));
        }
        if (!saved)
          return {
            error: {
              code: "not_found",
              message: "No application has this id.",
              what: "application",
              id: input.applicationId,
            },
          };
        return { result: { kind: "saved", ...saved } };
      }),

    get_site_guide: (input) => guarded(() => db.read((r) => ({ result: getSiteGuide(r, input) }))),

    save_site_guide: (input) => guarded(() => db.write((w) => saveSiteGuide(w, input, db.now()))),

    start_round: (input) => guarded(() => startRound(db, input, session.client())),

    finish_site: (input) => guarded(() => finishSite(db, input)),

    finish_round: (input) => guarded(() => finishRound(db, input)),

    skip_job: (input) => guarded(() => skipJob(db, input)),

    check_text: ({ coverLetter, ...input }) =>
      guarded(() => {
        const current = coverLetter ? db.read((r) => readRules(r)) : null;
        const maxLetterWords = current?.state === "set" ? current.rules.writing.maxLetterWords : undefined;
        return { result: { kind: "checked", check: checkText({ ...input, maxLetterWords }) } };
      }),

    find_jobs: ({ limit }) =>
      guarded(async () => {
        const state = db.read((r) => ({ facts: readProfile(r).facts, rules: readRules(r), sent: sentJobs(r) }));
        if (state.rules.state !== "set")
          return {
            error: {
              code: "not_onboarded",
              message: "No rules are saved yet. Run onboarding first.",
              missing: ["targets", "avoid", "places", "pay", "writing", "applyMode"],
            },
          };
        const today = db.now().slice(0, 10) as never;
        const profile = rankingProfile(state.facts, state.rules.rules, state.sent, today);
        const { leads, feedsFailed } = await refreshLeads(db, profile, { fetch: fetchImpl, limit });
        return { result: { kind: "matches", leads, feedsFailed } };
      }),

    decide_job_match: (input) => guarded(() => decideLead(db, actor, input)),

    watch_company: (input) =>
      guarded(() => db.write((w) => ({ result: { kind: "watching", company: watchCompany(w, input, db.now()) } }))),
  });
  /** Web-only work: the tracker list, first-run state, the data folder, export, import and delete everything. */
  const web = {
    root: folder.root,
    today: () => db.now().slice(0, 10),
    status: () => db.read((r) => ({ firstRun: !hasStarted(r) })),
    applications: (query: ApplicationQuery) => db.read((r) => listApplications(r, query)),
    dataFolder: () => ({ ...db.read((r) => countStored(r)), bytes: folderBytes(folder.root) }),
    exportTo: (file: string) => exportData(db, folder, file),
    /** Replaces the live database with `file` through the backup API, then writes its files back; other processes see the result. */
    importFrom: async (file: string) => {
      await importData(db, folder, file);
      folder.secureFiles();
      seedBuiltinSites(db);
      nameResumes(db, folder);
      return { applications: db.read((r) => countStored(r).applications) };
    },
    deleteEverything: () => {
      db.wipe();
      clearStoredFiles(folder);
      seedBuiltinSites(db);
    },
    /** A CV picked in the browser: read, and kept as the default résumé file under its own name. */
    readCvUpload: (bytes: Uint8Array, originalName: string) =>
      readCvBytes(db, folder.resumes, {
        bytes,
        originalName,
        keep: { kind: "as_resume_file", label: resumeLabel(originalName), makeDefault: true },
        personStem: person(),
      }),
    rulesHistory: () => db.read((r) => listRulesVersions(r)),
    answers: () => db.read((r) => listAnswers(r)),
    deleteAnswer: (id: AnswerId) => db.write((w) => deleteAnswer(w, id)),
    /** Only the app approves a CV draft; no tool can. */
    approveCv: (id: CvVariantId) => db.write((w) => approveCvVariant(w, id, db.now())),
    cvPdf: (id: CvVariantId) => db.read((r) => cvVariantPath(r, folder.cvs, id)),
    /** Only the app approves a guide; no tool can. */
    approveSiteGuide: (siteId: SiteId, version: number) => db.write((w) => approveGuide(w, siteId, version, db.now())),
    /** The user settles an unconfirmed claim: it went, or nothing was sent and why. */
    settleApplication: (id: ApplicationId, outcome: AppSettlement) => settleFromApp(db, folder, id, outcome),
    // L4 screens: the sites list with each guide and the one before it, turning a site on or off, round history.
    sites: () =>
      db.read((r) =>
        listSites(r).map((site) => {
          const guide = latestGuide(r, site.id);
          return { site, guide, previous: guide ? guideVersion(r, site.id, guide.version - 1) : null };
        }),
      ),
    setSiteEnabled: (siteId: SiteId, enabled: boolean) => db.write((w) => setSiteEnabled(w, siteId, enabled)),
    rounds: () => listRounds(db),
  };
  return { as, web };
}

export type Services = ReturnType<typeof createServices>;
