# Architecture

This page explains how Shukatsu is put together, for contributors. The code is the reference. Each section names the files to read next. [docs/decisions.md](docs/decisions.md) says why it is built this way, and [docs/threat-model.md](docs/threat-model.md) what it protects.

## The idea in one paragraph

Shukatsu has no AI of its own and never touches a job site. The user's AI client starts it as a local MCP server. The AI reads postings and fills forms in the user's browser, and calls Shukatsu's tools to learn what to do (playbooks), to ask whether a job may be applied to (the gate), and to record what happened. A local web app shows the same data to the user.

## Words used in the code

| Word | Meaning |
| --- | --- |
| Round | One run of searching and applying, from `start_round` to `finish_round` |
| Playbook | The instructions an AI follows for a task, served by `get_playbook` |
| Site guide | A job site's search syntax, paging and job-id rule |
| Gate | The duplicate and rule check inside `claim_application` |
| Claim | An application the gate let through and nobody has settled yet, in stage `submitting` |
| Screening | The stored verdict on one job: claimed, blocked, asked, skipped or left over |
| Lead | A job found but not applied to, from a feed or left over from a round |
| Help | What the user had to do for a job, such as a sign-in. The help share is the part of a site's jobs that needed it |
| Clear, unclear | A clear rule break blocks. An unclear one asks the user |

## Where to start

| To change | Read |
| --- | --- |
| What a tool takes or returns | `packages/shared/src/tools.ts` and `domain.ts`, then its handler in `apps/api/src/services.ts` |
| When a job is blocked or asked about | `packages/shared/src/rules/claim.ts` and the rule beside it (`avoid.ts`, `places.ts`, `stack.ts`, `years.ts`) |
| What the AI does in a round | `packages/shared/playbooks/round.md` |
| How a site is searched | `apps/api/src/modules/sites/builtin-guides.ts` |
| How a form question is answered | `packages/shared/src/rules/answers.ts` and `options.ts`, `apps/api/src/flows/find-answer.ts` |
| A screen | `apps/web/src/features/<name>/`, after `apps/web/design-system/MASTER.md` |

## A round, call by call

1. `get_playbook` gives the AI the round's steps. `get_profile` gives it the user's facts and rules.
2. `start_round` opens the round, once the user has chosen a site (`no_sites_chosen` until then). For each site it answers the time window, the filter to use, and every title and place to search. `get_site_guide` says how.
3. The AI searches in the browser. `already_applied` drops known jobs, and `skip_job` records the ones that do not fit.
4. `claim_application` sends one posting through the gate, before its form is opened.
5. `find_answer` and `save_answer` settle the form's questions. `check_text` checks a letter, and `make_letter` prints it when the form wants a file.
6. The AI submits. `confirm_application` settles the claim with the site's own success text, or with the reason nothing was sent.
7. `finish_site` closes a site. It refuses `searched` while a title or place is unsearched, and refuses to stop at a sign-in page or a bot check without the user's answer. `start_round` opens a stopped site again when it is named. A place the site cannot search goes in `notSearched` and does not stop the site. `finish_round` builds the report from the stored rows.

## Processes

Shukatsu is one Node program, `apps/api/bin/shukatsu.js`, with three commands.

- `shukatsu mcp` is a stdio MCP server. The user's AI client (Claude Code, Codex, the Claude desktop app) starts it as a child process. It opens no port. stdout carries only MCP messages: `bin/shukatsu.js` points `console` at stderr before anything else loads.
- `shukatsu open` serves the web app on `127.0.0.1` and stays in the foreground until Ctrl+C.
- `shukatsu doctor` checks the Node version, Chrome, the data folder and the database, and prints a fix for each failure.

The web server runs inside whichever process asks for it. The `open_app` tool starts it inside the MCP process, because the Claude desktop app runs extensions on its own Node and does not let them start another Node process. `shukatsu open` starts the same server on its own.

