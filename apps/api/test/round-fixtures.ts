// Shared set-up for the round, claim and process tests: a data folder, a clock the test moves, and onboarded rules.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HttpUrl, JobSeen, Rules, UtcDateTime } from "@shukatsu/shared/domain";
import { firstRulesInput, sampleRules } from "@shukatsu/shared/testing/rules";
import type { ToolInput } from "@shukatsu/shared/tools";
import { type DataFolder, openDataFolder } from "@/lib/data-folder";
import { type Database, migrations, openDatabase } from "@/lib/db/database";
import { BUILTIN_SITES } from "@/modules/sites/builtin-guides";
import { setSiteEnabled } from "@/modules/sites/sites.service";
import { createServices, type Services } from "@/services";

export const T0 = "2026-12-20T10:00:00.000Z" as UtcDateTime;
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const at = (ms: number) => new Date(ms).toISOString() as UtcDateTime;
export const later = (from: UtcDateTime, ms: number) => at(Date.parse(from) + ms);

export const rules: Rules = sampleRules({
  targets: {
    titles: [{ name: "Frontend Engineer", wordings: ["Frontend Developer"], searchAlone: true }],
    employmentTypes: ["full_time", "contract"],
    yearsAsk: { kind: "apply_anyway" },
    otherRoleAtCompany: "ask",
  },
  places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
});

export const firstRules: ToolInput<"save_rules"> = firstRulesInput(rules, "Frontend roles, remote anywhere.");

/** A remote job anyone can apply to, so only duplicates, caps and asks decide the verdict. */
export const job = (urls: string[], company = "Lumen Labs", title = "Frontend Engineer"): JobSeen => ({
  urls: urls as HttpUrl[],
  employer: { kind: "named", name: company },
  title,
  place: { kind: "remote", openTo: { kind: "anywhere" } },
  pay: { kind: "not_stated" },
  employment: { kind: "not_stated" },
  residency: { kind: "none_stated" },
  postingText: `${title} at ${company}. Build the web app in React and TypeScript.`,
  formQuestions: [],
});

export const LINKEDIN = {
  view: "https://www.linkedin.com/jobs/view/4012345678/",
  slug: "https://www.linkedin.com/jobs/view/frontend-engineer-at-lumen-labs-4012345678/?trackingId=x",
  pane: "https://www.linkedin.com/jobs/search-results/?currentJobId=4012345678&keywords=frontend",
};
export const BAYT = "https://www.bayt.com/en/egypt/jobs/frontend-engineer-5123456/";

export type Harness = {
  root: string;
  folder: DataFolder;
  db: Database;
  services: Services;
  ai: ReturnType<Services["as"]>;
  clock: { now: UtcDateTime };
  close(): void;
};

/** A data folder as a new user finds it: no rules and no site chosen. */
export function openNewUser(prefix: string, root = mkdtempSync(join(tmpdir(), `shukatsu-${prefix}-`))): Harness {
  const clock = { now: T0 };
  const folder = openDataFolder(root);
  const db = openDatabase(folder.databaseFile, { now: () => clock.now, migrations });
  const unused = async (): Promise<never> => {
    throw new Error("not used here");
  };
  const services = createServices({ db, folder, fetch: unused, openApp: unused });
  return {
    root,
    folder,
    db,
    services,
    ai: services.as("ai"),
    clock,
    close: () => {
      db.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** The same folder once the user has chosen every built-in site. */
export function openHarness(prefix: string, root?: string): Harness {
  const h = openNewUser(prefix, root);
  h.db.write((w) => {
    for (const { id } of BUILTIN_SITES) setSiteEnabled(w, id, true);
  });
  return h;
}

export function ok<T extends { result: unknown } | { error: unknown }>(outcome: T) {
  if (!("result" in outcome)) throw new Error(`expected a result, got ${JSON.stringify(outcome)}`);
  return outcome.result as Extract<T, { result: unknown }>["result"];
}

export function err<T extends { result: unknown } | { error: unknown }>(outcome: T) {
  if (!("error" in outcome)) throw new Error(`expected an error, got ${JSON.stringify(outcome)}`);
  return outcome.error as Extract<T, { error: unknown }>["error"];
}
