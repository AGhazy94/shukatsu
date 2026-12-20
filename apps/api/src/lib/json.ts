import type { SqlValue } from "./db/database";

/** A JSON column this code wrote; its shape is the domain type named at the call site. */
export function fromJson<T>(value: SqlValue | undefined): T {
  return JSON.parse(String(value)) as T;
}
