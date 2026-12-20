import { dirname } from "node:path";

const DAMAGED = /not a database|malformed|disk image|corrupt/i;
const PERMISSION = /EACCES|EPERM|EROFS|readonly|read-only|permission denied/i;

/** Why Shukatsu cannot open its data file and what the user can do; nothing here changes the file. */
export function explainUnusable(file: string, error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (PERMISSION.test(raw))
    return `Shukatsu cannot write to its data file ${file}. Nothing was changed. Make the folder and file writable by you: chmod -R u+rwX "${dirname(file)}"`;
  if (DAMAGED.test(raw))
    return `Shukatsu cannot read its data file ${file}: it is damaged (${raw}). Nothing was changed. To keep your data, move that file and its -wal and -shm files out of the folder, start Shukatsu, and import your latest export in Settings. To start fresh, move them and start Shukatsu.`;
  return `Shukatsu cannot open its data file ${file}: ${raw}. Nothing was changed.`;
}

/** Thrown at start-up when the file cannot be opened at all; the message is ready to show. */
export class DataFileUnusable extends Error {
  constructor(file: string, cause: unknown) {
    super(explainUnusable(file, cause));
    this.name = "DataFileUnusable";
  }
}