Several processes can run at once against one data folder, for example Claude Code, Codex and a standalone `shukatsu open`. The process that serves the web app writes `{port, key, pid}` to `run.json` in the data folder with mode `0600`. A later `open_app` or `shukatsu open` reads `run.json` and reuses the live server. A file whose pid is dead is replaced. See `apps/api/src/web/ensure.ts` and `run-file.ts`.

### The launch key

Each server makes a random 256-bit key. The opener writes a `launch-<random>.html` file into the data folder that forwards to `http://127.0.0.1:<port>/#k=<key>`, and hands only that file's path to the OS opener, so the key never appears in a process list. The page reads the key from the URL fragment, keeps it in the tab's `sessionStorage`, and sends it as `Authorization: Bearer` on every API call. No cookie carries it. `apps/api/src/web/guard.ts` runs before every route. It serves only `Host: 127.0.0.1:<port>` and `localhost:<port>`, requires the key on every API route, checks `Origin` on writes, and sets fixed security headers. Posting text leaves the server as JSON strings and never as HTML.

## The data folder

The data folder is `$SHUKATSU_HOME`, or `~/Shukatsu`. `cli.ts` sets umask `077` first, and `apps/api/src/lib/data-folder.ts` creates the folder `0700` and its files `0600`. It holds:

- `shukatsu.db`, the one SQLite database.
- `resumes/`, the user's uploaded CVs, and `cvs/`, the CVs Shukatsu renders.
- `letters/<application id>/`, cover letters `make_letter` prints for a form that takes one only as a file. An export leaves them out: `confirm_application` stores the text sent.
- `postings/`, page PDFs an AI client hands over with `confirm_application` or `save_posting`. Claude in Chrome has no tool that prints a page to a file, so it is usually empty; the posting text is in the database.
- `run.json` and short-lived `launch-*.html` files while a web server runs.

Export, import and "delete everything" go through the live database (SQLite's backup API, then `VACUUM`), never by copying or unlinking the file, because another process may hold it open. See `apps/api/src/modules/backup/`.

## Database rules

`apps/api/src/lib/db/database.ts` is the only file that imports `node:sqlite`. Every other file goes through its handle.

- WAL mode, and a 5000 ms busy timeout on every connection. A lock wait over 5 s becomes the error `database_busy`.
- `write(fn)` is the only way to change data. Every write starts with `BEGIN IMMEDIATE`, so two processes never both read and then write.
- `read(fn)` hands out a reader with `get` and `all` only, under `query_only`.
- `PRAGMA user_version` holds the schema version. Each migration in `lib/db/migrations/` runs in its own `BEGIN IMMEDIATE` step and re-reads `user_version` inside it, so two processes that start at once do not both migrate.
- A database file newer than the code opens, but every call answers `update_required`. An older program must not write into a newer schema.
- Opening compares the file's schema with the one the migrations build in memory at its version. A file that differs opens damaged: every call except import and delete everything fails (500 `data_damaged` on the web door, an error that names the fix over MCP), so the app still starts and the user can fix it. Delete everything rebuilds the schema from the migrations in one transaction.
- Import refuses, as `not_a_backup`, any file whose schema is not exactly the migrations' schema at its version (plus the export's `export_files` table), or that fails `integrity_check` or `foreign_key_check`. An edited export without a trigger or unique index is refused.
- Import and delete everything end with `wal_checkpoint(TRUNCATE)`, so replaced rows are not left readable in `shukatsu.db-wal` while another process holds the file. A reader that holds the WAL past the busy timeout makes the call `database_busy`.
- The schema holds the last guards: unique `(site, site job id)`, one open round, a posting required for every application at commit, legal stage moves by trigger, and `searched_through` that only moves forward.

`lib/db/testing.ts` and `child.ts` are the test seams. Tests run real writers in two child processes at once.

## Two doors, one set of services

`apps/api/src/services.ts` builds one services object per process with `createServices({ db, folder, fetch })`. `.as(actor)` returns one handler per tool in `packages/shared/src/tools.ts`, and each handler returns `{ result }` or `{ error }`.

