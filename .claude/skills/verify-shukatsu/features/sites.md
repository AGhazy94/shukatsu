# Sites

Every site a round can search, built-in and added, each a disclosure with its guide: search address, search words, date filters, where the posting date shows, what is left to the user, URL parameters with the date each was verified, the job-id examples, pages, notes, sources and the test search. A guide waiting for approval opens by itself and lists what changed since the version before it (`describeGuideChange` in `packages/shared/src/rules/guide-changes.ts`); only the app approves it. Each site has a "Search <site> in rounds" box: off, a round started for every site leaves it out.

## Sub-features

- `built-in-sites`: the six built-in sites say "Guide approved"; LinkedIn opens to its search address and job-id examples.
- `choose-the-first-sites`: all six start "off for rounds" and "Choose your sites" says rounds have nothing to search; ticking LinkedIn and Bayt and "Save my sites" turns exactly those on, and the question goes.
- `guide-waiting-for-review`: MCP `save_site_guide` (new site "Gulf Talent Board" on `board.jobs.example`) shows "Ready for your review" with the seal, "1 need you" by the section name, "First guide for this site", the source link (new tab) and every job-id example.
- `changed-guide-shows-its-changes`: a second `save_site_guide` lists "Parameter “page” added", "Paging notes changed", "Steps left to you: now sign in and CAPTCHA".
- `approve`: "Approve this guide": the site says "Guide approved", the seal count goes; `site_guides` has version 2 approved and version 1 still `needs_review`.
- `turn-a-site-off-for-rounds`: unticking "Search Bayt in rounds" says "Rounds skip this site until you turn it back on." and "off for rounds"; `sites.enabled` is 0; MCP `start_round` with `all_enabled` searches the approved site and lists Bayt nowhere.

## How to get to it (user POV)

- Nav `Sites` (the Menu below 960 px).

## Driving it with verify.mjs

Preconditions: empty scratch home; onboarding skipped.

- `node .claude/skills/verify-shukatsu/verify.mjs sites`.
- A site is `main details` whose `summary` has its name; open it by clicking the summary.
- Database: `sites` (`enabled`, `searched_through`), `site_guides` (`version`, `review`).

## Gotchas

- `save_site_guide` refuses a guide whose job-id rule misses one of its examples (`job_id_rules_failed`); the journey's guide uses `/jobs/(\d+)` and two URL forms of job 314.
- `start_round` needs rules first (`not_onboarded`), so the last step saves them through MCP.
- A round already open keeps its sites; turning a site off only changes the next `all_enabled` round.
