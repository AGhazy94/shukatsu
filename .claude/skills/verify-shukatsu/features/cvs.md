# CVs

"Résumé files" comes first: every uploaded file in the order it was added, with its label, its file name and the title words that send it, decided by the rule `claim_application` uses. The default says "sent when no title matches", or "also sent" when title words pick it too. Any other file nothing picks says "Never sent" with the seal, and a word a newer file also has is a note naming that file. With no default the section warns that a job whose title matches nothing gets no résumé (not driven). It says how to change the links: tell the AI, which calls `read_cv` with `titles`.

"Variants" follows: every CV the AI drafted with `make_cv`, newest first, with its target title, language and state. A draft is marked with the seal and "Draft, waiting for your review"; it opens to the lines it prints, each under the profile section it comes from, with a reworded line showing the profile's own words. Preview fetches the PDF from `GET /api/cvs/:id/pdf` with the bearer header into a blob URL in an iframe. Approve goes through `POST /api/cvs/:id/approve` (from the row or the preview); no MCP tool can approve. An approved CV says the AI can now send it.

## Sub-features

- `empty`: "No CVs yet", only when there are neither files nor built CVs.
- `draft-from-the-ai`: MCP `get_profile`, `save_profile` (identity, work history with one job of two bullets and a degree, skills), then `make_cv` with one bullet reworded, as the AI would. One `cv_variants` row in `draft`, its PDF in `cvs/` at `0600`; the row shows the draft status and the section aside "1 to review".
- `facts-it-prints`: opening "Prints 3 facts from your profile" shows the reworded bullet with "Reworded by your AI. Your profile says: …" and the saved text, the other bullet, and the section labels.
- `preview`: a fetch of the PDF route without the key answers 401; Preview opens a dialog whose iframe holds a `blob:` URL whose bytes start `%PDF-`. The screenshot shows Chromium's PDF viewer drawing the CV.
- `approve`: Approve in the dialog closes it; the row says "Approved" and "your AI can now send it with applications", Approve is gone, the row is `approved` with `approved_at` set, and MCP `get_profile` `cvVariants` reports it approved.
- `open-app-lands-on-the-cv`: the launch link with `to=cv:<id>` (what `open_app` with the `cv` view hands the browser) lands on `/cvs?cv=<id>` with that CV's facts open.
- `uploaded-files`: MCP `read_cv` keeps five synthetic résumés (one default, one Arabic label with a very long file name, one with a word another file wins, one with no words); each row shows its words, the default, the note or "Never sent", and the approved CV is still below.
- `the-round-sends-what-the-page-says`: `claim_application` for five job titles names the same CV the page shows, the built CV and the default included.

## How to get to it (user POV)

- Nav `CVs`, or the link `open_app` opens for one CV.

## Driving it with verify.mjs

Preconditions: empty scratch home; doctor passed; onboarding skipped; Google Chrome installed (make_cv prints with the user's Chrome, headless, with a throwaway profile).

- `node .claude/skills/verify-shukatsu/verify.mjs cvs`, and with `--viewport=375x812` and `--theme=dark` for the other sizes and theme.
- The row is the article named after the target title; buttons `Preview`, `Approve`; the dialog is named `Preview · <title>`.
- Database: `cv_variants` (`id`, `status`, `approved_at`, `file`).

## Gotchas

- The run launches Playwright's full Chromium (`channel: "chromium"`), not the headless shell, because only the full build draws a PDF inside an iframe. The e2e specs use the headless shell, so they prove the blob holds a PDF but their preview screenshot is blank.
- The facts disclosure animates open; a screenshot taken at once can cut off its last lines.