- The MCP door is `apps/api/src/mcp/server.ts`. It lists every tool with its input and output schemas, shortened by `compact-schema.ts` without changing what they accept, and calls `services.as("ai")`. The full schema still checks every call. An error goes out as `isError: true` with the error envelope as text and no `structuredContent`. Input that fails the tool's schema gets the same envelope with `invalid_input`.
- The web door is `apps/api/src/web/routes.ts`. It mounts `POST /api/tools/:name` on `services.as("user")`, plus the routes in `packages/shared/src/api.ts` that only the user may call: approve a site guide, turn a site on or off, approve a CV, upload a CV, settle an unconfirmed claim, delete a saved answer, show the data folder, export, import and delete everything. A CV uploaded in the app becomes the default file, unless `X-Job-Titles` names the jobs it is for. The tools in `AI_ONLY` in `services.ts` (the round, the gate, `read_cv`, `make_letter`) are not served there.

A tool both doors serve runs the same code. Only the actor differs. It records who made each stage change and each rules version, and it lets the user loosen rules while a round is open, which the AI may not do. Neither door touches SQL, and the web door touches files only for the temporary copy of an export or import.

## The submit gate

The AI must call `claim_application` before it presses submit on any job. In one `BEGIN IMMEDIATE` transaction the gate:

1. Reads the current rules version.
2. Reads the site's own job id from each URL with the site guide's rule, and normalises URLs, company and title.
3. Checks duplicates by site job id, URL, and normalised company and title, against every application past `saved`. A saved row for the job is never a duplicate and never hides one. Another role at the same company asks once per company in a round, unless `targets.otherRoleAtCompany` is `apply`.
4. Checks the rules: avoid list, places and residency, pay, stack, posting language, years asked and title. `checkRules` in `packages/shared/src/rules/claim.ts` decides each one, and blocks only a clear case.
5. Writes one `screenings` row with the verdict.

The verdict is one of three:

- `claimed`: the application is inserted in stage `submitting` with its posting snapshot, job ids and URLs. If saved rows hold the job, one is taken over and the others' URLs and job ids move onto it.
- `blocked`: the rule that stopped it. No user's yes and no cited ask lifts it. Only a change to the rules does.
- `ask`: every reason for the user, one per rule entry and never cut, such as a possible duplicate or an unclear field. If the user says yes in chat, the AI claims again and cites the ask's screening id. An ask can be cited once, by a claim on the same job.

An application then moves through these stages, and a database trigger refuses any other move:

| From | To |
| --- | --- |
| `saved` | `submitting` (a claim), `applied` (the user applied elsewhere) |
| `submitting` | `applied` (sent), `saved` (nothing was sent) |
| `applied`, `assessment`, `interview`, `offer`, `rejected`, `withdrawn` | any of these six |

