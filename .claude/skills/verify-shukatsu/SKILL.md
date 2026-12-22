---
name: verify-shukatsu
description: Drive the real Shukatsu local web app (served by `shukatsu open`) in Playwright the way a user does, with data written through the AI's own MCP door, and prove each feature from screenshots and the scratch SQLite database. Use after any change to apps/web, apps/api or packages/shared, at the end of every milestone, or when asked to verify, smoke-test or screenshot the app.
---

# Verify Shukatsu

One command launches a scratch instance per feature, drives it, checks side effects and tears it down:

```sh
node .claude/skills/verify-shukatsu/verify.mjs                 # every feature
node .claude/skills/verify-shukatsu/verify.mjs tracker settings # some features
node .claude/skills/verify-shukatsu/verify.mjs --help
```

It prints `PASS` or `FAIL` per feature, then the report path, and exits 1 on any failure. Features: `first-run`, `today`, `tracker`, `application-detail`, `settings`, `onboarding`, `profile`, `first-rules`, `rules`, `answers`, `cvs`, `sites`, `rounds`, `rules-editors`, `viewports` (every page at 375, 768, 1024 and 1440 px, light and dark). Each is mapped in [features/](features/README.md). Run from any folder; paths resolve from the script.

Flags: `--keep` (leave the last feature's server up), `--no-build` (serve `apps/web/dist` as it is), `--headed`, `--viewport=375x812` (drives the Menu and the stacked tracker; default `1440x900`), `--theme=dark` (sets the app's theme cookie; default `light`).

## Launch

Per run, in a fresh `mkdtemp` folder under the OS temp dir (`shukatsu-verify-*`):

1. Builds the web app into `<tmp>/web` with `pnpm --filter @shukatsu/web exec vite build --outDir <tmp>/web` (under 1 s), so the run sees the current source and never touches `apps/web/dist`. The log is `web-build.log` in the evidence folder.
2. Per feature, starts `node apps/api/bin/shukatsu.js open` with `SHUKATSU_HOME=<tmp>/<feature>/home`, `SHUKATSU_OPENER=<tmp>/<feature>/opener.sh` (a script that only appends the path it is given to `opened.log`, in place of `open`), `SHUKATSU_PORT=0` (the OS picks a free port, so no race) and `SHUKATSU_WEB_DIR=<tmp>/web`. The server gets its own process group; its stderr goes to `server.log`.
3. Ready means `run.json` exists in the home and `GET /api/ping` with header `Authorization: Bearer <key>` answers 200. Port and key come from `run.json`.
4. Starts `node apps/api/bin/shukatsu.js mcp` on the same home and speaks MCP JSON-RPC over stdio to it. That is how jobs, stage changes and the profile arrive, exactly as the user's AI sends them. Every call and its outcome is in `mcp-calls.json`.

## Doctor

Runs after every launch; a failing doctor fails the feature before any driving. For a server left by `--keep`:

```sh
node .claude/skills/verify-shukatsu/verify.mjs doctor .verify-runs/<stamp>
```

It checks, read-only: `run.json` readable; its pid alive and equal to the pid this run started; the port's listener (by `lsof`) is that pid; ping answers 200 with the key and 401 without it; `/api/status` reports the version in `apps/api/package.json`; `GET /` serves the built page; the home is `0700`, `shukatsu.db` and `run.json` are `0600`.

## Drive

Playwright comes from `e2e/node_modules` (no new dependency); its full Chromium, headless (`channel: "chromium"`), because the headless shell draws no PDF in the CV preview. First run opens the `launch-<hex>.html` file `shukatsu open` handed its opener, which forwards to `http://127.0.0.1:<port>/#k=<key>&to=today`; the other features open that link directly. From there only clicks and types by role and label: nav links `Today`, `Tracker`, `Profile`, `Rules`, `Answers`, `CVs`, `Sites` and `Settings` (the `Menu` below 960 px), `I have no CV, skip`, `Skip for now`, `Search company or title`, `Stage`, `Move to` / `Move`, `Export to a file`, `Import a file` / `Choose a file and replace`, `Delete everything` with the `to confirm` field. The exact recipe per feature is in `features/`.

Data the user cannot type into the web app (jobs, AI stage moves, work history, site guides, rounds and claims), and a profile, rules or sites a journey only needs in place, goes through MCP `save_job`, `update_stage`, `get_profile`, `save_profile`, `save_rules`, `save_sites`, `read_cv`, `make_cv`, `find_answer`, `save_answer`, `save_site_guide`, `start_round`, `claim_application`, `confirm_application`, `skip_job`, `finish_site`, `finish_round`, never through `/api/tools/*` or any internal endpoint.

## Evidence

`.verify-runs/<UTC stamp>/` at the repo root (gitignored):

- `report.json`: overall `ok`, viewport, and per feature its doctor checks, steps (each with a screenshot path, and the error and URL when it failed), named checks with details, page errors, console errors, server pid and port, and the shutdown result.
- `<feature>/NN-<step>.png`: one full-page screenshot per step, after the step's action; `NN-<step>-FAILED.png` on failure.
- `<feature>/server.log`, `<feature>/mcp-calls.json`, and for settings the exported `.db` and the refused `not-an-export.db`.

Proof standards: every step does the user action and then asserts the screen and the stored state. Side effects are read from the scratch `shukatsu.db` with `node:sqlite` in `readOnly` mode, one short-lived handle per query, and from the file system (modes, leftover temp files, the exported file opened as SQLite). An uncaught page error fails the feature. The run never reads or writes `~/Shukatsu`.

## Cleanup

After each feature: SIGINT to the server's own pid (it removes `run.json`; the report records `stillRunning` and `runJsonLeft`, and either fails the feature), SIGKILL after 5 s, the MCP child closed through stdin, then its scratch folder removed. At the end the temp root goes. Ctrl+C on the script does the same. Nothing is killed by name. Evidence in `.verify-runs/` is never removed.

With `--keep`, the last feature's server stays up (only if it passed) with its temp root, and the script prints its launch URL plus the `doctor` and `stop` commands:

```sh
node .claude/skills/verify-shukatsu/verify.mjs stop .verify-runs/<stamp>
```

`stop` refuses unless `run.json` still names the kept pid, then SIGINTs that pid and removes the temp root. Check with `ps -p <pid>`.

## Maintaining it

When a screen, label or route changes, update the feature file and its function in `FEATURES` in `verify.mjs` together. If a journey fails because the app is wrong, report it; never weaken the journey to pass. For upkeep, read `/pstack:maintain-verification-skill`.
