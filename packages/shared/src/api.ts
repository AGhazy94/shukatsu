/**
 * The local web app's own routes, under `/api` on `127.0.0.1:<port>`. Everything the AI can also do
 * goes through `tool`, which calls the same handler MCP calls, with the actor set to "user".
 * The rest are web-only: the launch-key swap, the tracker list, the data folder, export, import and
 * delete everything.
 */
import { z } from "zod";
import { ErrorSchema, NoContent, route } from "./contract.js";
import {
  AnswerIdSchema,
  ApplicationIdSchema,
  ApplicationOriginSchema,
  ApplicationRefSchema,
  CvVariantIdSchema,
  DeadlineSchema,
  NotSubmittedReasonSchema,
  RevisionSchema,
  RoundSchema,
  RulesVersionRecordSchema,
  SavedAnswerSchema,
  SiteGuideSchema,
  SiteIdSchema,
  SiteSchema,
  StageSchema,
  UtcDateTimeSchema,
} from "./domain.js";
import { ErrorEnvelopeSchema, read_cv } from "./tools.js";

/** The job titles an uploaded CV is for, JSON and URI-encoded in `X-Job-Titles`. */
export const CvJobTitlesSchema = z.array(z.string().trim().min(1).max(100)).min(1).max(30);

/** What the user types to confirm delete everything. */
export const DELETE_EVERYTHING_PHRASE = "delete everything";

/** One row of the tracker. `get_application` reads the rest. */
export const ApplicationRowSchema = z.object({
  id: ApplicationIdSchema,
  revision: RevisionSchema,
  company: z.string(),
  employerHidden: z.boolean(),
  title: z.string(),
  stage: StageSchema,
  origin: ApplicationOriginSchema,
  deadline: DeadlineSchema,
  /** When the person applied; null while the job is saved or its submission is unconfirmed. */
  appliedAt: UtcDateTimeSchema.nullable(),
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
});
export type ApplicationRow = z.infer<typeof ApplicationRowSchema>;

export const AppStatusSchema = z.object({
  /** Nothing saved yet: no profile facts and no rules. The app opens on onboarding. */
  firstRun: z.boolean(),
  version: z.string(),
});
export type AppStatus = z.infer<typeof AppStatusSchema>;

export const DataFolderSchema = z.object({
  /** The folder, with the home folder shown as `~`. */
  path: z.string(),
  /** Every file in the folder, the database and its WAL files included. */
  bytes: z.number().int().min(0),
  applications: z.number().int().min(0),
  postings: z.number().int().min(0),
  cvs: z.number().int().min(0),
  resumes: z.number().int().min(0),
});
export type DataFolderInfo = z.infer<typeof DataFolderSchema>;

/** What a tool call answers over HTTP: the same `{ result }` or `{ error }` the MCP door sends. */
export const ToolOutcomeSchema = z.union([
  z.object({ result: z.object({ kind: z.string() }).loose() }),
  ErrorEnvelopeSchema,
]);

/** How the user settles a claim the AI never confirmed: it went, or nothing was sent and why. */
export const AppSettlementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sent") }),
  z.object({ kind: z.literal("not_sent"), reason: NotSubmittedReasonSchema, note: z.string().trim().max(500) }),
]);
export type AppSettlement = z.infer<typeof AppSettlementSchema>;

