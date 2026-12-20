import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// ARCHITECTURE.md, "Modules and flows": a module reads and writes only its own tables.
const OWNS: Record<string, readonly string[]> = {
  profile: ["profile", "rules_versions"],
  answers: ["answers"],
  cv: ["resume_files", "cv_variants"],
  rounds: ["rounds", "round_sites"],
  sites: ["sites", "site_guides"],
  screenings: ["screenings"],
  applications: ["applications", "application_keys", "application_urls", "postings", "stage_events"],
  leads: ["leads", "watched_companies", "feed_fetches"],
  backup: ["export_files"],
};

const modules = new URL(".", import.meta.url).pathname;

function tablesIn(module: string) {
  const dir = join(modules, module);
  const sql = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => readFileSync(join(dir, file), "utf8"))
    .join("\n");
  return new Set(
    [...sql.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE|TABLE(?: IF (?:NOT )?EXISTS)?)\s+"?([a-z_]+)/g)].map((m) =>
      String(m[1]),
    ),
  );
}

describe("table ownership", () => {
  it("every module is in the map", () => {
    const dirs = readdirSync(modules, { withFileTypes: true }).filter((d) => d.isDirectory());
    expect(dirs.map((d) => d.name).sort()).toEqual(Object.keys(OWNS).sort());
  });

  it("each module's SQL names only the tables it owns", () => {
    const strays = Object.entries(OWNS).flatMap(([module, owned]) =>
      [...tablesIn(module)]
        .filter((table) => !table.startsWith("sqlite_") && !owned.includes(table))
        .map((table) => `${module} → ${table}`),
    );
    expect(strays).toEqual([]);
  });
});
