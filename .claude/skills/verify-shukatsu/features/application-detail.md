# Application detail

One application's page: title, company, stage and the day the person applied, deadline, links, the stage history with who made each change, and the saved posting shown as text only. The user moves the stage here, and a page that is out of date never overwrites a newer change.

## Sub-features

- `open-from-tracker`: the title link in the tracker opens `/tracker/<id>`; the job link opens in a new tab; history shows "By your AI".
- `posting-is-text-only`: posting text containing `<b>not html</b>` shows those characters literally and creates no `<b>` element; the database holds it verbatim.
- `move-to-applied`: "Move to: Applied" then "Move" says "Moved to applied.", adds "Saved to applied" to history, shows "Applied" with today's date beside the stage, and stores `stage=applied`, `stage_actor=user`, `applied_proof=user_said`, two stage events.
- `move-to-interview`: a second move stores `interview`.
- `stale-page-does-not-overwrite`: the AI moves the job to Offer while the page still shows Interview; the user's "Rejected" is refused with "This application changed since the page loaded.", the page shows Offer, and the database keeps `offer`.

## How to get to it (user POV)

- A title link in the Tracker; "Open in tracker" on Today; `open_app` with view `application:<id>` from the AI.

## Driving it with verify.mjs

Preconditions:

- Empty scratch home; onboarding skipped; one job saved by MCP `save_job` ("Lumen Grid / Frontend Engineer", posting text with `<b>not html</b>`).

- **Open.** `node .claude/skills/verify-shukatsu/verify.mjs application-detail`: nav `Tracker`, click link `Frontend Engineer`. URL `/tracker/<id>`, `main h1` `Frontend Engineer`, `Lumen Grid` visible, the link `https://jobs.example/lumen/1` has `target=_blank`, text `By your AI`.
- **Text only.** `<b>not html</b>` visible as text; `main b` with "not html" count 0; `postings.text` contains the marker.
- **Move.** Select `Applied` in `Move to`, click button `Move`: status `Moved to applied.`, text `Saved to applied`; the row and `stage_events` as listed above. Repeat with `Interview`: status `Moved to interview.`.
- **Stale page.** Read `revision`, MCP `update_stage` to `offer` with it; on the unchanged page select `Rejected`, click `Move`: alert text `This application changed since the page loaded.`; database stage `offer`; `Offer` visible.

## Gotchas

- From `saved` only `applied` (and `submitting`, which is the AI's) is offered; later stages appear after the first move.
- A job in `submitting` shows a note instead of the move form; it cannot be reached until `claim_application` is served.
- After a stale refusal the select keeps the user's choice; the screenshot shows it next to the refreshed Offer tag, which is expected.
