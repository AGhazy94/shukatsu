# Every page at every size

Every built page, with real data written through the MCP door, at 375, 768, 1024 and 1440 px in light and dark: one full-page screenshot each (dialogs at the viewport, since a modal's backdrop covers only the viewport), one contact sheet per page, and layout probes. It is the regression net for overflow, clipped text and the hanging labels from 1024 px; the eyes on the sheets are still the reviewer's.

## Sub-features

- `not-connected`: a window without the key, before any launch.
- `onboarding`: "Start from your CV", then the upload of `apps/api/test/fixtures/cv/one-column.pdf` ("Confirm what we read"), "Do you have other CVs?" with its error, "Choose your job sites", then "Set up your AI".
- `first-rules`: Today with "No rules yet" (`today-setup-needed`), then the Rules page as a first draft (`rules-first`).
- `data-from-the-ai`: MCP `make_cv` after `save_profile`, five résumé files (one Arabic label, one very long file name), `save_rules`, three saved jobs (one Arabic, one with a very long title and URL), two past applications, a finished round on LinkedIn and Wuzzuf with a stopped site, three unconfirmed claims (one in the round, two outside it, one of those Arabic), a round in progress, three answers (one Arabic), and a guide waiting for review.
- `today`, then the "No" form of a claim (`today-not-sent`).
- `profile`, then four of its sections open at once with a refused phone (`profile-edit`).
- `tracker`, its Move dialog (`tracker-move`) and Posting dialog (`tracker-posting`).
- `application`: the job with the long title; `application-applied`: a past application with the day the person applied.
- `rules`, the titles editor (`rules-edit-titles`), the repeat-companies editor (`rules-edit-repeat-companies`), and the posting-language editor with its error (`rules-edit-language-error`).
- `answers`, and a replacement with writing marks (`answers-writing-marks`).
- `cvs` with its résumé files, and its facts open, and the PDF preview (`cvs-preview`).
- `sites` with the guide waiting for review open.
- `settings`, the import dialog and the delete dialog.
- `not-found`.
- `no-page-scrolls-sideways`: fails if any shot's document is wider than the viewport, or any box outside a scroller leaves the screen.

## How to get to it (user POV)

- The launch link, the nav (the Menu below 960 px), the row actions, Edit and Replace buttons, Preview, Import a file, Delete everything.

## Driving it with verify.mjs

```sh
node .claude/skills/verify-shukatsu/verify.mjs viewports          # about a minute
node .claude/skills/verify-shukatsu/verify.mjs viewports --keep   # leaves the seeded instance up for a keyboard or screen-reader walk
```

Evidence: `viewports/sizes/<page>-<width>-<theme>.png`, `viewports/sizes/sheet-<page>.png` (light on top, dark below, each column cut at 1600 px), and `viewports/sizes/findings.json` (per shot: overflow in px, boxes off screen, text clipped by its own box).

## Gotchas

- The theme is switched by setting `data-theme` and the media query on the page, not through Settings, so the Appearance radios still show the cookie's theme in dark shots.
- A guide waiting for review is already open; clicking its summary would close it.
- Rows on a mouse screen keep their actions at opacity 0 until hover or focus, so the shots show an empty actions column; touch screens show them.
