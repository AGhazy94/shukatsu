# Tracker

The tracker lists every application with its stage, deadline and date (the day the person applied, or the last change of a job not applied to yet), newest first, filters by text and stage (both kept in the URL), and isolates Arabic text so it reads correctly inside English lines.

## Sub-features

- `empty`: "No applications yet" before anything is saved.
- `rows-from-the-ai`: three jobs saved by the AI appear as title links, one with an Arabic title and company inside `<bdi>`.
- `search`: typing "lumen" sets `?q=lumen` and leaves only Lumen Grid; "zzzz" shows "Nothing matches"; clearing removes `q`.
- `row-actions-on-hover`: back on every stage, a row's "Posting" and "Move" are invisible (opacity 0) until the row is hovered, then shown; on a touch screen they are always shown (the e2e spec covers that).
- `posting-dialog`: "Posting: Frontend Engineer, Lumen Grid" opens a dialog with the saved posting as text and "Open the application"; Close shuts it.
- `move-from-the-row`: "Move: Frontend Engineer, Lumen Grid", `Move to` Interview, Move: the dialog closes, "Moved to interview." shows, the row is `interview` by `user`.
- `stage-filter`: "Applied" sets `?stage=applied`; empty until the AI moves one job to applied, then only that one; "Saved" shows the other two, matching the database.
- `applied-date`: two past applications entered today show the day the person applied ("Applied 14 Mar 2026"), newest applied first, below the jobs that show today's "Updated" or "Applied".

## How to get to it (user POV)

- The `Tracker` nav link (the `Menu` below 960 px); "Open in tracker" on Today.

## Driving it with verify.mjs

Preconditions:

- Empty scratch home; onboarding skipped.

- **Empty.** `node .claude/skills/verify-shukatsu/verify.mjs tracker`: nav `Tracker`, heading `No applications yet`.
- **Rows.** MCP `save_job` for "Lumen Grid / Frontend Engineer", "Nile Cloud / React Developer", "شركة الواحة / مطور واجهات أمامية"; reload. Three rows in the database; links `Frontend Engineer`, `React Developer`, `مطور واجهات أمامية` visible; a `bdi` holds `شركة الواحة`.
- **Search.** Fill `Search company or title` with `lumen`: URL has `q=lumen`, `Frontend Engineer` visible, `React Developer` gone. Fill `zzzz`: heading `Nothing matches`. Fill empty: no `q` in the URL.
- **Stage filter.** Select `Applied` in `Stage`: URL `stage=applied`, `Nothing matches`. MCP `update_stage` moves Lumen Grid to `applied`; reload: only `Frontend Engineer`. Select `Saved`: only `React Developer` and the Arabic row; `SELECT count(*) … WHERE stage='saved'` is 2.

- **Row actions.** Select `Every stage`; hover the row (`tr` from 768 px, the stacked item below); buttons by their full names above; dialogs `Frontend Engineer` and `Move Frontend Engineer`.
- **Applied date.** MCP `save_job` with `as: { kind: "applied_by_user", appliedOn }` for "Delta Works / Platform Engineer" on `2025-11-03`, then "Marsa Digital / Data Engineer" on `2026-03-14`; reload. Five rows: Marsa Digital is the fourth and reads `Applied 14 Mar 2026`, Delta Works is the fifth, Nile Cloud reads `Updated` and today.

## Gotchas

- A day the user gives is stored as midnight UTC and shown as that calendar day in every time zone; `e2e/tests/tracker-actions.spec.ts` checks it in Los Angeles and Tokyo.
- A claim waiting to be settled has no Move: it is settled on Today.

- The page renders a table from 768 px and a stacked list below it; both are in the DOM, so locators filter on `visible: true`. Run `--viewport=375x812` to drive the stacked list and the Menu.
- Search waits 250 ms before it rewrites the URL; assert the URL, not a sleep.
- Saving a job whose URL is already recorded answers `already_recorded`, and the script treats that as a failure; every journey uses fresh URLs on its own scratch home.
