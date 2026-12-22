# First rules

With no rules stored, the Rules page sets them. The six sections with a real choice (titles, job types, places, pay floors, apply mode, writing) are marked "To answer" and start with nothing picked. Each section's Keep puts it in a draft held by the page. "Save my rules" sends every section in one `save_rules` with `base: none`, and stays disabled while a section is unanswered or open.

## Sub-features

- `nothing-chosen-for-the-user`: the six sections are listed under "Still to answer", no radio is checked, the save is disabled.
- `an-empty-answer-is-refused`: "Keep titles" with no title says "Add at least one job title."
- `answer-each-section`: a title and a country typed and not entered count; "Submit when every rule matches (recommended)" is the user's own pick; "Every question is answered." and still nothing in `rules_versions`.
- `save-once`: one version, `source = app`, `change_kind = first`, with every answer; MCP `claim_application` then claims a matching job.

## How to get to it (user POV)

- Nav `Rules`, "Set your rules" on Today, the last onboarding step, or `open_app` with view `rules`, before any rules are saved.

## Driving it with verify.mjs

Preconditions: empty scratch home; onboarding skipped.

- `node .claude/skills/verify-shukatsu/verify.mjs first-rules`.
- Region `Save` holds the list `Still to answer` and the button `Save my rules`.
- Database: `rules_versions`.

## Gotchas

- The sections with a safe starting value (years asked, repeat companies, stack, posting language, avoid list) are saved as the page shows them, and the page lists them by name before the save.
- Another screen and back keeps the draft; a reload drops it.
