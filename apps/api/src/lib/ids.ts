import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** `<prefix>_` and 20 random base-36 characters, the shape every domain id schema accepts. */
export function newId<P extends string>(prefix: P): `${P}_${string}` {
  const chars = Array.from(randomBytes(20), (byte) => ALPHABET[byte % 36]).join("");
  return `${prefix}_${chars}`;
}
