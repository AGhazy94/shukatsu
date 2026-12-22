# Shukatsu verification map

The maintained source for verifying what a Shukatsu user sees in the local web app. Read this index, then the feature file, then run its journey with `verify.mjs`.

## Baseline preconditions

- Node 24.15 or later, `pnpm install` done, Chromium installed for Playwright (`pnpm --filter @shukatsu/e2e exec playwright install chromium` if missing).
- Each feature starts on its own empty scratch `SHUKATSU_HOME`, a fresh `shukatsu open` on an OS-picked port, and a fresh browser context at 1440 x 900.
- The doctor passes before any driving: our pid, our port, ping with our key.
- Never drive the user's own instance or `~/Shukatsu`.

## Driving conventions

- Enter through the launch link `/#k=<key>&to=today`, then only by role and accessible name.
- Data a user would get from their AI arrives through MCP over stdio (`shukatsu mcp`), never through `/api/*`.
- All people, companies and URLs are synthetic (`jobs.example`).

## Proof and skip reporting

- A screenshot after every step; a `-FAILED` screenshot with the URL and error when a step fails.
- Every mutation is checked in the scratch database (read-only `node:sqlite`) or on disk, besides on screen.
- A feature that stops at a failed step reports the step and its reason; later steps are not run and not claimed.

## Feature entry contract

Each file: an H1, one paragraph, then `Sub-features`, `How to get to it (user POV)`, `Driving it with verify.mjs`, `Gotchas`.

## Features

- [First run and onboarding](./first-run.md): the launch link, the key swap, the window without a key, the data folder, skip, and when the first run ends.
- [Today](./today.md): what setup still needs, what needs the user, settling unconfirmed claims, deadlines in the next 14 days, and the way into the tracker.
- [Rounds on Today](./rounds.md): a round in progress, the last round's report per site with the help share, older rounds folded.
- [Tracker](./tracker.md): every application, search, stage filter, Arabic text, and the Posting and Move row actions.
- [Application detail](./application-detail.md): the saved posting, links, history, moving the stage, and a stale page.
- [Onboarding from a CV](./onboarding.md): the upload, refused files, confirming identity and skills into the profile, other CVs with their job titles, choosing the job sites, and setting up the AI.
- [Profile](./profile.md): every section edited in the app, the three answers for a personal detail, a refused value, and a stale page that keeps both changes.
- [First rules](./first-rules.md): the rules set in the app before any exist: nothing picked for the user, a draft, one save.
- [Rules: years asked, stack, remote places, job types, posting language, repeat companies](./rules-editors.md): the editors the gate screens with and their history lines.
- [Sites](./sites.md): choosing the first sites, built-in and added sites, a guide waiting for review with its changes, approving it, and turning a site off for rounds.
- [Rules](./rules.md): the rules in force, editing titles and the avoid list, checking a posting, apply mode, the history and a stale page.
- [Answer bank](./answers.md): saved answers, search, replace, the writing marks while editing, delete with Undo, and the "just this time" promise.
- [CVs](./cvs.md): the uploaded résumé files and the job titles each is sent for, a draft from `make_cv`, the facts it prints, the PDF preview, approving it, and the `open_app` link to one CV.
- [Settings: export, import, delete](./settings.md): the data folder, export to a file, import round trip, a refused import, delete everything.
- [Every page at every size](./viewports.md): every built page at 375, 768, 1024 and 1440 px in light and dark, contact sheets, and a check that nothing scrolls sideways.
