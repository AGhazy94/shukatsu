# First run and onboarding

The browser opens the launch file `shukatsu open` gives its opener (the key is never in the opener's arguments), follows it to the launch link, moves the key from the address into the tab's sessionStorage and sends it as `Authorization: Bearer` on every call, and lands on onboarding until a profile or rules are saved, by the AI or by confirming a CV section. A window without the key explains how to connect.

## Sub-features

- `no-key-window`: a window opened without the key shows "This window is not connected" and no nav.
- `launch-swaps-key`: the opener got a `0600` launch file, not the key; opening that file lands on `/onboarding`; the key leaves the address bar and the page; no cookie carries the key; sessionStorage holds it.
- `data-folder-shown`: onboarding shows "Runs on this computer only" and the data folder path; the folder and subfolders are `0700`, the database `0600` and empty.
- `skip-to-today`: "I have no CV, skip" leads to "Choose your job sites"; "Skip for now", then "Go to Today": Today with "No rounds yet".
- `reload-keeps-session`: a reload stays on Today with the nav, without the key.
- `home-stays-on-onboarding-until-profile`: `/` sends to onboarding while there is no profile or rules, even after a saved job; after the AI's `save_profile`, `/` sends to Today.

## How to get to it (user POV)

- Run `shukatsu open`, or ask the AI to open the app (`open_app`); the browser opens `/#k=<key>&to=today`.
- Typing the address `http://127.0.0.1:<port>/today` into a new window (no key), with no other Shukatsu tab open in that browser; an open connected tab hands its key over.

## Driving it with verify.mjs

Preconditions:

- Empty scratch home; doctor passed.

- **Window without the key.** `node .claude/skills/verify-shukatsu/verify.mjs first-run` opens `/today` in a second page: heading `This window is not connected`, text `shukatsu open`, no `navigation "Main"`.
- **Launch.** The first line of `opened.log` is an `.html` path without the key, mode `600`; `page.goto` its `file://` URL: URL is `<origin>/onboarding`, `main h1` is `Start from your CV`, neither the URL nor the HTML contains the key; no context cookie carries the key, and `sessionStorage` holds it.
- **Data folder.** Text `Runs on this computer only` and the home path (with `~` when under the home directory) are visible; `stat` gives `700` on the home, `resumes`, `cvs`, `postings`, and `600` on `shukatsu.db`; `SELECT count(*) FROM applications` is 0.
- **Skip.** Click button `I have no CV, skip`, button `Skip for now`, link `Go to Today`: `main h1` is `Today`, heading `No rounds yet` visible.
- **Reload.** `page.reload()`: still `Today`, the nav (or `Menu`) visible.
- **First run ends with a profile.** Go to `/`: lands on `/onboarding`. MCP `save_job` for "Lumen Grid": `/` still lands on `/onboarding`. MCP `get_profile {parts:["identity"]}` then `save_profile` with `fullName` "Mona Ali": `/` lands on `/today`.

## Gotchas

- The first run ends on a saved profile or rules (`hasStarted` in `modules/profile/profile.service.ts`), not on a saved job; `routes/home.tsx` says the same. If that rule changes, update this step and say so; do not loosen it to accept both.
- The key cannot be read back from the page by design; the script keeps it from `run.json` and never writes it to the report.
- The CV upload and the confirm steps are driven in [onboarding](./onboarding.md).
