import type { Known } from "@shukatsu/shared/domain";

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A fact while it is edited: the user's choice, and the text typed for it. */
export type FactDraft = { state: Known<unknown>["state"]; text: string };

export const toDraft = <T>(fact: Known<T>, show: (value: T) => string = String): FactDraft =>
  fact.state === "answered" ? { state: "answered", text: show(fact.value) } : { state: fact.state, text: "" };

type Schema<T> = { safeParse: (value: unknown) => { success: true; data: T } | { success: false } };

/** The fact a draft stands for; null when its text does not fit the schema. */
export function toFact<T>(
  schema: Schema<T>,
  { state, text }: FactDraft,
  parse: (text: string) => unknown = (value) => value,
): T | null {
  const read = schema.safeParse(state === "answered" ? { state, value: parse(text.trim()) } : { state });
  return read.success ? read.data : null;
}

/** An editable row; its key comes from what was saved, so the same row is known again after a reload. */
export type Row<T> = T & { key: string };

export const toRows = <T extends object>(items: readonly T[], name: (item: T) => string): Row<T>[] =>
  items.map((item, i) => {
    const key = name(item);
    const twin = items.slice(0, i).filter((other) => name(other) === key).length;
    return { ...item, key: twin ? `${key}#${twin}` : key };
  });

export const newRow = <T extends object>(item: T): Row<T> => ({ ...item, key: crypto.randomUUID() });

const isRows = (value: unknown): value is Row<object>[] =>
  Array.isArray(value) && value.every((item) => typeof item === "object" && item !== null && "key" in item);

/** Rows the user left alone follow `now`, rows new there are added, rows the user changed or added stay. */
function rebaseRows(seed: Row<object>[], draft: Row<object>[], now: Row<object>[]): Row<object>[] {
  const old = new Map(seed.map((row) => [row.key, row]));
  const latest = new Map(now.map((row) => [row.key, row]));
  const kept = draft.flatMap((row) => {
    const untouched = same(old.get(row.key), row);
    if (!untouched) return [row];
    const current = latest.get(row.key);
    return current ? [current] : [];
  });
  return [...kept, ...now.filter((row) => !old.has(row.key) && !kept.some((k) => k.key === row.key))];
}

/** The draft on top of a newer saved value: each field the user has not touched takes the newer one. */
export function rebase<D extends object>(seed: D, draft: D, now: D): D {
  const fields = Object.keys(now).map((field) => {
    const [was, mine, latest] = [seed, draft, now].map((from) => from[field as keyof D]);
    if (isRows(was) && isRows(mine) && isRows(latest)) return [field, rebaseRows(was, mine, latest)];
    return [field, same(was, mine) ? latest : mine];
  });
  return Object.fromEntries(fields) as D;
}
