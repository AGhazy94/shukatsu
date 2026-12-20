/** Editable list rows need a stable React key that survives removing a row above them. */
export type Keyed<T> = T & { key: string };

export const withKey = <T extends object>(item: T): Keyed<T> => ({ ...item, key: crypto.randomUUID() });

export function withoutKey<T extends object>({ key: _key, ...item }: Keyed<T>): T {
  return item as unknown as T;
}
