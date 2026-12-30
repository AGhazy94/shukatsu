# Known gaps

Where Shukatsu falls short today. Each line is a good place to help. Open an issue before a large change, and see [CONTRIBUTING.md](../CONTRIBUTING.md) for what a change needs. When you close a gap, delete its line in the same change.

## Rounds

- **The AI's word that a search is finished.** `finish_site` refuses `searched` while a title or a place is missing, but it cannot tell whether the AI read each search to its last page.
- **A draft for a form that never went out is lost.** Letters and essay answers are stored only after a submit.
- **A click refused before the claim** is recorded as skipped, not as left for the user.
- **The daily cap counts claims, not applications sent.** A claim that ended without a submit still uses a place, and so does a job on a LinkedIn listing whose form is on the employer's site.
- **`http` and `https` forms of one address are two keys.** The company-and-title check usually catches the repeat. Fold the lookup, not the stored rows, because a stored screening may never change. Keys come from `normaliseUrl` in `rules/identity.ts`. Lookups are `existingFor` and `sameJob` in `applications.service.ts`, `sharesUrl` in `rules/claim.ts`, and `citedAsks` in `screenings.service.ts`, whose trigger also compares the key exactly.
- **A long posting is skipped.** Text over 100,000 characters is never cut, so the job is skipped and the user told.

- **Searchers have no tool for long lists.** They put more than 150 jobs in a file. A client that cannot write files has to put them all in the report.

## The gate

- **One current salary, in one currency.** Expected pay can differ by country, current pay cannot. A form in another currency is asked about each time.

- **A pay floor covers every employment type.** The user cannot say "this floor is for full-time work, ask me about freelance", nor "ask for the posting's own minimum when it is higher than mine". The AI says so during setup.
- **Which stack leads.** A posting that names a refused stack and a wanted one in the same sentence passes. Whether the refused one leads is left to the AI.
- **Untargeted titles.** The AI may claim one with a reason. The user sees the reason only in the report.
- **Data-collection listings.** The warning reads the posting's own words, so a listing that hides its purpose is missed.
- **The gate catches every trap on the fake board today.** So the board no longer finds new faults on its own. New traps, taken from real postings and rewritten with invented companies, are welcome.

## Site guides

- **Guides age.** LinkedIn, Wuzzuf, Bayt and Naukrigulf were tested on 2026-12-20. Indeed and Tanqeeb are written from notes and marked `not_tested`. Each parameter in `apps/api/src/modules/sites/builtin-guides.ts` has its last-verified date.
- **The wait between pages is not measured per site.** Every page waits a random 1 to 3 seconds, and no real round has run at that pace yet. Wuzzuf keeps a 15 second gap.
- **One playbook is missing.** `get_playbook` lists `cv`, and answers that it arrives in a later version.
- **`site_research` has not run on a real site yet.** Its grouping test is the one used by hand on LinkedIn, Indeed and Tanqeeb on 2026-12-25.
- **Few public feeds.** `find_jobs` reads three public feeds and the boards of watched companies. [ARCHITECTURE.md](../ARCHITECTURE.md#modules-and-flows) lists the files a new one touches.

## The app

- **No way to delete one CV,** uploaded or built. An application keeps the CV it was sent with, and the database refuses to drop one in use, so a CV already sent must stay. Open question: what replaces a deleted default.
- **The profile has no history.** `save_profile` overwrites a section, and only an export brings the old one back.
- **Printed letters stay.** `letters/` is emptied only by "delete everything".

## Platforms

- **Linux and Windows are new.** Version 0.1.1 was installed, started and printed with on both (`test/platform/smoke.mjs`). No round has run there, and CI does not repeat that test. The desktop extension lists macOS alone.

## Tests

- **CI does not run the browser tests** in `e2e/` or the verification skill. Run them yourself.
- **Three gate mutations are stale.** `node scripts/mutate-gate.ts --check --out <file.md>` names DC09, DU10 and PL07: their source text changed.
- **No AI runs in CI.** Playbook changes are checked by paid sessions by hand, usually once or a few times each.
- **Not tried yet:** the whole setup done in the app by a new user.
