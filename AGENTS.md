# Shukatsu

Shukatsu (就活, "job hunting") is a free, local-first job-search app. The user's own AI client starts a stdio MCP server on their computer. Every application, posting and rule is kept in one SQLite file in the user's data folder. There is no hosting and no account.

This file is the one instruction file for every coding agent. `CLAUDE.md` only imports it. If `CLAUDE.local.md` exists, read it too. It holds private working notes that override defaults here, and Claude Code loads it on its own.

## Read first

1. This file.
2. [ARCHITECTURE.md](ARCHITECTURE.md): the processes, the data folder, the database rules, the two doors, the submit gate, modules and flows, and packaging.
3. [CONTRIBUTING.md](CONTRIBUTING.md): setup, the checks, commit and PR style.
4. [docs/decisions.md](docs/decisions.md) before you replace a design choice, and [docs/threat-model.md](docs/threat-model.md) before you change the web server, the gate, a tool that writes rules, or how page text is handled.
5. `packages/shared/src/tools.ts` and `packages/shared/src/domain.ts` before you change a tool or a stored shape.
6. [apps/web/design-system/MASTER.md](apps/web/design-system/MASTER.md) before you change a screen.
7. [test/fake-board/README.md](test/fake-board/README.md) before you change anything a round touches.

## If you work for someone other than the maintainer

