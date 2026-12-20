import { randomUUID } from "node:crypto";
import { closeSync, linkSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";

/** Where a live web server can be reached. Only the user's account can read the file (0600). */
export type RunFile = { port: number; key: string; pid: number };

export type RunFileRead = { kind: "none" } | { kind: "found"; run: RunFile } | { kind: "unreadable" };

function parse(text: string): RunFile | null {
  try {
    const value = JSON.parse(text) as Partial<RunFile>;
    const ok =
      Number.isInteger(value.port) &&
      Number.isInteger(value.pid) &&
      typeof value.key === "string" &&
      value.key.length > 0;
    return ok ? (value as RunFile) : null;
  } catch {
    return null;
  }
}

/** `unreadable` covers a file another process has created but not yet written. */
export function readRunFile(path: string): RunFileRead {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    throw error;
  }
  const run = parse(text);
  return run ? { kind: "found", run } : { kind: "unreadable" };
}

/** Creates the file with O_EXCL and mode 0600; `exists` means another process won the race. */
export function createRunFile(path: string, run: RunFile): "created" | "exists" {
  let fd: number;
  try {
    fd = openSync(path, "wx", 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return "exists";
    throw error;
  }
  try {
    writeSync(fd, JSON.stringify(run));
  } finally {
    closeSync(fd);
  }
  return "created";
}

const same = (a: RunFileRead, b: RunFileRead) =>
  a.kind === b.kind &&
  (a.kind !== "found" || (b.kind === "found" && a.run.pid === b.run.pid && a.run.key === b.run.key));

/**
 * Removes the file only if it still holds `expected`. It is moved aside first, so a fresh file
 * another process wrote in between is put back instead of deleted.
 */
export function removeRunFileIf(path: string, expected: RunFileRead) {
  const aside = `${path}.${process.pid}.${randomUUID()}`;
  try {
    renameSync(path, aside);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  if (!same(readRunFile(aside), expected)) {
    try {
      linkSync(aside, path);
    } catch {
      // Someone wrote a newer file in the meantime; theirs stays.
    }
  }
  rmSync(aside, { force: true });
}
