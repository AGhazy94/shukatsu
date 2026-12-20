import type { RouteDef, RouteParsed, RouteResult } from "@shukatsu/shared";
import type { Request, RequestHandler, Response, Router } from "express";
import type { z } from "zod";
import { HttpError } from "./errors";

type Handler<R extends RouteDef> = (
  input: RouteParsed<R>,
  ctx: { req: Request; res: Response },
) => Promise<RouteResult<R>>;

const parts = ["params", "query", "body"] as const;

function parsePart(schema: z.ZodType | undefined, value: unknown, part: string, fields: Record<string, string[]>) {
  if (!schema) return undefined;
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    const key = [part, ...issue.path].join(".");
    fields[key] = [...(fields[key] ?? []), issue.message];
  }
  return undefined;
}

/**
 * Registers one contract route: validates every incoming part, then checks the response matches its schema.
 * Two calls so R is fixed by the route first; otherwise TypeScript widens a returned 201 to `number`.
 */
export function handle<R extends RouteDef>(router: Router, route: R) {
  return (middleware: RequestHandler[], handler: Handler<R>) => register(router, route, middleware, handler);
}

function register<R extends RouteDef>(router: Router, route: R, middleware: RequestHandler[], handler: Handler<R>) {
  const method = route.method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete";

  router[method](route.path, ...middleware, async (req, res) => {
    const fields: Record<string, string[]> = {};
    const input: Record<string, unknown> = {};
    for (const part of parts) {
      input[part] = parsePart(route[part], req[part], part, fields);
    }
    if (Object.keys(fields).length > 0) {
      throw new HttpError(400, "invalid_request", "Some fields are invalid", fields);
    }

    const result = await handler(input as RouteParsed<R>, { req, res });

    const schema = route.responses[result.status];
    // Production trusts the types; dev and tests catch a handler that drifts from the contract.
    if (process.env.NODE_ENV !== "production" && schema) schema.parse(result.body);

    if (result.status === 204) res.status(204).end();
    else res.status(result.status).json(result.body);
  });
}
