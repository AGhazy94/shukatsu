import type { z } from "zod";

/** Keeps the well-formed entries of an upstream list; one odd posting never drops the whole batch. */
export function items<T extends z.ZodType>(value: unknown, schema: T): z.output<T>[] {
  if (!Array.isArray(value)) throw new Error("Unexpected response shape");
  return value.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}