A claim leaves `submitting` only through `applications.settle`, which `flows/settle.ts` reaches from two places: `confirm_application` (the AI saw the site's success marker, or is sure nothing was sent) and the app's settle route (the user says it went). A claim nobody settles shows as "submitted, unconfirmed" and blocks a new claim on the same job. `update_stage` moves hiring stages only.

## Modules and flows

```
packages/shared/src/  domain.ts  tools.ts  api.ts  rules/  playbooks.generated.ts
apps/api/src/
  cli.ts  doctor.ts  services.ts
  lib/      data-folder.ts  db/  http/  text-rules.ts
  modules/  profile  answers  applications  screenings  rounds  sites  cv  leads  backup
  flows/    claim  settle  round  save-rules  find-answer  save-answer  answer-facts  profile  make-cv  make-letter  print  decide-lead
  mcp/      server.ts  stdio.ts  compact-schema.ts
  web/      server.ts  guard.ts  routes.ts  run-file.ts  ensure.ts  opener.ts
```

- Each module owns its tables and its files and is the only code that writes them. `apps/api/src/modules/ownership.test.ts` checks that a module touches only its own tables.
- Modules never import each other. A task that needs two modules, such as a claim (rules, screenings, applications), is a file in `flows/`.
- Imports go one way: `lib` → `modules` → `flows` → `services.ts` → `mcp` and `web` → `cli.ts`. Biome enforces this in `apps/api/biome.json`.
- The rules in `packages/shared/src/rules/` are pure: no clock, database or network. The web app imports the same rules to preview a verdict.
- `save_rules` is the only tool that takes rule changes, and the round tools cannot reach it. Which sites a round searches is not a rule: `save_sites` or the app sets it. Rules are append-only versions, and every application records the version it was screened under.

### Where an answer comes from

`find_answer` fills a field only from the profile or from a saved answer to the exact question. `save_answer` stores the source with each saved answer, and the server checks the two the AI may use without asking:

- `same_question`: the question is a saved one in other words. The server copies the saved value. `clearlyDiffers` in `packages/shared/src/rules/answers.ts` refuses another number, a negation or another named skill. What it cannot see, such as two opposites, the AI judges.
- `from_facts`: the AI worked the answer out. Each quote must be in the saved answer, profile section, rules or kept CV it names (`flows/answer-facts.ts`), and the answer may hold no number the quotes do not.

An answer goes when what it rests on goes: a wording with its original, a worked-out answer when the answer it quotes is replaced or deleted, or when the profile or rules no longer hold its quote. Neither counts as the user's help, `finish_round` lists both, and the Answers screen marks both.

The only network calls Shukatsu makes are in `modules/leads/sources/`, when the AI calls `find_jobs`: the public feeds of Himalayas, Jobicy and Remote OK, and the Greenhouse, Lever and Ashby boards of companies the user watches. These are public job APIs. To add one, use an API whose terms allow this and keep its attribution, then edit `LEAD_FEEDS` in `domain.ts`, `FeedName` in `feed-types.ts`, `SOURCES` in `sources/index.ts` and `tasks()` in `leads.service.ts`, with a fixture and a case in `sources.test.ts`. Shukatsu never opens a job site such as LinkedIn. The AI reads postings in the user's own browser.

## Playbooks and the plugin

The AI's instructions live in `packages/shared/playbooks/*.md`: `setup` for a new user, `round` for a round, `search` for reading a round's result pages, `site_research` for writing a new site's guide, and `inbox` for the look through the user's email that a round offers at its end. Each names the tools to load, because a client that loads tools on demand would otherwise load them all. `pnpm plugin:build` compiles them into `packages/shared/src/playbooks.generated.ts`, which the `get_playbook` tool serves, and into the plugin's skills, which only tell the AI to call `get_playbook`. `search` and `site_research` have no skill, because another playbook or a tool leads to them. Every client gets the same text from the server, including the Claude desktop app, which cannot load skills. `pnpm plugin:check` fails when a generated file is out of date.

## Packaging

- `pnpm package` (`scripts/build-package.ts`) builds the npm package `shukatsu` into `dist/shukatsu/`. Rolldown bundles `cli.ts` with every dependency inside, next to the migrations, the server's icon, the built web app and `THIRD-PARTY-LICENSES.txt`. The package has no dependencies of its own. `test/package/` packs it, installs the tarball offline into an empty folder and runs `doctor`, `mcp` and `open`.
- `plugins/shukatsu/` is the plugin for Claude Code and Codex. Its MCP entry runs `npx -y shukatsu@<exact version> mcp`, never a path inside the plugin, because Codex does not expand plugin-relative paths. `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` are the two marketplaces.
- `pnpm package:mcpb` (`scripts/build-mcpb.ts`) wraps the npm package as the Claude desktop extension `dist/shukatsu-<version>.mcpb`. It runs on the desktop app's built-in Node.

## The web app

The app can do the whole setup without the AI, except turn a CV into work history: onboarding takes the CVs and the job sites, `/profile` edits every other profile section, and `/rules` sets the first rules from a draft that is stored in one save.

`apps/web` is a React app built with Vite and served by the web server as static files. It follows bulletproof-react: `app/` (provider, router, routes), `features/<domain>/`, and shared `components/`, `lib/` and `utils/`. Data fetching is TanStack Query over the typed `api()` helper in `lib/api-client.ts`. The design rules are in `apps/web/design-system/MASTER.md`, and the tokens in `apps/web/src/styles/tokens.css`.
