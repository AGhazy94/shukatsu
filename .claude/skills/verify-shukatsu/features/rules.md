# Rules

The rules in force with their version: titles, places and work modes, pay floors, the avoid list (titles, fields, keywords, companies with never, cooldown until, or former employer), apply mode and writing. Each section's Edit opens a draft; Save writes one new version through `save_rules` as the user. "Check a posting" runs the shared `matchAvoidList` on pasted text. The history shows the newest five versions, and "Show N earlier changes" the rest, each with its date, who made it and what changed.

## Sub-features

- `empty`: before any rules the page sets the first ones; that journey is [first-rules](./first-rules.md).
- `rules-from-the-ai`: MCP `save_rules` writes version 1; the page says version 1, the Arabic title is in `<bdi>`, the history says "By your AI, after you said".
- `edit-titles`: "Edit titles", add `React Engineer`, "Save titles": "Saved as rules version 2."; the row is `source = app`, the old titles kept.
- `edit-avoid-list`: add field `casino`, remove `Cedar Analytics`, add `Harbor Labs` as former employer, save: version 3 holds exactly those.
- `check-a-posting`: text with "casino" says "would be blocked by: casino"; company `Harbor Labs` adds it; "Alphabet" text is not blocked; nothing saved.
- `apply-mode`: picking "Submit when every rule matches" saves version 4 at once.
- `history`: the version lines read "“casino” added to avoided fields and industries", "“React Engineer” added to titles", "First rules saved".
- `stale-page-does-not-overwrite`: the AI writes version 5 while the page shows 4; the user's save is refused with "Your rules changed somewhere else", no version 6, the page reloads to version 5.

## How to get to it (user POV)

- Nav `Rules` (the Menu below 960 px).

## Driving it with verify.mjs

Preconditions: empty scratch home; doctor passed; onboarding skipped.

- `node .claude/skills/verify-shukatsu/verify.mjs rules`.
- Chip fields by `textbox` role and name (`Job titles you want`, `Avoided fields and industries`), since the chip list shares the label. The avoid editor and the posting check both have a `Company` field: scope to `region "Avoid list"` or `region "Check a posting"`.
- Database: `rules_versions` (`source`, `note`, `rules` JSON).

## Gotchas

- Adding a title or removing an avoided company loosens the rules; the history marks it. During an open round only the app may loosen; MCP is refused.
- Apply mode and writing save on each pick, so each pick is a version.