- Never read or write `~/Shukatsu`. It holds a real person's job search. Export `SHUKATSU_HOME` to a scratch folder first.
- Do not run `test/fake-board/ai-round.mjs`. It costs money and needs a browser the maintainer chose. Say in the pull request that it was not run.
- Use invented people and companies in code, tests, commits and screenshots. A real posting, CV or transcript never goes into the repository.
- "The owner" in this file is the maintainer. Ask your own user before you push or open a pull request.
- A fresh clone has no web build and no test browser. [CONTRIBUTING.md](CONTRIBUTING.md#set-up) lists the setup commands.

## Run

- `node apps/api/bin/shukatsu.js mcp` runs the stdio MCP server. Point an MCP client's command at this file, not at `pnpm`, because pnpm's banner would land on stdout.
- `node apps/api/bin/shukatsu.js open` serves the web app. `node apps/api/bin/shukatsu.js doctor` checks Node 24.15.0 or later, Chrome, the data folder and the database.
- The data folder is `$SHUKATSU_HOME`, or `~/Shukatsu`. The folder is `0700` and its files are `0600`. Point `SHUKATSU_HOME` at a scratch folder while you develop, never at your own data.
- `pnpm dev:web` runs Vite on :5173 and proxies `/api` to a server on `SHUKATSU_PORT` (default 4318). `.claude/launch.json` starts both for the browser pane.
- `pnpm package` builds the npm package into `dist/shukatsu/`. `pnpm package:mcpb` wraps it as the Claude desktop extension. `pnpm plugin:build` regenerates the playbooks and the plugin skills from `packages/shared/playbooks/*.md`.
- `pnpm site:build` writes the public site to `dist/site/` from `site/`. Read [site/DESIGN.md](site/DESIGN.md) before you change a page. `node site/test/browser.mjs` tests it in Chromium.
- Checks: `pnpm test`, `pnpm typecheck`, `pnpm check` (Biome, then `scripts/check-*.ts` and `site/check.ts`), `pnpm plugin:check`. CI runs the same four. `pnpm fix` applies Biome's fixes.

## Boundaries

pnpm monorepo: `apps/api` (the published `shukatsu` package), `apps/web`, `packages/shared`. Both apps import `src/` through the `@/` alias.

- `packages/shared` holds the contracts. `domain.ts` has the Zod schemas, `tools.ts` every MCP tool's input, output, annotations and error codes, and `rules/*.ts` the pure rules. A pure rule reads no clock, database or network, so the web app runs the same rule to preview a verdict.
- `apps/api/src` is a modular monolith. Imports go one way: `lib` → `modules` → `flows` → `services.ts` → `mcp` and `web` → `cli.ts`. `lib/db/database.ts` is the only file that imports `node:sqlite`. Each folder in `modules/` owns its tables. Modules never import each other. A task that needs two modules is a file in `flows/`.
- `apps/web/src` follows bulletproof-react. Imports go shared → `features` → `app`. Features never import each other, and there are no barrel files.
- Biome's `noRestrictedImports` in `apps/api/biome.json` and `apps/web/biome.json` enforces both import rules. A new module or feature needs its own override there, and a new module lists its tables in `OWNS` in `apps/api/src/modules/ownership.test.ts`.
- Components use the role classes from `apps/web/src/styles/tokens.css` (`bg-primary`, `text-muted-foreground`), never raw hex.

## How to work

### Tests first

Write the test, run it, and watch it fail for the reason you expect. Then write the code. A test asserts what a user or a caller can see: a tool's result, a stored row, a screen. Matching rules (avoid list, names, job ids, answers, `check_text`) also get generated-input tests that assert properties, such as "normalising twice changes nothing".

### The four round numbers

A round is judged on four numbers: duplicate applications, applications that break the user's rules, applications without a saved posting, and the share of jobs that needed the user's help, per site. The first three must be zero. Any change to the submit gate, the rules or the round tools ends with a round against the fake board, scored by `test/fake-board/score.mjs`.

### The fake board

`test/fake-board/` is a local job board with five sites, synthetic jobs and planted traps. `seed.mjs` fills a scratch data folder through `shukatsu mcp`, `dry-run.mjs` claims three jobs without an AI, and `ai-round.mjs` runs a whole round with an AI. `score.mjs` prints the four numbers and exits 1 when any of the first three is above zero. A number the app shows and the board scores has one definition, pinned by tests (see the table below).

### Verify in the real app

End every change to `apps/web`, `apps/api` or `packages/shared` with the verification skill:

```sh
node .claude/skills/verify-shukatsu/verify.mjs            # every feature
node .claude/skills/verify-shukatsu/verify.mjs tracker    # one feature
```

It starts `shukatsu open` on a scratch data folder, drives the app in Playwright's Chromium, writes data through `shukatsu mcp`, and prints `PASS` or `FAIL` per feature. Screenshots and the report land in `.verify-runs/`. Read the screenshots before you say a screen works.

### Never open the owner's browsers

No test, script or experiment opens Safari, Chrome or the default browser. Drive Playwright's bundled Chromium in a fresh context. Start `shukatsu` with `SHUKATSU_NO_BROWSER=1`, or with `SHUKATSU_OPENER` set to a script that only records the path it gets.

### Add a feature

1. Change the contract first: the schema in `domain.ts`, the tool in `tools.ts`, or the route in `api.ts`.
2. Write the failing test for the pure rule, the module or the flow, and run it.
3. Write the code in the module that owns the state. Put work that spans two modules in `flows/`.
4. Add a migration in `apps/api/src/lib/db/migrations/` for any table change. Register it in `migrations` in `database.ts`. Never edit a migration that has shipped.
5. If you change a playbook in `packages/shared/playbooks/`, run `pnpm plugin:build`.
6. Run the four checks, then the verification skill, then a scored fake-board round if the change touches a round.
7. Update what the change makes wrong in ARCHITECTURE.md, SECURITY.md, `docs/` and the README. Delete a gap you closed from `docs/known-gaps.md`.
8. If the change replaces old behaviour, add a row to `RETIRED` in `scripts/check-retired.ts`.

### Fix a bug

1. Reproduce it with a failing test at the level where the user sees it.
2. Trace it back to the first place the state went wrong, and fix it there. Add a guard only for a state that is legitimate.
3. Run the test again and watch it pass. Break the fix on purpose once and watch the test fail.
4. Run the four checks and the verification skill.
5. If the same mistake can happen again, add the rule and what enforces it to the table below in the same change.

### Propose a dependency

Shukatsu adds no dependency without the owner's approval. Before you add one, write in the issue or PR what it does, its licence, its install size, the version you pin, what you tried without it, and the evidence that the dependency is worth that size. Prefer Node built-ins (`node:sqlite`, `fetch`, `node:test`).

## Tools for agents

- Use the `LSP` tool for code navigation (`goToDefinition`, `findReferences`, `documentSymbol`) when it is available, and `rg` for text.
- Fetch current library docs before you write code against a library. node:sqlite, the MCP TypeScript SDK, Express 5, React Router, Tailwind 4 and Zod 4 have all changed recently.
- When you design a screen, read `apps/web/design-system/MASTER.md` and any page override in `apps/web/design-system/pages/` first.

## Constraints

- Shukatsu never opens a job site such as LinkedIn or Bayt. LinkedIn forbids scraping and blocks bots. The only job data it fetches itself comes from public job APIs in `apps/api/src/modules/leads/sources/`. The user's AI reads postings in the user's own browser and sends the text.
- Plan work in milestones, each with a "done when", never in days or weeks.

## Rules and what enforces them

When a correction repeats, add its rule here and its enforcement in the same change. Drop a row once its mistake cannot happen.

| Rule | Enforced by |
| --- | --- |
| `AGENTS.md` is the only agent instruction file. `CLAUDE.md` holds the line `@AGENTS.md` and nothing else. | `scripts/check-agents.ts` (`pnpm check`). |
| Never open the owner's own browsers (Safari, Chrome, the default browser) from a test, script or experiment. Drive Playwright's bundled Chromium in a fresh context; start `shukatsu` with `SHUKATSU_NO_BROWSER=1` or `SHUKATSU_OPENER`. | `scripts/check-browsers.ts` (`pnpm check`) for code in the repo; `test/fake-board/ai-round.test.mjs` (`pnpm test`): the AI round refuses to start without `--browser`. Shell commands: `scripts/hooks/no-owner-browser.mjs`, a PreToolUse hook in `.claude/settings.json`. A script that opens a browser from inside is guarded only by this line. |
| A test that needs rules builds them with `sampleRules()` and sends `firstRulesInput()` or `firstRulesChanges()` from `@shukatsu/shared/testing/rules` (plain Node: `packages/shared/src/testing/rules.ts`). Never hand-list `set_*` changes. | `pnpm typecheck`: a new rules section fails in `testing/rules.ts` until it has its `set_*` change and a sample value, and every fixture follows. |
| A number the app shows and the fake board scores has one definition. The board's job mapping (place, country, rules) lives once in `test/fake-board/rules.mjs`. | `apps/api/src/flows/claim.test.ts` "gives the same help share as the fake board's score" pins `round.ts` against `score.mjs`; `test/fake-board/help-share.test.mjs` pins `finish_round` against `ai-round.mjs`'s report builder and `score.mjs` on the same data folder. The help a not-sent reason stands for is `NOT_SUBMITTED_HELP` in `domain.ts`, recorded once by `settle`. `claim.board.test.ts`, `seed.mjs` and `dry-run.mjs` import `rules.mjs`. |
| When behaviour is replaced, nothing still describes the old one. Add a row to `RETIRED` in `scripts/check-retired.ts` in the same change. | `scripts/check-retired.ts` (`pnpm check`). |
| The site never types a version, command, tool count or gate answer by hand. Pages take them from `site/facts.ts`, which reads the repository. A new version needs an entry in `site/pages/docs/changelog.html`. | `site/check.ts` (`pnpm check`). |
| Comments are one short line that says why. No section banners, no multi-line narrative. | `scripts/check-comments.ts` (`pnpm check`): banners fail; multi-line comments may only shrink below `scripts/comment-baseline.json`. |
| Imports: `lib` → `modules` → `flows` → `services.ts` → `mcp` and `web` → `cli.ts`; web shared → features → app. | Biome `noRestrictedImports` in `apps/api/biome.json` and `apps/web/biome.json`. |
| Search with `rg`, never `grep -r`. Edit files with an editor tool, not shell rewrites. Never format the repo root while another agent shares the checkout. | Nothing; judgment. |
| No new dependency without the owner's approval. | Nothing; review of `pnpm-lock.yaml`. |
