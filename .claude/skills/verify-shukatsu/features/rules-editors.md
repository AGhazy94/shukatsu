# Rules: years asked, stack, remote places, job types, posting language, repeat companies

The rules sections L4's gate screens with, each an Edit that writes one new rules version through `save_rules` as the user, and each change written into the history by `describeRulesChange`.

## Sub-features

- `sections-from-the-ai`: after MCP `save_rules`, "Apply anyway, whatever the posting asks.", "Any language." and "None." twice under Stack.
- `years-asked`: "Skip it when it asks for over a number of years" with no number says "Enter a whole number of years from 1 to 40."; 8 saves version 2, "Skip a posting that asks for over 8 years.", history "Jobs asking for over 8 years: skip"; stored `{"kind":"skip_above","years":8}`.
- `stack`: wanted React, refused PHP saves version 3; history "“React” added to wanted stacks", "“PHP” added to refused stacks".
- `remote-places`: "Only when open to these countries" with none says "Add at least one country a remote job must be open to."; "From anywhere" with Latin America and Portugal under "Where to look for remote jobs" saves version 4; history "Remote jobs now looked for in Latin America, Portugal".
- `job-types`: no type ticked says "Choose at least one job type."; Contract and Part-time save version 5.
- `posting-language`: "Only these languages" with none says "Add at least one language, or choose any language."; "Arabic" (a name) and "en" (a code) save version 6 shown as "Arabic (ar)"; history "Posting languages changed to ar, en".
- `repeat-companies`: starts at "Ask me once per company in a round." and the gate asks `same_company_other_role`; "Apply without asking" saves version 7, history "Another role at a company you applied to: apply without asking"; the gate then claims the other role and still asks `possible_duplicate` about the same title.

## How to get to it (user POV)

- Nav `Rules`; the sections sit after Titles.

## Driving it with verify.mjs

Preconditions: empty scratch home; onboarding skipped.

- `node .claude/skills/verify-shukatsu/verify.mjs rules-editors`.
- Chip fields by `textbox` role and name: `Wanted stacks`, `Refused stacks`, `Languages you work in`.
- Database: the newest `rules_versions.rules` JSON.

## Gotchas

- Years asked, repeat companies and job types are part of `targets`, so their saves send `set_targets` with the titles kept as they are.
- A language name is turned into its two-letter code by the browser's own language names, in English.
