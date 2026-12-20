import { timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { errorBody } from "@/lib/http/errors";
import { SECURITY_HEADERS } from "@/lib/http/security-headers";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The key rides in a header, never a cookie: browsers send a 127.0.0.1 cookie to every port of that host. */
function bearer(req: Request): string | undefined {
  const [scheme, value] = (req.headers.authorization ?? "").split(" ");
  return scheme === "Bearer" ? value : undefined;
}

export function keyMatches(given: string | undefined, key: string) {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

function deny(res: Response, status: 401 | 403, code: string, message: string) {
  res.status(status).json(errorBody(code, message));
}

/**
 * Runs before every route: the fixed headers, the Host allowlist (DNS rebinding), Origin on writes,
 * and the launch key on every API route except the key check itself. Static files need no key,
 * because the page that holds it loads before it has one.
 */
export function guard(key: string): RequestHandler {
  return (req, res, next) => {
    res.set(SECURITY_HEADERS);
    const port = req.socket.localPort ?? 0;
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!hosts.includes((req.headers.host ?? "").toLowerCase()))
      return deny(res, 403, "forbidden_host", "This address is not the Shukatsu app.");
    if (!READS.has(req.method) && !hosts.some((h) => req.headers.origin === `http://${h}`))
      return deny(res, 403, "forbidden_origin", "Changes are accepted only from the Shukatsu app itself.");
    const isApi = req.path === "/api" || req.path.startsWith("/api/");
    const isSwap = req.method === "POST" && req.path === "/api/session";
    if (isApi && !isSwap && !keyMatches(bearer(req), key))
      return deny(res, 401, "not_connected", "Open Shukatsu again from your AI, or run shukatsu open.");
    next();
  };
}
