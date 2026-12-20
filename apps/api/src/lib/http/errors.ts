import type { ApiError } from "@shukatsu/shared";
import type { ErrorRequestHandler, RequestHandler } from "express";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export function errorBody(code: string, message: string, fields?: Record<string, string[]>): ApiError {
  return { error: { code, message, ...(fields ? { fields } : {}) } };
}

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json(errorBody("not_found", "Route not found"));
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json(errorBody(err.code, err.message, err.fields));
    return;
  }
  // express.json() rejects broken JSON and oversized bodies with these.
  if (err?.type === "entity.parse.failed") {
    res.status(400).json(errorBody("invalid_json", "Request body is not valid JSON"));
    return;
  }
  if (err?.type === "entity.too.large") {
    res.status(413).json(errorBody("too_large", "Request body is too large"));
    return;
  }
  console.error(err);
  res.status(500).json(errorBody("internal", "Something went wrong"));
};
