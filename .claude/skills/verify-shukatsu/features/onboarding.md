# Onboarding from a CV

The user picks or drops a PDF on "Start from your CV". The browser sends its bytes to `POST /api/cv`, which checks the PDF header, reads it with the cv module and keeps it as the default résumé file. "Confirm what we read" proposes identity and skills from the text; each Confirm is one `save_profile` that saves and confirms that section. The rest of the CV is shown read-only for the AI to structure in the first chat. "Set up your AI" ends the flow.

## Sub-features

- `empty`: the first step, "Add your CV", is the current step.
- `not-a-pdf-refused`: a text file named `.pdf` is refused before parsing; the alert says it is not a PDF; nothing is kept.
- `scan-refused`: `image-only.pdf` is refused with "no text to read"; nothing is kept.
- `upload-reads-and-keeps`: `one-column.pdf` opens "Confirm what we read"; one `resume_files` row, the default, under its own name; the copy in `resumes/` is `0600` and byte-identical; the profile is still empty; the CV text sits in `<bdi>`.
- `confirm-identity`: the name and email are proposed; a phone without a country code is refused inline and saves nothing; with `+20 100 000 0001` Confirm saves identity and marks it confirmed.
- `confirm-skills`: removing a chip and confirming saves the other four skills and both languages, confirmed.
- `set-up-your-ai`: "Next: set up your AI", then "Go to Today"; `/` now opens Today.

## How to get to it (user POV)

- The first launch lands on `/onboarding` (`to=onboarding` in the launch link, or `/` before any profile or rules).

## Driving it with verify.mjs

Preconditions: empty scratch home; doctor passed. Fixtures are the synthetic CVs in `apps/api/test/fixtures/cv/`.

- `node .claude/skills/verify-shukatsu/verify.mjs onboarding`.
- The file input is found by its label `Choose a PDF` and filled with `setInputFiles`, as a person's file chooser would.
- Buttons by name: `Confirm` (exact; only the open section has one), `Remove Testing Library`, `Next: set up your AI`; `main` link `Go to Today`.
- Database: `resume_files`, `profile.facts` (`identity`, `skills`, `reviewed`).

## Gotchas

- The read CV lives in the page only; a reload goes back to step one. The kept file stays.
- Work history, projects and education are shown, not saved: the AI turns them into dated facts in chat.
- Setup shows the plugin install commands for Claude Code and Codex, the command that lets Claude Code read the data folder, and the `.mcpb` download for the Claude desktop app.
