import { z } from "zod";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RouteDef = {
  method: HttpMethod;
  path: string;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  responses: Record<number, z.ZodType>;
};

export function route<const R extends RouteDef>(def: R): R {
  return def;
}

type Part<R extends RouteDef, K extends "params" | "query" | "body", Mode extends "in" | "out"> = R[K] extends z.ZodType
  ? { [P in K]: Mode extends "in" ? z.input<R[K]> : z.output<R[K]> }
  : { [P in K]?: never };

/** What a caller must send: only the parts the route declares. */
export type RouteInput<R extends RouteDef> = Part<R, "params", "in"> & Part<R, "query", "in"> & Part<R, "body", "in">;

/** What a handler receives after validation. */
export type RouteParsed<R extends RouteDef> = Part<R, "params", "out"> &
  Part<R, "query", "out"> &
  Part<R, "body", "out">;

/** One member per declared status, so `status` narrows `body`. */
export type RouteResult<R extends RouteDef> = {
  [S in keyof R["responses"] & number]: { status: S; body: z.output<R["responses"][S]> };
}[keyof R["responses"] & number];

export const ErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fields: z.record(z.string(), z.array(z.string())).optional(),
  }),
});
export type ApiError = z.infer<typeof ErrorSchema>;

export const NoContent = z.null();