export const apiRoutes = {
  /** Checks the launch key from the URL fragment; the page then sends it as `Authorization: Bearer` on every call. */
  session: route({
    method: "POST",
    path: "/session",
    body: z.object({ key: z.string().min(1).max(200) }),
    responses: { 204: NoContent, 400: ErrorSchema, 401: ErrorSchema, 403: ErrorSchema },
  }),
  /** The health check `open_app` uses to tell a live server from a stale run file. */
  ping: route({
    method: "GET",
    path: "/ping",
    responses: { 200: z.object({ ok: z.literal(true) }), 401: ErrorSchema },
  }),
  status: route({
    method: "GET",
    path: "/status",
    responses: { 200: AppStatusSchema, 401: ErrorSchema },
  }),
  /** Newest first, by the date applied, or by the last change before that. `q` matches company or title. */
  applications: route({
    method: "GET",
    path: "/applications",
    query: z.object({
      stage: StageSchema.optional(),
      q: z.string().trim().max(200).optional(),
    }),
    responses: { 200: z.object({ applications: z.array(ApplicationRowSchema) }), 400: ErrorSchema, 401: ErrorSchema },
  }),
  dataFolder: route({
    method: "GET",
    path: "/data-folder",
    responses: { 200: DataFolderSchema, 401: ErrorSchema },
  }),
  /** Opens the data folder in Finder, Explorer or the file manager. */
  showDataFolder: route({
    method: "POST",
    path: "/data-folder/show",
    responses: { 204: NoContent, 401: ErrorSchema, 403: ErrorSchema, 502: ErrorSchema },
  }),
  /**
   * The whole database as one SQLite file, taken with the online backup while other processes
   * write. The body is the file (`application/vnd.sqlite3`), not JSON.
   */
  exportData: route({
    method: "GET",
    path: "/export",
    responses: { 200: z.unknown(), 401: ErrorSchema },
  }),
  /**
   * Replaces everything with an export file, sent as the raw body (`application/octet-stream`).
   * 400 `not_a_backup` for a file that is not a Shukatsu export; 409 `update_required` for one a
   * newer Shukatsu wrote.
   */
  importData: route({
    method: "POST",
    path: "/import",
    responses: {
      200: z.object({ applications: z.number().int().min(0) }),
      400: ErrorSchema,
      401: ErrorSchema,
      403: ErrorSchema,
      409: ErrorSchema,
      413: ErrorSchema,
    },
  }),
  /** Replaces the database with an empty one, then deletes the files in resumes/, cvs/, letters/ and postings/. */
  deleteEverything: route({
    method: "POST",
    path: "/delete-everything",
    body: z.object({ confirm: z.literal(DELETE_EVERYTHING_PHRASE) }),
    responses: { 204: NoContent, 400: ErrorSchema, 401: ErrorSchema, 403: ErrorSchema },
  }),
  /** Calls one tool as the user. The body is the tool's input; 400 when it does not parse. */
  tool: route({
    method: "POST",
    path: "/tools/:name",
    params: z.object({ name: z.string().min(1).max(60) }),
    body: z.unknown(),
    responses: { 200: ToolOutcomeSchema, 400: ErrorSchema, 401: ErrorSchema, 403: ErrorSchema, 404: ErrorSchema },
  }),
  /**
   * Reads a CV the user picked in the browser and keeps it as a résumé file: the default one, or with
   * `X-Job-Titles` one for those titles, beside the default. The body is the PDF itself (`application/pdf`,
   * at most 20 MB); the file name rides URI-encoded in `X-File-Name`. 400 `invalid_request` (the titles),
   * `not_a_pdf`, `not_readable` or `no_text_in_pdf`; 413 `too_large`. `read_cv` by path stays MCP-only.
   */
  readCvUpload: route({
    method: "POST",
    path: "/cv",
    responses: {
      200: read_cv.output.shape.result,
      400: ErrorSchema,
      401: ErrorSchema,
      403: ErrorSchema,
      413: ErrorSchema,
    },
  }),
  /** Every rules version, newest first. Versions are never edited, so this is the whole history. */
  rulesHistory: route({
    method: "GET",
    path: "/rules/history",
    responses: { 200: z.object({ versions: z.array(RulesVersionRecordSchema) }), 401: ErrorSchema },
  }),
  /** The answer bank, oldest first. Replacing one goes through `save_answer`. */
  answers: route({
    method: "GET",
    path: "/answers",
    responses: { 200: z.object({ answers: z.array(SavedAnswerSchema) }), 401: ErrorSchema },
  }),
  /** Deletes one saved answer for good, in one transaction with `secure_delete` on. */
  deleteAnswer: route({
    method: "DELETE",
    path: "/answers/:id",
    params: z.object({ id: AnswerIdSchema }),
    responses: { 204: NoContent, 400: ErrorSchema, 401: ErrorSchema, 403: ErrorSchema, 404: ErrorSchema },
  }),
  /**
   * The user approves a site guide; no tool can. Only the site's latest version can be approved: 409
   * `not_latest` for an older one, 404 when the site or version does not exist.
   */
  /** Only the app approves a CV draft; no tool can. 404 when no CV has this id; approving twice is a no-op. */
  approveCv: route({
    method: "POST",
    path: "/cvs/:id/approve",
    params: z.object({ id: CvVariantIdSchema }),
    responses: { 204: NoContent, 400: ErrorSchema, 401: ErrorSchema, 403: ErrorSchema, 404: ErrorSchema },
  }),
  /** A CV variant's PDF, as `application/pdf`, for the preview. 404 when no CV has this id or its file is gone. */
  cvPdf: route({
    method: "GET",
    path: "/cvs/:id/pdf",
    params: z.object({ id: CvVariantIdSchema }),
    responses: { 200: z.unknown(), 401: ErrorSchema, 404: ErrorSchema },
  }),
  approveSiteGuide: route({
    method: "POST",
    path: "/sites/:siteId/guides/:version/approve",
    params: z.object({ siteId: SiteIdSchema, version: z.coerce.number().int().min(1) }),
    responses: {
      204: NoContent,
      400: ErrorSchema,
      401: ErrorSchema,
      403: ErrorSchema,
      404: ErrorSchema,
      409: ErrorSchema,
    },
  }),
  /**
   * Settles a claim left "submitted, unconfirmed": `sent` records it as applied on the user's word; `not_sent` puts
   * it back to saved with the reason. 409 `not_submitting` when the claim is already settled.
   */
  settleApplication: route({
    method: "POST",
    path: "/applications/:id/settle",
    params: z.object({ id: ApplicationIdSchema }),
    body: z.object({ outcome: AppSettlementSchema }),
    responses: {
      200: z.object({ application: ApplicationRefSchema }),
      400: ErrorSchema,
      401: ErrorSchema,
      403: ErrorSchema,
      404: ErrorSchema,
      409: ErrorSchema,
    },
  }),
  // L4 screens: every site with its guide, which sites a round searches, and round history.
  /** Every site, built-in and added, with its latest guide and the version before it (to show what changed). */
  sites: route({
    method: "GET",
    path: "/sites",
    responses: {
      200: z.object({
        sites: z.array(
          z.object({ site: SiteSchema, guide: SiteGuideSchema.nullable(), previous: SiteGuideSchema.nullable() }),
        ),
      }),
      401: ErrorSchema,
    },
  }),
  /** Whether a round that asks for every site searches this one. A round already open keeps its sites. */
  setSiteEnabled: route({
    method: "POST",
    path: "/sites/:siteId/enabled",
    params: z.object({ siteId: SiteIdSchema }),
    body: z.object({ enabled: z.boolean() }),
    responses: { 204: NoContent, 400: ErrorSchema, 401: ErrorSchema, 403: ErrorSchema, 404: ErrorSchema },
  }),
  /** Round history, newest first, at most 50: an open round with its sites, a finished one with its report. */
  rounds: route({
    method: "GET",
    path: "/rounds",
    responses: { 200: z.object({ rounds: z.array(RoundSchema) }), 401: ErrorSchema },
  }),
};
