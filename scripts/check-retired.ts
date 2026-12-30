// Fails when code, comments or docs still describe behaviour that was replaced; add a row whenever you replace one.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;

const RETIRED: { pattern: RegExp; now: string; decided: string }[] = [
  {
    pattern: /secondsBetweenPages|(page every|open|at least) (5|10|15) (s|seconds)( apart|\b)|rest of a site's gap/i,
    now: "every page waits a random 1 to 3 seconds; only Wuzzuf has a gap (`resultPageGapSeconds`)",
    decided: "2026-12-30, reading a page already takes the AI several seconds",
  },
  {
    pattern: /about one second before you open|one second when the gap has passed|never waits less than one second/i,
    now: "a script waits a random 1 to 3 seconds before every page",
    decided: "2026-12-30, a site limited a user's connection, and a fixed wait is no longer wanted",
  },
  {
    pattern: /stop that site, leave its tab open, go on with the others and report it/i,
    now: "an AI that searches by itself asks the user at once, and `finish_site` refuses a sign-in or bot-check stop without `userSaid`",
    decided: "2026-12-30, a round gave up four sites at a sign-in or a bot check without asking",
  },
  {
    pattern: /Run one search per title/i,
    now: "LinkedIn joins two titles and their wordings in one OR search (`grouped` in `searches.ts`)",
    decided: "2026-12-25, both ways listed the same software jobs in three countries, in 8 pages against 19",
  },
  {
    pattern: /Open the search pages one by one|wait about \d+ seconds after loading/i,
    now: "the `search` playbook's scripts wait 1 to 3 seconds before a page and until the cards are there; searchers run it",
    decided: "2026-12-25, a round guessed 40 minutes of waits on result pages",
  },
  {
    pattern: /Sign-in, CAPTCHA, bot check, an upload|Sign-ins and CAPTCHAs stay your job/i,
    now: "the round asks on the spot at a CAPTCHA, bot check, sign-in or account page: clear it, skip the job, or later",
    decided: "2026-12-23, a round gave up a job at a login page and named it only in the report",
  },
  {
    pattern: /per site, one at a time/i,
    now: "sites may be searched side by side, each in its own tab, a page of each in turn",
    decided: "2026-12-23, a round slept 82 of its 150 working minutes",
  },
  {
    pattern: /built-in site(s| guides) (are|is|come|start)[^.\n]{0,20}\b(on|enabled|ready)\b/i,
    now: "every site starts off; the user picks them in setup or on the Sites page, and `save_sites` records it",
    decided: "2026-12-22, a new user found sites they never named in their search",
  },
  {
    pattern: /six-word (main )?nav|"I have no CV, skip" opens Today|Your AI sets them with you during setup/i,
    now: "the nav has seven words with Profile, skipping the CV leads to the job sites, and the Rules page sets the first rules itself",
    decided: "2026-12-22, a new user could not find a way to set up in the app",
  },
  {
    pattern: /search page every 20 seconds|20 s between pages/i,
    now: "every page waits a random 1 to 3 seconds",
    decided: "2026-12-22, half of the owner's round went to waiting between search pages",
  },
  {
    pattern: /an upload your tools cannot reach/i,
    now: "the AI uploads the CV and the letter itself by the round playbook's `Uploading a file`; only a failure of every step there is the user's",
    decided: "2026-12-22, a round asked the owner to upload a letter it had written",
  },
  {
    pattern: /"CV variants"|One CV per target title, built only/,
    now: "the CVs page (h1 `CVs`) lists the uploaded résumé files with the titles each is sent for, then the built CVs",
    decided: "2026-12-22, five uploaded résumés showed as `No CVs yet`",
  },
  {
    pattern: /newest change first/i,
    now: "the tracker lists by the date applied, newest first, or by the last change of a job not applied to yet",
    decided: "2026-12-22, the tracker shows when the person applied, not when the row was saved",
  },
  {
    pattern: /PDF snapshots of job pages/i,
    now: "`postings/` holds a page PDF only when an AI client hands one over; the posting text is in `shukatsu.db`",
    decided: "2026-12-21, no AI browser can print a page and Shukatsu never fetches a job board",
  },
  {
    pattern:
      /(launch|session)[- ]key cookie|session cookie|swap(s|ped)?\b[^.\n]{0,60}\bcookie|cookie keeps the session/i,
    now: "the page keeps the launch key in sessionStorage and sends it as `Authorization: Bearer`; no cookie carries it",
    decided: "2026-12-20, the launch key leaves the cookie",
  },
  {
    pattern: /\bofClaimed\b/,
    now: "`neededHelp.ofJobs`, every job the round opened on the site",
    decided: "2026-12-20, the help share counts every job a round opened",
  },
  {
    pattern: /report builder is not pinned/i,
    now: "`test/fake-board/help-share.test.mjs` pins `ai-round.mjs`'s report builder against `finish_round`",
    decided: "2026-12-20, settling records the help a not-sent reason stands for",
  },
  {
    pattern: /\bcount_words\b/,
    now: "`check_text`: counts as forms do and checks the writing rules; tools that store text refuse a failing one",
    decided: "2026-12-20, check_text replaces the word counter",
  },
  {
    pattern: /maxLetterWords[^.\n]{0,80}\b(read nowhere|not read|does not read|never read)/i,
    now: "`check_text` (with `coverLetter: true`) and `confirm_application` hold each cover letter to `writing.maxLetterWords`",
    decided: "2026-12-20, the server keeps to the writing permissions",
  },
  {
    pattern:
      /\(`\/add-dir <folder>` in Claude Code|must be added to the session \(`--add-dir`|from plugins\/shukatsu\/skills/,
    now: "an allow rule `Read(<folder>/**)` plus the folder added; playbooks live in packages/shared/playbooks and the skills point to get_playbook",
    decided: "2026-12-20, plugin skills point to get_playbook",
  },
  {
    pattern:
      /ask_before_each_submit[^.\n]{0,60}\bdefault\b|\bdefault\b[^.\n]{0,60}(ask_before_each_submit|ask before each submit)/i,
    now: "`DEFAULT_APPLY_MODE` in domain.ts is `submit_when_rules_match`; the AI asks only about a gap or an unclear rule",
    decided: "2026-12-21, asking before each submit took longer than applying by hand",
  },
  {
    pattern:
      /fill nothing from them|[Nn]ever fill from them|must never fill a field from one|the question matches exactly and the field/,
    now: "a saved answer fills the same question in other words, and a fact the user gave fills what it settles, once `save_answer` took it with `source` `same_question` or `from_facts`",
    decided: "2026-12-22, a round asked the user questions their profile and saved answers settle",
  },
  {
    pattern: /mcp add shukatsu -- shukatsu mcp/,
    now: "install as a plugin (`claude plugin install shukatsu@shukatsu`, `codex plugin add shukatsu@shukatsu`) or the .mcpb; a checkout runs its own bin, as CONTRIBUTING.md shows",
    decided: "2026-12-20, plugin skills point to get_playbook",
  },
];

// Records of what changed and why, where the old behaviour is named on purpose.
const HISTORY = new Set(["scripts/check-retired.ts", "docs/decisions.md"]);
const TEXT = /\.(ts|tsx|js|mjs|cjs|md|html|css|json)$/;
const SKIP = [/^test\/fake-board\/runs\//, /(^|\/)node_modules\//, /^pnpm-lock\.yaml$/];

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root })
  .toString()
  .split("\n")
  .filter((f) => TEXT.test(f) && !HISTORY.has(f) && !SKIP.some((s) => s.test(f)) && existsSync(join(root, f)));

const errors: string[] = [];
for (const file of files) {
  readFileSync(join(root, file), "utf8")
    .split("\n")
    .forEach((line, i) => {
      for (const r of RETIRED) {
        const hit = r.pattern.exec(line);
        if (hit)
          errors.push(`${file}:${i + 1} "${hit[0]}" describes replaced behaviour. Now: ${r.now} (${r.decided}).`);
      }
    });
}
if (errors.length) {
  console.error(`check-retired: ${errors.length} stale line(s)\n${errors.join("\n")}`);
  process.exit(1);
}
