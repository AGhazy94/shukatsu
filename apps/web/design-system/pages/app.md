# App pages (local app)

The app runs on the user's own computer and opens with `shukatsu open` (L2); in development, `pnpm dev:web`. There is no sign-in and no connection step: the user's AI works through the local MCP server. Base design: the arena's candidate 2, with grafts from candidates 1 and 3, redrawn in the ink notebook look. MASTER.md tokens and components throughout.

- **Shell:** a sticky top header on the page ground with a hairline under it: the logo (a link to Today), the six-word main nav (Today, Tracker, Rules, Answers, CVs, Sites) with one sliding ink indicator under the current item, and a Settings icon. Below 960 px the nav and Settings fold into a Menu. Onboarding shows "Runs on this computer only" instead of the nav. Every page has a skip link. A 401 from any `/api` call shows "This window is not connected" with the logo only.
- **Page:** one reading column of 42 rem. From 1024 px section names hang right-aligned in a 10.5 rem left margin beside one vertical ink rule, and each section's rule stops short of it.
- **Grids:** page grids use `grid-cols-1` (`minmax(0, 1fr)`) so a long chip row wraps or scrolls inside its section instead of widening the page.
- **URL state:** tracker stage and search (`?stage=&q=`) live in the URL. A screen change cross-fades `main`; a filter change does not.
- **Today:** "Needs you" lists submitted-but-unconfirmed applications (seal mark) and deadlines in the next 14 days; "Rounds" is empty until rounds land.
- **Tracker:** a table from 768 px, stacked rows below; stage filters show counts in mono. Each row's date says which date it is: "Applied" and the day the person applied, or "Updated" and the last change of a job not applied to yet. Newest first by that date.
- **CVs:** "Résumé files" first, then the built "Variants"; a section with nothing in it is left out. Each file shows its label, file name and the title words that pick it as chips, decided by `linksThatPick`, so a word another file wins is a note and not a chip. "Default" is ink; "Never sent" carries the seal, because it needs the user.
- **Stage tags and status words are never interactive;** anything clickable is at least 44 px tall.
