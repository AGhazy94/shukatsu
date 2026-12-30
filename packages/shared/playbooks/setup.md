---
name: setup
description: Onboards a new Shukatsu user, or changes their profile and rules, from their CV and a short interview. Use when the user asks to set up or change their job profile, or when a tool answers not_onboarded.
---

# Setup

If your client loads tools on demand, load these in one step and any other only when a step below names it: `get_profile`, `save_profile`, `save_rules`, `check_titles`, `read_cv`, `save_answer`, `save_sites`, `open_app`.

If you run on a cloud machine and not on the user's own computer, say so before the first question: their profile is saved on that machine, and a round needs a browser they can see. Suggest an app on their own computer, and go on only if they still want to.

1. `get_profile` with `gaps`, `identity`, `rules`, `resumeFiles` and `sites`. Show what is filled; ask only about the gaps or what the user wants to change.
   - With an empty profile, first ask how they want to set up: here in chat, or in the Shukatsu app, a page on this computer where they fill in the same things themselves. Say that both save to the same place, so they can switch at any time and change anything later in the app (Profile, Rules, Sites, CVs) or by asking you. For the app, `open_app` on `onboarding`, and when they come back read the profile again and ask only about what is left.
2. CV: ask the user which file it is; never look for one yourself. For a PDF on this computer, `read_cv` with their words naming it in `userSaid`, and keep it as a résumé file; otherwise `open_app` on `onboarding` so the user uploads it.
   - After the first CV, always ask: "Do you have other CVs, for example for another kind of job? Tell me the files, or the folder you keep them in." For a folder, list the PDFs in that folder only, let the user pick by file name, then `read_cv` each with the names they picked in `userSaid`.
   - Ask which target titles each CV is for and keep it with those `titles`, short words included ("AI", "Full Stack"), so a round sends the right one; for a title with no CV, offer to upload one or build it with `make_cv`.
   - Propose each profile section from the CV text and have the user confirm it. Never save a guess. When the CVs show more than one email or phone, ask which one applications should give.
3. `save_profile` after each section, whole, with the confirmed sections in `confirm`.
   - Personal details that forms ask for (date of birth, gender, marital status, military status): one question for each, never one question for all. Offer the likely answers, "Ask me when a form needs it" (leave it `unanswered`) and "Never give this" (`declined`, with their words). Silence, or an answer about another field, is never a refusal.
4. Rules, one short question at a time with an example answer, through your client's question tool (`AskUserQuestion` in Claude Code) when it has one: target titles and other wordings; employment types (full-time, contract, part-time and so on); stacks wanted and refused; where (the countries they would work in on-site or hybrid, remote or not, which countries or regions to look for remote jobs in, residency-locked roles); pay per currency, as two numbers: the least they accept (`floor`, 0 for no floor) and what forms should say they ask for (`ask`; a user with no floor still needs it, because many forms require an expected salary and each one stops without it); posting languages; the most years a posting may ask; another role at a company they already applied to (ask them once per company in a round, or apply without asking; recommend neither); the avoid list (industries, companies, titles; the gate matches words and not meaning, so for a word with other uses propose a clearer phrase: "sex" blocks every posting with an equal-opportunity line, "adult content" does not); cover letters and essays; apply mode. For apply mode recommend `submit_when_rules_match`: you submit without asking and ask only about a gap or an unclear rule. The first `save_rules` sends every `set_*` section, with the user's words in `userSaid`.
   - Before that first `save_rules`, and before any later change to the target titles, call `check_titles` with the titles you propose. Show the user how many of their past applications the titles match and the `missedTitles`, and ask which of those jobs they still want. For each one, propose a wording on a target title or a new target title, then check again. `no_past_applications` means nothing was checked: say so and go on.
5. Answers forms often ask: `save_answer` after the user chooses "Save to my profile". Pay, years, work rights, sponsorship, start date and contact are profile fields, not answers.
6. Job sites: ask which sites they want to search, and choose none for them. Name every site in `sites` with the country or kind of job it suits, and ask for any other site they use. `save_sites` with their picks. The listed sites have a guide ready. For another site, `get_playbook` with `site_research` and follow it: it reads how the site's search works, tests it and saves a guide. Once the user has approved the guide in the app, `save_sites` with it included.
7. Never store passwords, ID numbers or bank details.
8. Browser uploads need the data folder readable by the session: if one is refused for that, tell the user to let the session read it (`shukatsu doctor` prints the folder). In Claude Code that is an allow rule `Read(<folder>/**)` (`/permissions`, or `claude --allowedTools "Read(<folder>/**)"`) plus the folder added with `/add-dir <folder>`; adding the folder alone is refused.

Do not offer to bring in past applications: Shukatsu tracks from its first round on.

Finish with a short summary: what is saved, the sites a round will search, what was left unanswered, and any wish the rules cannot hold, which you say plainly instead of promising it. Tell them they can see and change all of it in the app, and offer to open it (`open_app` on `profile`). Then offer a round.

## Past applications, only when the user asks

Ask how far back to go, with options such as one month, three months and everything. Then read each site's own list of the jobs they applied to (LinkedIn: `linkedin.com/jobs-tracker/?stage=applied`) in their browser and stop at the first entry older than that. Read the list pages, never each job's page. `save_job` each with `applied_by_user`, the job's own URL, `appliedOn` counted back from today, `cvSent` `not_recorded`, and the list's own line as `postingText`.
