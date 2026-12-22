import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const FOLDER_MODE = 0o700;
const FILE_MODE = 0o600;
const SUBFOLDERS = ["resumes", "cvs", "letters", "postings"] as const;

export type DataFolder = {
  root: string;
  databaseFile: string;
  resumes: string;
  cvs: string;
  letters: string;
  postings: string;
  /** Sets 0600 on the database and its WAL files; SQLite creates the WAL files after open. */
  secureFiles(): void;
};

/** `SHUKATSU_HOME`, or `~/Shukatsu`. */
export function dataFolderPath(env: Record<string, string | undefined> = process.env): string {
  return env.SHUKATSU_HOME || join(homedir(), "Shukatsu");
}

function folder(path: string) {
  mkdirSync(path, { recursive: true, mode: FOLDER_MODE });
  // mkdir applies the umask and leaves an existing folder as it was.
  chmodSync(path, FOLDER_MODE);
}

/** Creates the folder and its subfolders 0700 and the database file 0600, whatever the umask. */
export function openDataFolder(root: string): DataFolder {
  folder(root);
  for (const sub of SUBFOLDERS) folder(join(root, sub));
  const databaseFile = join(root, "shukatsu.db");
  // Created before SQLite opens it: SQLite gives the WAL files the database file's mode.
  closeSync(openSync(databaseFile, "a", FILE_MODE));
  chmodSync(databaseFile, FILE_MODE);
  return {
    root,
    databaseFile,
    resumes: join(root, "resumes"),
    cvs: join(root, "cvs"),
    letters: join(root, "letters"),
    postings: join(root, "postings"),
    secureFiles: () => {
      for (const file of [databaseFile, `${databaseFile}-wal`, `${databaseFile}-shm`])
        if (existsSync(file)) chmodSync(file, FILE_MODE);
    },
  };
}
