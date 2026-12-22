import { randomUUID } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { apiRoutes, CvJobTitlesSchema } from "@shukatsu/shared/api";
import { type ToolName, tools } from "@shukatsu/shared/tools";
import express, { type ErrorRequestHandler, type Response, Router } from "express";
import { DatabaseError } from "@/lib/db/database";
import { errorBody, errorHandler, HttpError } from "@/lib/http/errors";
import { handle } from "@/lib/http/handle";
import { type Services, WEB_TOOLS } from "@/services";
import { keyMatches } from "@/web/guard";

export type RouteDeps = {
  services: Services;
  key: string;
  version: string;
  /** Opens a folder with the OS file manager; false when that failed. */
  showFolder: (path: string) => Promise<boolean>;
};

const webTools = new Set<string>(WEB_TOOLS);
const IMPORT_LIMIT = "256mb";

/** A temporary file in the data folder, with the WAL files SQLite may leave beside it. */
const removeDatabaseFile = (file: string) => {
  for (const path of [file, `${file}-wal`, `${file}-shm`]) rmSync(path, { force: true });
};

/** With a root, send refuses dot segments only in the name, not in a data folder such as ~/.config/shukatsu. */
const sendFile = (res: Response, file: string) =>
  new Promise<void>((resolve, reject) =>
    res.sendFile(basename(file), { root: dirname(file) }, (err) => (err ? reject(err) : resolve())),
  );

const CV_LIMIT = "20mb";

const CV_PROBLEMS = {
  not_a_pdf: "This file is not a PDF. Save your CV as a PDF and choose it again.",
  not_readable: "This PDF cannot be opened. It may be locked with a password; save an unlocked copy and try again.",
  too_large: "This file is over 20 MB, which is too big for a CV.",
  no_text:
    "This PDF has no text to read. It looks like a scanned image: export the CV as a PDF from the program you wrote it in.",
} as const;

/** The name the browser sent, or a plain one when it sent none or a broken encoding. */
const fileName = (header: string | undefined) => {
  try {
    return (
      decodeURIComponent(header ?? "")
        .replace(/[/\\]/g, "_")
        .trim() || "cv.pdf"
    );
  } catch {
    return "cv.pdf";
  }
};

/** The job titles sent with a CV; undefined when none were, and a 400 for anything but a list of them. */
const jobTitles = (header: string | undefined) => {
  if (header === undefined) return undefined;
  try {
    return CvJobTitlesSchema.parse(JSON.parse(decodeURIComponent(header)));
  } catch {
    throw new HttpError(400, "invalid_request", "Type 1 to 30 job titles for this CV.");
  }
};

const tilde = (path: string) => (path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path);

/** A busy or too-new database, or a file that is not an export, as an HTTP answer. */
const databaseErrors: ErrorRequestHandler = (err, _req, res, next) => {
  if (!(err instanceof DatabaseError)) return next(err);
  const failure = err.failure;
  if (failure.kind === "busy")
    res.status(503).json(errorBody("database_busy", "Another Shukatsu window is saving. Try again in a moment."));
  else if (failure.kind === "not_a_backup")
    res.status(400).json(errorBody("not_a_backup", "This file is not a Shukatsu export."));
  else if (failure.kind === "damaged")
    res
      .status(500)
      .json(
        errorBody(
          "data_damaged",
          "Your Shukatsu data file is damaged. In Settings, import an export, or delete everything to start again.",
        ),
      );
  else
    res
      .status(409)
      .json(errorBody("update_required", "This data was saved by a newer Shukatsu. Update Shukatsu, then try again."));
};

