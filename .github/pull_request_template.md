## Why

<!-- The problem this change solves. Link the issue. -->

## What changed

<!-- The behaviour a user or a caller sees now. -->

## Verification

- [ ] `pnpm test`, `pnpm typecheck`, `pnpm check` and `pnpm plugin:check` pass.
- [ ] A test failed before the change and passes after it.
- [ ] `node .claude/skills/verify-shukatsu/verify.mjs` passes for the features this touches, and I read their screenshots.
- [ ] If the change touches the submit gate, the rules or the round tools: `score.mjs` on a fake-board round shows 0 duplicates, 0 rule breaks and 0 applications without a posting.
- [ ] If it replaces behaviour: a row in `RETIRED` in `scripts/check-retired.ts`.
- [ ] No new dependency, or the maintainer approved it in an issue.

<!-- Paste the commands you ran and their result counts, or link a file with them. -->
