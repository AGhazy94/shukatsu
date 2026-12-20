import {
  type CurrentRules,
  type ProfileFacts,
  type Revision,
  type RuleChangeKind,
  type Rules,
  RulesSchema,
  type RulesVersion,
  type RulesVersionRecord,
  type UtcDateTime,
} from "@shukatsu/shared/domain";
import { emptyProfileFacts } from "@shukatsu/shared/rules/profile";
import type { Reader, SqlValue, Writer } from "@/lib/db/database";
import { fromJson } from "@/lib/json";

export type StoredProfile = { revision: Revision; facts: ProfileFacts };

/** The one profile row; a new user reads empty facts at revision 1 before anything is written. */
export function readProfile(r: Reader): StoredProfile {
  const row = r.get("SELECT revision, facts FROM profile WHERE id = 1");
  if (!row) return { revision: 1 as Revision, facts: emptyProfileFacts() };
  return { revision: Number(row.revision) as Revision, facts: fromJson<ProfileFacts>(row.facts) };
}

/** Writes the next revision; the caller has already checked `base` against `readProfile`. */
export function writeProfile(w: Writer, base: Revision, facts: ProfileFacts, now: UtcDateTime): Revision {
  const next = (base + 1) as Revision;
  const json = JSON.stringify(facts);
  const updated = w.run(
    "UPDATE profile SET revision = ?, facts = ?, updated_at = ? WHERE id = 1 AND revision = ?",
    next,
    json,
    now,
    base,
  );
  if (!updated.changes)
    w.run("INSERT INTO profile (id, revision, facts, updated_at) VALUES (1, ?, ?, ?)", next, json, now);
  return next;
}

/** False until the first profile save or the first rules: what the app calls a first run. */
export function hasStarted(r: Reader): boolean {
  return Boolean(r.get("SELECT 1 FROM profile UNION ALL SELECT 1 FROM rules_versions LIMIT 1"));
}

/** A stored rules row through the schema, so a version saved before a section existed reads with its default. */
const storedRules = (value: SqlValue | undefined): Rules => RulesSchema.parse(fromJson<unknown>(value));

export function readRules(r: Reader): CurrentRules {
  const row = r.get("SELECT version, created_at, rules FROM rules_versions ORDER BY version DESC LIMIT 1");
  if (!row) return { state: "not_set" };
  return {
    state: "set",
    version: Number(row.version) as RulesVersion,
    since: String(row.created_at) as UtcDateTime,
    rules: storedRules(row.rules),
  };
}

export function appendRules(
  w: Writer,
  entry: { rules: Rules; source: "app" | "ai"; note: string; changeKind: RuleChangeKind; now: UtcDateTime },
): RulesVersion {
  const row = w.get("SELECT COALESCE(MAX(version), 0) + 1 AS next FROM rules_versions");
  const version = Number(row?.next) as RulesVersion;
  w.run(
    "INSERT INTO rules_versions (version, created_at, source, note, change_kind, rules) VALUES (?, ?, ?, ?, ?, ?)",
    version,
    entry.now,
    entry.source,
    entry.note,
    entry.changeKind,
    JSON.stringify(entry.rules),
  );
  return version;
}

/** Every rules version, newest first. */
export function listRulesVersions(r: Reader): RulesVersionRecord[] {
  return r.all("SELECT * FROM rules_versions ORDER BY version DESC").map((row) => ({
    version: Number(row.version) as RulesVersion,
    createdAt: row.created_at as UtcDateTime,
    source: row.source as RulesVersionRecord["source"],
    note: String(row.note),
    changeKind: row.change_kind as RuleChangeKind,
    rules: storedRules(row.rules),
  }));
}
