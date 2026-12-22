# Today

Today lists what needs the user: unconfirmed submissions first, each settled right there ("Yes, it was sent", or "No" with the reason), then deadlines in the next 14 days, soonest first, each with a link into the tracker. Round history is mapped in [rounds.md](./rounds.md).

## Sub-features

- `setup-still-needed`: with no rules and no site on, "No rules yet" and "No job sites chosen", each with a link to its page.
- `empty`: with rules and a site, "Nothing needs you right now." and the copyable prompt "Run a shukatsu round".
- `deadline-within-14-days`: a deadline 3 days out shows with its label and "in 3 days"; one 30 days out and one 2 days past do not show.
- `open-in-tracker`: "Open in tracker" opens that application's page.
- `submitted-unconfirmed`: two `claim_application` outside a round (one Arabic company): two "Submitted, unconfirmed" items, the company in `<bdi>`.
- `settle-as-sent`: "Yes, it was sent": "Marked as applied."; the row is `applied` by `user` with proof `user_said`.
- `settle-as-not-sent`: "No", then "Mark as not sent" with no reason says "Choose why nothing was sent."; "The posting had closed" with a note: "Marked as not sent."; the row is back to `saved` by `user` with `not_submitted = posting_closed`; after a reload nothing is unconfirmed.

## How to get to it (user POV)

- The launch link (`to=today`), the `Today` nav link, or the Shukatsu logo.

## Driving it with verify.mjs

Preconditions:

- Empty scratch home; onboarding skipped.

- **Setup.** Links `Set your rules` (`/rules`) and `Choose your sites` (`/sites`) in region `Needs you`.
- **Empty.** MCP `save_rules` and `save_sites`, reload. `node .claude/skills/verify-shukatsu/verify.mjs today`: text `Nothing needs you right now.` and `Run a shukatsu round` visible.
- **Deadlines.** MCP `save_job` three times: "Nile Cloud" due in 3 days less an hour, `what` "Take-home test"; "Lumen Grid" due in 30 days, "Final round"; "Delta Works" due 2 days ago, "Missed call". Reload: `Take-home test` and `in 3 days` visible; `Final round` and `Missed call` absent; the database holds three deadlines.
- **Into the tracker.** Click link `Open in tracker`: URL `/tracker/<id of Nile Cloud>`, `main h1` `Frontend Engineer`, `Nile Cloud` visible.
- **Settle.** MCP `claim_application` twice with origin `elsewhere`; nav `Today`; buttons `Yes, it was sent`, `No`, `Mark as not sent`; select `Why was nothing sent?`, field `Note (optional)`.

## Gotchas

- "Submitted, unconfirmed" needs a job in `submitting`, which only `claim_application` makes; the gate needs rules first and a title the rules target.
- A settled item moves to the top of the list with what was recorded, until the page is left or reloaded.
- Days are rounded up (`daysUntil`), so the 3-day deadline is set an hour short of 3 days to read "in 3 days".
- The date line under the title is the machine's local date and is not asserted.
