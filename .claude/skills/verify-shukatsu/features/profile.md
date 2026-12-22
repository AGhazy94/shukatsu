# Profile

Everything the user's AI types into forms, one section per part of the profile. Each section's Edit opens a form; Save writes that whole section through `save_profile` as the user and marks it confirmed. Contact and Personal details are both the `identity` section, so each keeps what the other shows. A personal detail has three answers: given, asked when a form needs it (`unanswered`), never given (`declined`). Work history is read-only: the AI edits it.

## Sub-features

- `empty`: "0 of 7 sections confirmed"; every section says "Not confirmed yet" with the seal.
- `contact-refused`: a bad email and a phone without a country code are refused by their fields, focus lands on the first, and nothing is saved.
- `contact-saved`: phone without spaces, country and nationality as codes, an Arabic city in `<bdi>`, `identity` confirmed.
- `personal-details-form`, `personal-details-saved`: all four start on "Ask me when a form needs it"; a date of birth is given, gender is never given, the other two stay unanswered, and the contact details are kept.
- `work-rights-and-availability`: a country typed and not entered counts; 30 days of notice.
- `skills-form`, `skills-saved`: years per skill (5.5 allowed), "Do not have" for PHP with its years left to ask, a language with its level.
- `form-habits-and-references`: one habit, one reference with an email; "6 of 7 sections confirmed".
- `stale-page-keeps-both-changes`: the AI saves a summary while the contact form is open; the user's save is refused with "Your profile changed somewhere else", the form shows the AI's summary beside the typed headline, and saving again keeps both.
- `work-history-is-read-only`: no Edit, and "Update my work history in Shukatsu" to copy.

## How to get to it (user POV)

- Nav `Profile` (the Menu below 960 px), the last onboarding step, or `open_app` with view `profile`.

## Driving it with verify.mjs

Preconditions: empty scratch home; onboarding skipped.

- `node .claude/skills/verify-shukatsu/verify.mjs profile`.
- Scope to the section's region (`Contact`, `Personal details`, ...). Buttons `Edit <section>` and `Save <section>` in lower case. A personal detail is a `group` by its name.
- A field with country suggestions is a `combobox`, not a `textbox`.
- Database: `profile.facts`.

## Gotchas

- A fact already refused in another section shows the same three answers, so the refusal can be taken back.
- Work history has "This is right" while it holds entries and is not confirmed yet.