export function apiRouter({ services, key, version, showFolder }: RouteDeps): Router {
  const router = Router();
  const { web } = services;
  const user = services.as("user");
  const json = express.json({ limit: "1mb" });

  handle(router, apiRoutes.session)([json], async ({ body }) =>
    keyMatches(body.key, key)
      ? { status: 204, body: null }
      : { status: 401, body: errorBody("not_connected", "This link has expired. Open Shukatsu again.") },
  );

  handle(router, apiRoutes.ping)([], async () => ({ status: 200, body: { ok: true } }));

  handle(router, apiRoutes.status)([], async () => ({ status: 200, body: { ...web.status(), version } }));

  handle(router, apiRoutes.applications)([], async ({ query }) => ({
    status: 200,
    body: { applications: web.applications(query) },
  }));

  handle(router, apiRoutes.dataFolder)([], async () => ({
    status: 200,
    body: { path: tilde(web.root), ...web.dataFolder() },
  }));

  handle(router, apiRoutes.showDataFolder)([], async () =>
    (await showFolder(web.root))
      ? { status: 204, body: null }
      : { status: 502, body: errorBody("not_opened", "The folder could not be opened on this computer.") },
  );

  router.get(apiRoutes.exportData.path, async (_req, res) => {
    const file = join(web.root, `export-${randomUUID()}.db`);
    try {
      await web.exportTo(file);
      res.attachment(`shukatsu-export-${web.today()}.db`);
      res.type("application/vnd.sqlite3");
      await sendFile(res, file);
    } finally {
      removeDatabaseFile(file);
    }
  });

  router.post(
    apiRoutes.importData.path,
    express.raw({ type: "application/octet-stream", limit: IMPORT_LIMIT }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0)
        throw new HttpError(400, "not_a_backup", "Choose a Shukatsu export file.");
      const file = join(web.root, `import-${randomUUID()}.db`);
      try {
        writeFileSync(file, req.body, { mode: 0o600 });
        res.status(200).json(await web.importFrom(file));
      } finally {
        removeDatabaseFile(file);
      }
    },
  );

  handle(router, apiRoutes.deleteEverything)([json], async () => {
    web.deleteEverything();
    return { status: 204, body: null };
  });

  handle(router, apiRoutes.tool)([json], async ({ params, body }) => {
    if (!webTools.has(params.name))
      return { status: 404, body: errorBody("not_found", `The app cannot call ${params.name}.`) };
    const name = params.name as Exclude<ToolName, "open_app">;
    const parsed = tools[name].input.safeParse(body);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const at = ["body", ...issue.path].join(".");
        fields[at] = [...(fields[at] ?? []), issue.message];
      }
      return { status: 400, body: errorBody("invalid_request", "Some fields are invalid", fields) };
    }
    const handler = user[name as keyof typeof user] as (input: unknown) => Promise<never>;
    return { status: 200, body: await handler(parsed.data) };
  });

  // L3: the CV upload, the rules history and the answer bank.
  router.post(
    apiRoutes.readCvUpload.path,
    express.raw({ type: "application/pdf", limit: CV_LIMIT }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0)
        throw new HttpError(400, "not_a_pdf", "Choose a PDF of your CV.");
      const read = await web.readCvUpload(
        new Uint8Array(req.body),
        fileName(req.get("x-file-name")),
        jobTitles(req.get("x-job-titles")),
      );
      if ("result" in read) {
        res.status(200).json(read.result);
        return;
      }
      const status = read.problem === "too_large" ? 413 : 400;
      const code = read.problem === "no_text" ? "no_text_in_pdf" : read.problem;
      res.status(status).json(errorBody(code, CV_PROBLEMS[read.problem]));
    },
  );

  handle(router, apiRoutes.rulesHistory)([], async () => ({ status: 200, body: { versions: web.rulesHistory() } }));

  handle(router, apiRoutes.answers)([], async () => ({ status: 200, body: { answers: web.answers() } }));

  handle(router, apiRoutes.deleteAnswer)([], async ({ params }) =>
    web.deleteAnswer(params.id)
      ? { status: 204, body: null }
      : { status: 404, body: errorBody("not_found", "This answer was already deleted.") },
  );

  // L5: only the app approves a CV draft; the preview reads its PDF.
  handle(router, apiRoutes.approveCv)([], async ({ params }) =>
    web.approveCv(params.id) === "approved"
      ? { status: 204, body: null }
      : { status: 404, body: errorBody("not_found", "No CV has this id.") },
  );

  router.get(apiRoutes.cvPdf.path, async (req, res) => {
    const id = apiRoutes.cvPdf.params.safeParse(req.params);
    const file = id.success ? web.cvPdf(id.data.id) : null;
    if (!file || !existsSync(file)) {
      res.status(404).json(errorBody("not_found", "No CV has this id."));
      return;
    }
    res.type("application/pdf").set("Cache-Control", "no-store");
    await sendFile(res, file);
  });

  // L4: only the app approves a site guide and settles an unconfirmed claim.
  handle(router, apiRoutes.approveSiteGuide)([], async ({ params }) => {
    const approved = web.approveSiteGuide(params.siteId, params.version);
    if (approved === "approved") return { status: 204, body: null };
    if (approved === "not_latest")
      return { status: 409, body: errorBody("not_latest", "A newer version of this guide exists; review that one.") };
    return { status: 404, body: errorBody("not_found", "This site has no guide with that version.") };
  });

  handle(router, apiRoutes.settleApplication)([json], async ({ params, body }) => {
    const settled = web.settleApplication(params.id, body.outcome);
    if (settled.kind === "settled") return { status: 200, body: { application: settled.application } };
    if (settled.kind === "not_found")
      return { status: 404, body: errorBody("not_found", "No application has this id.") };
    return {
      status: 409,
      body: errorBody("not_submitting", `This application is ${settled.stage}; there is nothing to settle.`),
    };
  });

  // L4 screens: the sites list, which sites a round searches, and round history.
  handle(router, apiRoutes.sites)([], async () => ({ status: 200, body: { sites: web.sites() } }));

  handle(router, apiRoutes.setSiteEnabled)([json], async ({ params, body }) =>
    web.setSiteEnabled(params.siteId, body.enabled)
      ? { status: 204, body: null }
      : { status: 404, body: errorBody("not_found", "No site has this id.") },
  );

  handle(router, apiRoutes.rounds)([], async () => ({ status: 200, body: { rounds: web.rounds() } }));

  router.use((_req, res) => {
    res.status(404).json(errorBody("not_found", "Route not found"));
  });
  router.use(databaseErrors);
  router.use(errorHandler);
  return router;
}
