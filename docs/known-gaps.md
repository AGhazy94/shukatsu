# Known gaps

Where Shukatsu falls short today. Each line is a good place to help. Open an issue before a large change, and see [CONTRIBUTING.md](../CONTRIBUTING.md) for what a change needs. When you close a gap, delete its line in the same change.

## Rounds

- **The AI's word that a search is finished.** `finish_site` refuses `searched` while a title or a place is missing, but it cannot tell whether the AI read each search to its last page.
- **A draft for a form that never went out is lost.** Letters and essay answers are stored only after a submit.
- **A click refused before the claim** is recorded as skipped, not as left for the user.
- **The daily cap counts claims, not applications sent.** A claim that ended without a submit still uses a place, and so does a job on a LinkedIn listing whose form is on the employer's site.
- **`http` and `https` forms of one address are two keys.** The company-and-title check usually catches the repeat. Fold the lookup, not the stored rows: open asks point at the stored keys.
- **A long posting is skipped.** Text over 100,000 characters is never cut, so the job is skipped and the user told.

## The gate

- **Which stack leads.** A posting that names a refused stack and a wanted one in the same sentence passes. Whether the refused one leads is left to the AI.
- **Untargeted titles.** The AI may claim one with a reason. The user sees the reason only in the report.
- **Data-collection listings.** The warning reads the posting's own words, so a listing that hides its purpose is missed.
- **The gate catches every trap on the fake board today.** So the board no longer finds new faults on its own. New traps, taken from real postings and rewritten with invented companies, are welcome.

## Site guides

- **Guides age.** LinkedIn, Wuzzuf, Bayt and Naukrigulf were tested on 2026-12-20. Indeed and Tanqeeb are written from notes and marked `not_tested`. Each parameter in `apps/api/src/modules/sites/builtin-guides.ts` has its last-verified date.
- **Most pacing values are guesses.** Only LinkedIn's 10 seconds rests on observed rounds.
- **Two playbooks are missing.** `get_playbook` lists `site_research` and `cv`, and answers that they arrive in a later version.
- **Few public feeds.** `find_jobs` reads Himalayas, Jobicy and Remote OK, and the Greenhouse, Lever and Ashby boards of watched companies.

## The app

- **No way to delete one CV.** Only "delete everything" removes a CV file.
- **Printed letters stay.** `letters/` is emptied only by "delete everything".

## Platforms

- **macOS only.** The Windows and Linux openers exist and are untested. Finding Chrome on its own works only on macOS, and elsewhere needs `SHUKATSU_CHROME`. The desktop extension lists macOS alone.

## Tests

- **CI prints no PDF.** It runs on Linux and sets no `SHUKATSU_CHROME`, so the CV and letter tests that print are skipped.
- **CI does not run the browser tests** in `e2e/` or the verification skill. Run them yourself.
- **No AI runs in CI.** Playbook changes are checked by paid sessions by hand, usually once or a few times each.
- **Not tried yet:** setup by a new user in a real browser, and the inbox check on a real mailbox or through the browser.
