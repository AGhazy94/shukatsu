# Contributing to Shukatsu

This guide sets up a checkout, runs the checks, and explains what a change needs before it can merge. Read [ARCHITECTURE.md](ARCHITECTURE.md) for how the pieces fit, [docs/decisions.md](docs/decisions.md) for why, and [docs/known-gaps.md](docs/known-gaps.md) for where help is useful. Coding agents follow [AGENTS.md](AGENTS.md), which holds the same rules in more detail.

## Set up

You need Node.js 24.15.0 or later and pnpm (the version in `package.json`'s `packageManager` field).

```sh
pnpm install
export SHUKATSU_HOME="$(mktemp -d)"
node apps/api/bin/shukatsu.js doctor
```

Always point `SHUKATSU_HOME` at a scratch folder while you develop, so your own data folder is never touched.

To try your checkout in an AI client, point the client at the checkout's bin, not at `pnpm`:

```sh
claude mcp add shukatsu -- node /path/to/checkout/apps/api/bin/shukatsu.js mcp
codex mcp add shukatsu -- node /path/to/checkout/apps/api/bin/shukatsu.js mcp
```

To work on the web app, run `SHUKATSU_PORT=4318 node apps/api/bin/shukatsu.js open` in one terminal and `pnpm dev:web` in another. Vite serves the app on :5173 and proxies `/api` to the server.

## Run the checks

CI runs these four commands. Run them before you push.

| Check | Command |
| --- | --- |
| Tests: Vitest for each package, then `node --test` for the fake board, the hooks and the packed package | `pnpm test` |
| Types | `pnpm typecheck` |
| Biome, then `scripts/check-*.ts` (comments, retired behaviour, browsers, agent files) | `pnpm check` |
| The generated playbooks and plugin files match their source | `pnpm plugin:check` |

`pnpm fix` applies Biome's fixes. `pnpm plugin:build` regenerates the plugin files after you edit `packages/shared/playbooks/*.md`.

## Write the test first

Write the test, run it, and watch it fail for the reason you expect. Then write the code. Test what a caller can see: a tool's result, a stored row, a screen. A test of a pure rule lives next to the rule in `packages/shared/src/rules/`. A test that needs two processes uses the seams in `apps/api/src/lib/db/testing.ts`.

For a bug, first write a test that fails because of the bug. Fix the cause where the state first went wrong. Then break your fix on purpose once and check that the test catches it.

## Verify in the real app

After any change to `apps/web`, `apps/api` or `packages/shared`, run the verification skill:

```sh
node .claude/skills/verify-shukatsu/verify.mjs
```

It starts `shukatsu open` on a scratch data folder, drives the app in Playwright's Chromium, writes data through `shukatsu mcp`, and prints `PASS` or `FAIL` per feature. Screenshots and a report land in `.verify-runs/`. Add `--viewport=375x812` for a phone and `--theme=dark` for dark mode. Look at the screenshots of the screens you changed.

Never open your own browser from a test or script. Use Playwright's bundled Chromium, and start Shukatsu with `SHUKATSU_NO_BROWSER=1` or `SHUKATSU_OPENER`.

## Score a round on the fake board

A change to the submit gate, the rules or the round tools must keep a round clean. `test/fake-board/` is a local job board with five sites and planted traps. Its [README](test/fake-board/README.md) has every command.

```sh
node test/fake-board/server.mjs &
SHUKATSU_HOME="$(mktemp -d)" sh -c 'node test/fake-board/seed.mjs && node test/fake-board/dry-run.mjs round-report.json'
node test/fake-board/score.mjs round-report.json
```

`score.mjs` prints the four round numbers: duplicate applications, rule breaks, applications without a saved posting, and the share of jobs that needed the user, per site. It exits 1 when any of the first three is above zero.

## Rules and what enforces them

The table in [AGENTS.md](AGENTS.md#rules-and-what-enforces-them) lists each project rule and the check that enforces it. When a review catches the same mistake twice, add a rule and a check for it in the same change. When you replace behaviour, add a row to `RETIRED` in `scripts/check-retired.ts`, so nothing keeps describing the old behaviour.

## Propose a dependency

Shukatsu adds no dependency without the maintainer's approval. Open an issue first and give:

- What the dependency does and why a Node built-in or a few lines of code cannot do it.
- Its licence, install size and the exact version you would pin.
- What you tried without it, and the evidence (a test, a measurement) that it is worth the size.

The npm package ships as one bundle with no dependencies, so every new dependency also lands in `THIRD-PARTY-LICENSES.txt`.

## Commits and pull requests

- Write commit subjects as `type(scope): subject`, for example `fix(claim): block a repost under a new job id`. Types are `feat`, `fix`, `docs`, `test`, `refactor`, `chore` and `build`.
- The commit body says why the change is needed and what it changes. Record the reason for a change there. Add an entry to [docs/decisions.md](docs/decisions.md) only for a choice someone else would otherwise propose again.
- Keep one change per pull request. Fill in the pull request template, including how you verified the change.
- Comments in code are one short line that says why. `pnpm check` fails on section banners and on new multi-line comments.
- Never commit a real person's data. Tests and fixtures use invented people and companies.
