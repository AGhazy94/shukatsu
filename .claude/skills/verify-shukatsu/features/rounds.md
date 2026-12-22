# Rounds on Today

Round history lives on Today under "Rounds", newest first: a round in progress lists each site as searching, finished or stopped; the last finished round shows its totals and a report per site; older rounds fold to their totals. A site's report has its window, sent (in the seal), skipped, blocked, unconfirmed, left for the user, the share of jobs that needed the user with a meter and the kinds of help, and "Why N jobs were not sent" with each reason. A stopped site shows "Stopped" instead of its counts; its help share and reasons still show. Days no search covered are listed. Read from `GET /api/rounds`.

## Sub-features

- `empty`: "No rounds yet" with "Run a shukatsu round".
- `round-in-progress`: MCP `save_rules`, `start_round` for LinkedIn and Wuzzuf with a 7-day look-back: "Round in progress" with two sites "searching".
- `finished-report`: on LinkedIn, two `claim_application` in the round, one `confirm_application` with help `captcha`, one left unconfirmed, the same job claimed again (blocked); `finish_site` searched. On Wuzzuf, `skip_job` twice (title, pay), `finish_site` stopped for sign-in; `finish_round`. Today shows "Last round", "1 of 2 … jobs needed you", the meter "50% of jobs on LinkedIn needed your help", "CAPTCHA ×1", Wuzzuf "0 of 2 jobs needed you" (its two skips count) and "Stopped" with "Not finished: you were signed out.", and the reasons behind each "Why … not sent". The round is `finished`; Wuzzuf's `searched_through` stayed NULL.
- `older-rounds-fold`: a second round finished at once: one "Last round", the first round folded to a summary with "1 sent"; two rounds stored.

## How to get to it (user POV)

- The launch link (`to=today`), the `Today` nav link or the logo.

## Driving it with verify.mjs

Preconditions: empty scratch home; onboarding skipped.

- `node .claude/skills/verify-shukatsu/verify.mjs rounds`.
- Scope to `region "Rounds"`; "searching" is matched exactly, since the site lines also say "Searching".
- Database: `rounds` (`status`), `round_sites`, `sites.searched_through`, `screenings`.

## Gotchas

- Claims must pass the gate: the rules target "Frontend Engineer", so every claimed job uses that title.
- The same job claimed after it was confirmed is blocked as "Already applied"; before that it would be "Waiting for you to settle".
- An open round is read again every 15 s; the journey reloads instead of waiting.
