import type { RouteDef, RouteInput, RouteResult } from "@shukatsu/shared";
import type { ToolInput, ToolName, ToolOutcome } from "@shukatsu/shared/tools";
import { useSyncExternalStore } from "react";

/** A status the route's contract doesn't declare (500, 413, a proxy error). */
export class UnexpectedResponse extends Error {
  constructor(readonly status: number) {
    super(`Unexpected response ${status}`);
  }
}

/** The server answered 401: this window has no session. The shell shows "This window is not connected". */
export class NotConnected extends Error {
  constructor() {
    super("This window is not connected");
  }
}

let disconnected = false;
const listeners = new Set<() => void>();

export function markDisconnected() {
  if (disconnected) return;
  disconnected = true;
  for (const listener of listeners) listener();
}

export function useDisconnected() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => disconnected,
  );
}

const KEY_ITEM = "shukatsu.key";

/** sessionStorage belongs to one origin, port included, and survives a reload; a cookie would reach every port. */
export const savedKey = () => sessionStorage.getItem(KEY_ITEM);
export const saveKey = (key: string) => sessionStorage.setItem(KEY_ITEM, key);

/** Every request goes through here: same origin with the launch key in a header, and any 401 ends the session for the page. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const key = savedKey();
  if (key) headers.set("authorization", `Bearer ${key}`);
  const res = await fetch(`/api${path}`, { ...init, headers, credentials: "omit" });
  if (res.status === 401) {
    markDisconnected();
    throw new NotConnected();
  }
  return res;
}

type Args<R extends RouteDef> = object extends RouteInput<R> ? [input?: RouteInput<R>] : [input: RouteInput<R>];

function buildPath(path: string, params: Record<string, unknown> = {}) {
  return path.replace(/:(\w+)/g, (_match, name: string) => encodeURIComponent(String(params[name])));
}

function buildQuery(query: Record<string, unknown> = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** Calls one contract route; TypeScript requires every part the route declares and narrows the body by status. */
export async function api<R extends RouteDef>(route: R, ...[input]: Args<R>): Promise<RouteResult<R>> {
  const parts = (input ?? {}) as { params?: object; query?: object; body?: unknown };
  const hasBody = parts.body !== undefined;

  const res = await apiFetch(`${buildPath(route.path, { ...parts.params })}${buildQuery({ ...parts.query })}`, {
    method: route.method,
    headers: hasBody ? { "content-type": "application/json" } : undefined,
    body: hasBody ? JSON.stringify(parts.body) : undefined,
  });

  if (!(res.status in route.responses)) throw new UnexpectedResponse(res.status);
  const body = res.status === 204 ? null : await res.json();
  return { status: res.status, body } as RouteResult<R>;
}

/** A status the contract declares as an error, carrying the server's code and message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Success<R extends RouteDef> = Extract<RouteResult<R>, { status: 200 | 201 | 204 }>["body"];

/** Like `api`, for callers that only want the success body: any declared error status throws an `ApiError`. */
export async function request<R extends RouteDef>(route: R, ...args: Args<R>): Promise<Success<R>> {
  const res = await api(route, ...args);
  if (res.status >= 200 && res.status < 300) return res.body as Success<R>;
  const { error } = res.body as { error: { code: string; message: string } };
  throw new ApiError(res.status, error.code, error.message);
}

/** Calls a tool as the user: the same `{ result }` or `{ error }` the MCP door returns. */
export async function callTool<N extends ToolName>(name: N, input: ToolInput<N>): Promise<ToolOutcome<N>> {
  const res = await apiFetch(`/tools/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (res.status !== 200) throw new UnexpectedResponse(res.status);
  return (await res.json()) as ToolOutcome<N>;
}
