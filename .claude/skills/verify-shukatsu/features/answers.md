# Answer bank

Answers the user chose to save, the other wordings the AI matched to them, and answers it worked out from the user's facts, listed oldest first with their field kind. Search filters on the page. Replace writes a new value to the same row through `save_answer`, updates its matched wordings, deletes answers worked out from it, and makes a worked-out answer the user's own; Delete removes the row for good in one transaction (`secure_delete` on) and leaves an Undo line for six seconds, which saves the answer again. The page states that "just this time" answers are never saved.

## Sub-features

- `empty`: "No saved answers yet" and the "just this time" sentence.
- `answers-from-the-ai`: three MCP `save_answer` calls, one Arabic; "3 saved answers"; Arabic in `<bdi>`.
- `search`: "managed" leaves one article; clearing shows three.
- `replace`: the number answer becomes 5 on the same row id.
- `writing-marks`: replacing the text answer with a generated-sounding one shows "8 of 99 words · 3 phrases to rewrite", underlines each phrase and names its rule (Stock trait, Inflated verb, Exclamation mark); Save is refused in the app and the row is unchanged; a rewrite that passes saves. Screenshot `writing-marks-flagged.png`.
- `delete-then-undo`: the row is gone from the database, Undo brings it back.
- `delete-for-good`: after six seconds the Undo line goes and two answers remain.
- `matched-and-worked-out`: `save_answer` with source `same_question` puts a wording under its original with "Your AI matched this wording"; with `from_facts` an invented quote is refused and a true one shows "Your AI worked this out from: “Claude Code”". Wordings are not counted. Screenshot `matched-and-worked-out.png`.
- `remove-a-wording`: Remove takes away that wording only and leaves an Undo line. Screenshot `wording-removed.png`.
- `worked-out-answer-follows-its-source`: deleting the quoted answer deletes the one worked out from it.

## How to get to it (user POV)

- Nav `Answers`.

## Driving it with verify.mjs

Preconditions: empty scratch home; doctor passed; onboarding skipped.

- `node .claude/skills/verify-shukatsu/verify.mjs answers`.
- Row actions are named after the question: `Replace the answer to …`, `Delete the answer to …`; they show on hover or focus and always on touch screens.
- Database: `answers` (`id`, `question`, `answer` JSON, `same_as` for a matched wording, `facts` JSON for a worked-out answer).

## Gotchas

- Undo saves a new row, so its id and created date change. It brings an original's wordings back, but not the answers worked out from it.
- That a deleted answer leaves no bytes in the file is proved by `apps/api/src/web/profile-routes.test.ts`, not here: the server holds the WAL open during the run.
