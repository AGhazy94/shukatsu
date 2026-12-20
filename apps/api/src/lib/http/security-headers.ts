import type { RequestHandler } from "express";

/** Headers for every response of the local web app. */
export const SECURITY_HEADERS: Record<string, string> = {
  // No page of this app may be framed, so a click in it can't be hijacked.
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  // The launch key travels in the URL fragment; keep URLs out of other sites' logs.
  "Referrer-Policy": "no-referrer",
};

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
};
