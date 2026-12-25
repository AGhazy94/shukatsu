# Contributing to Shukatsu

This guide sets up a checkout, runs the checks, and explains what a change needs before it can merge. Read [ARCHITECTURE.md](ARCHITECTURE.md) for how the pieces fit, [docs/decisions.md](docs/decisions.md) for why, and [docs/known-gaps.md](docs/known-gaps.md) for where help is useful. Coding agents follow [AGENTS.md](AGENTS.md), which holds the same rules in more detail.

## What you can work on without an AI client

Most of the code needs none. The rules, the modules, the web app and the fake board run and test with Node alone. Only two things need more: a change to a playbook, which you should try in a real AI client, and `ai-round.mjs`, which costs money. Leave `ai-round.mjs` to the maintainer and say in the pull request that it was not run.

## Set up

To work on Shukatsu you need Node.js 24.15.0 or later, though the published package runs on 24.4.1 and later, and pnpm (the version in `package.json`'s `packageManager` field). Shukatsu is developed on macOS. To try the packed package on another system, run `node test/platform/smoke.mjs <shukatsu-x.y.z.tgz>` there.

```sh
pnpm install
pnpm --filter @shukatsu/web build
pnpm --filter @shukatsu/e2e exec playwright install chromium
export SHUKATSU_HOME="$(mktemp -d)"
node apps/api/bin/shukatsu.js doctor
```

The build gives `shukatsu open` a web app to serve. Chromium is for the browser tests and the verification skill.

Always point `SHUKATSU_HOME` at a scratch folder while you develop, so your own data folder is never touched.

To try your checkout in an AI client, point the client at the checkout's bin, not at `pnpm`. Name the scratch folder in the command. A variable you export does not reach the server in every client, and without it the server opens your real `~/Shukatsu`.

```sh
claude mcp add shukatsu -e SHUKATSU_HOME=/path/to/scratch -- node /path/to/checkout/apps/api/bin/shukatsu.js mcp
codex mcp add shukatsu --env SHUKATSU_HOME=/path/to/scratch -- node /path/to/checkout/apps/api/bin/shukatsu.js mcp
```

To work on the web app, run `SHUKATSU_NO_BROWSER=1 SHUKATSU_PORT=4318 node apps/api/bin/shukatsu.js open` in one terminal and `pnpm dev:web` in another. Vite serves the app on :5173 and proxies `/api` to the server. The page needs the launch key: read `key` from `$SHUKATSU_HOME/run.json` and open `http://localhost:5173/#k=<key>`.

These settings help while you develop:

| Variable | What it does |
| --- | --- |
| `SHUKATSU_HOME` | The data folder. Always a scratch folder |
| `SHUKATSU_NO_BROWSER=1` | `open` and `open_app` start the server and open no browser |
| `SHUKATSU_OPENER` | A program to run instead of the system's opener. It gets the launch file's path |
| `SHUKATSU_PORT` | The web server's port. Left out, the system picks one |
| `SHUKATSU_CHROME` | The Chrome or Chromium that prints PDFs, when it is not in its usual place |
| `SHUKATSU_WEB_DIR` | Another build of the web app to serve |

If you open the checkout in Claude Code, `.claude/settings.json` adds one hook. It runs `scripts/hooks/no-owner-browser.mjs` before each shell command and refuses the ones that would open your own browser.

## Run the checks

CI runs these four commands. Run them before you push.

| Check | Command |
| --- | --- |
| Tests: Vitest for `apps/api` and `packages/shared`, then `node --test` for the fake board, the hooks, two processes at once and the packed package | `pnpm test` |
| Types | `pnpm typecheck` |
| Biome, then `scripts/check-*.ts` (comments, retired behaviour, browsers, agent files) | `pnpm check` |
| The generated playbooks and plugin files match their source | `pnpm plugin:check` |

`pnpm fix` applies Biome's fixes. `pnpm plugin:build` regenerates the plugin files after you edit `packages/shared/playbooks/*.md`.

## Write the test first

Write the test, run it, and watch it fail for the reason you expect. Then write the code. Test what a caller can see: a tool's result, a stored row, a screen. A test of a pure rule lives next to the rule in `packages/shared/src/rules/`. `apps/web` has no unit tests: a screen is tested in `e2e/tests/` and in the verification skill, whose steps live in `.claude/skills/verify-shukatsu/`. A test that needs two processes uses the seams in `apps/api/src/lib/db/testing.ts`.

For a bug, first write a test that fails because of the bug. Fix the cause where the state first went wrong. Then break your fix on purpose once and check that the test catches it.

## Verify in the real app

After any change to `apps/web`, `apps/api` or `packages/shared`, run the verification skill:

```sh
node .claude/skills/verify-shukatsu/verify.mjs
```

It starts `shukatsu open` on a scratch data folder, drives the app in Playwright's Chromium, writes data through `shukatsu mcp`, and prints `PASS` or `FAIL` per feature. Screenshots and a report land in `.verify-runs/`. Add `--viewport=375x812` for a phone and `--theme=dark` for dark mode. Look at the screenshots of the screens you changed. The `cvs` feature prints a CV, so it needs Google Chrome.

Never open your own browser from a test or script. Use Playwright's bundled Chromium, and start Shukatsu with `SHUKATSU_NO_BROWSER=1` or `SHUKATSU_OPENER`.

The browser tests in `e2e/` cover the app and the playbooks' page scripts. CI does not run them:

```sh
pnpm --filter @shukatsu/e2e e2e
```

## Change a playbook

A playbook is a prompt, so no unit test proves it. Edit the file in `packages/shared/playbooks/`, run `pnpm plugin:build`, and try it in an AI client on a scratch data folder with invented data. Say in the pull request how many sessions you ran and what each one did, the bad ones too. Keep the text short, because every line is read in every round. When a rule must hold, put it in the server as well.

## Score a round on the fake board

A change to the submit gate, the rules or the round tools must keep a round clean. `test/fake-board/` is a local job board with five sites and planted traps. Its [README](test/fake-board/README.md) has every command.

```sh
node test/fake-board/server.mjs &
report="$(mktemp -d)/round-report.json"
SHUKATSU_HOME="$(mktemp -d)" sh -c 'node test/fake-board/seed.mjs && node test/fake-board/dry-run.mjs "$0"' "$report"
node test/fake-board/score.mjs "$report"
kill %1
```

This dry run claims three jobs without an AI. It proves the board, the seed and the scorer agree.

`score.mjs` prints the four round numbers: duplicate applications, rule breaks, applications without a saved posting, and the share of jobs that needed the user, per site. It exits 1 when any of the first three is above zero.

To check that the tests would notice a broken gate, `scripts/mutate-gate.ts` breaks one guard at a time and runs the tests. It matches exact source text, so after you edit the gate run `node scripts/mutate-gate.ts --check --out <file.md>`, which only checks that every mutation still finds its text.

## Rules and what enforces them

The table in [AGENTS.md](AGENTS.md#rules-and-what-enforces-them) lists each project rule and the check that enforces it. When a review catches the same mistake twice, add a rule and a check for it in the same change. When you replace behaviour, add a row to `RETIRED` in `scripts/check-retired.ts`, so nothing keeps describing the old behaviour.

## Propose a dependency

Shukatsu adds no dependency without the maintainer's approval. Open an issue first and give:

- What the dependency does and why a Node built-in or a few lines of code cannot do it.
- Its licence, install size and the exact version you would pin.
- What you tried without it, and the evidence (a test, a measurement) that it is worth the size.

The npm package ships as one bundle with no dependencies, so every new dependency also lands in `THIRD-PARTY-LICENSES.txt`.

## Release a version

Only the maintainer releases. A published npm version can never be replaced.

1. Set the version in `package.json` and `apps/api/package.json`, and in every `shukatsu@<version>` in the README and SECURITY.md. Run `pnpm plugin:build`, then `node scripts/check-release.ts v<version>`.
2. Merge to `main`, then push the tag `v<version>` on that commit. `.github/workflows/release.yml` runs the checks, builds the package and the desktop extension, stages the package on npm and drafts the GitHub release.
3. Approve the package under **Staged Packages** on npmjs.com, with two-factor sign-in. Do it soon: the plugin on `main` already asks for the new version.
4. When `npx -y shukatsu@<version> doctor` works, publish the draft release. That also deploys the site, which until then stays at the old version.

npm trusts this repository's `release.yml`, so no npm token is stored on GitHub.

## Commits and pull requests

- Write commit subjects as `type(scope): subject`, for example `fix(claim): block a repost under a new job id`. Types are `feat`, `fix`, `docs`, `test`, `refactor`, `chore` and `build`.
- The commit body says why the change is needed and what it changes. Record the reason for a change there. Add an entry to [docs/decisions.md](docs/decisions.md) only for a choice someone else would otherwise propose again.
- Update the documents a change makes wrong, in the same pull request: this file, ARCHITECTURE.md, SECURITY.md, `docs/` and the README. Delete a line in `docs/known-gaps.md` when you close it.
- Keep one change per pull request. Fill in the pull request template, including how you verified the change.
- Comments in code are one short line that says why. `pnpm check` fails on section banners and on new multi-line comments.
- Never commit a real person's data. Tests and fixtures use invented people and companies.
