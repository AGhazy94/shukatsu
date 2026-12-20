import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { Services } from "@/services";
import { guard } from "@/web/guard";
import { apiRouter } from "@/web/routes";

export type WebServerOptions = {
  services: Services;
  /** The launch key: 256 random bits, base64url. */
  key: string;
  /** The built web app; null serves the API only. */
  staticDir: string | null;
  version: string;
  showFolder: (path: string) => Promise<boolean>;
  /** 0 picks a free port; a fixed one is for development only. */
  port?: number;
};

export type WebServer = { port: number; origin: string; close(): Promise<void> };

/** `SHUKATSU_WEB_DIR`; `web/` beside the bundle in the built package; or apps/web/dist in a checkout. */
export function webDir(env: Record<string, string | undefined> = process.env) {
  if (env.SHUKATSU_WEB_DIR) return env.SHUKATSU_WEB_DIR;
  const packaged = fileURLToPath(new URL("./web", import.meta.url));
  return existsSync(packaged) ? packaged : fileURLToPath(new URL("../../../web/dist", import.meta.url));
}

export function createWebApp(options: Omit<WebServerOptions, "port">) {
  const app = express();
  app.disable("x-powered-by");
  app.set("etag", false);
  app.use(guard(options.key));
  app.use("/api", apiRouter(options));

  const { staticDir } = options;
  if (staticDir) app.use(express.static(staticDir, { index: false, maxAge: "1h" }));
  // Every other GET is a screen of the single-page app.
  app.use((req, res) => {
    // A path with a file extension is a file, never a screen; a missing one is a plain 404.
    if ((req.method !== "GET" && req.method !== "HEAD") || /\.[a-z0-9]+$/i.test(req.path)) {
      res.status(404).end();
      return;
    }
    if (!staticDir || !existsSync(join(staticDir, "index.html"))) {
      res
        .status(503)
        .type("text/plain")
        .send("The Shukatsu web app is not built. Run: pnpm --filter @shukatsu/web build");
      return;
    }
    // With a root, send checks only "index.html" for dot segments, not the install path (~/.npm/_npx/...).
    res.set("Cache-Control", "no-store").sendFile("index.html", { root: staticDir });
  });
  return app;
}

/** Listens on 127.0.0.1 only, never on every interface. */
export function startWebServer(options: WebServerOptions): Promise<WebServer> {
  const app = createWebApp(options);
  return new Promise((resolve, reject) => {
    const server: Server = app.listen(options.port ?? 0, "127.0.0.1");
    server.once("error", reject);
    server.once("listening", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        port,
        origin: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            server.closeAllConnections();
          }),
      });
    });
  });
}
