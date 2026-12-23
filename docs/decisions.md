# Design decisions

Why Shukatsu is built the way it is, and what was tried or turned down. Read the entry before you propose replacing one of these choices. [ARCHITECTURE.md](../ARCHITECTURE.md) says how the code works now. If this page and the code disagree, the code is right and this page needs a fix.

Add an entry only for a choice someone else would otherwise propose again. Give the decision, the reason, what you turned down, and what it costs. The reason for an ordinary change belongs in its commit message.

All entries date from December 2026. Measurements were taken on macOS.

## Shape of the product

### Everything runs on the user's computer
Shukatsu began as a hosted service and became a local program. A record of applications, pay and work rights is private, and the user already has an AI and a signed-in browser. The cost: no phone access and no sync.

### Shukatsu never opens a job site
LinkedIn forbids scraping and blocks bots. The user's AI reads postings in the user's own browser and sends the text. Public job APIs are the exception, for `find_jobs`. The cost: Shukatsu knows only what the AI sends, and it cannot see the browser.

### One bundled package with no dependencies
Rolldown bundles the server and everything it imports into one file. The tarball is about 1.5 MB and installs offline in 0.25 s. With dependencies left outside, `npx` installed 95 packages (40 MB) in about 7 s. esbuild made a larger file with the same start time. Minifying saved no start time, so the bundle stays readable for stack traces.

### Playbooks live in the server
The plugin's skills only say "call `get_playbook`". When the skills held the text, the plugin and the server could drift, and the Claude desktop app, which takes no skills, saw another copy.

## The submit gate

### One claim before every submit
`claim_application` checks duplicates and rules and records the claim in one `BEGIN IMMEDIATE` transaction. A check followed by a separate write would let two AI clients claim the same job. An application stays in `submitting` until someone settles it, so a crash leaves "submitted, unconfirmed" and not a silent gap.

### The gate blocks only clear cases, and asks about the rest
A refused stack in the title blocks. One that appears only in the text asks. "German required" blocks and "German is a plus" asks. The rules match words and never ask a model, so the same posting always gets the same verdict and the web app can preview it. The cost: wording nobody thought of is read wrongly until someone adds a test for it.

### An ask carries every reason
The gate once kept the first ten reasons. Many avoid-list hits could then push out a residency or pay reason, and the user approved a job without seeing it. Now nothing is cut, and each rule entry asks once, citing the strongest place it was found.

### A saved job never stands in for the duplicate check
A saved row used to be taken over at once, so a job applied to under one address and saved under another was sent twice. The duplicate check now looks only at applications past `saved`.

### Another role at the same company is the user's choice
`targets.otherRoleAtCompany` is `ask` by default, once per company in a round. An AI round asked it nine times about two companies, which is why it is not once per job.

### An untargeted title is the AI's to judge
The AI sends `titleFits` with a reason, or skips the job. Asking the user "should I apply to this one?" about a job the AI found fitting was the most common needless question. The cost: the server does not stop an AI that calls every job fitting, so the round report lists each one with its reason.

### No server-side approval of a submit
Two prototypes were built: the AI quotes the user's approval, or the user approves in the app. Both could refuse to record an unapproved submit only after the site already had it, and a script passed both. The limit is stated in [SECURITY.md](../SECURITY.md) instead.

### Submit when the rules match is the recommended mode
Asking before every submit took longer than applying by hand. The AI asks only about a gap in the profile or an unclear rule, through the client's question tool.

### Warn about listings that may collect data
The gate asks once per company when a posting says that an AI does the interview, or that the work is paid AI training. No company names are built in, and the text says "may", because a real employer can use an AI interviewer.

## Answers and text

### Facts come from the profile, never from the answer bank
Pay, years, work rights, names and start date are typed profile fields. `save_answer` refuses them, so a figure typed for one form cannot turn into the answer to every form.

### Never round a fact into an option
When a form offers ranges, `find_answer` returns every option the fact fits and the user picks. When none fits, it says so. A 30-day notice never becomes "15 days".

### A worked-out answer carries its quote
Only identical questions used to be filled, and one session sent 47 of 60 real form questions to the user. The AI may now reuse an answer to the same question in other words, or work one out from facts with exact quotes. The server refuses a quote it cannot find and a number no quote holds. The same 60 questions then sent 15 and 17 to the user. A true quote can still be misread, so the round report lists these answers.

### Signing is the user's
`find_answer` always answers `none` to a question that asks the applicant to sign, attest or declare. "Type your full name to sign" used to return the profile's name.

### Stored text must pass the writing rules
Tools that store a letter, an answer or a note run `check_text` and refuse a failing one, whoever wrote it. One rule for every writer keeps the stored text uniform.

### A refusal needs the user's words
A new user gave a birth date in reply to one question about four personal details, and the AI stored the other three as refused. `save_profile` now takes a newly declined fact from the AI only with the user's words for it, and the playbook asks one question per detail. The cost: an AI can still invent the words.

## CVs, letters and uploads

### Words in the job title pick the CV
Each file is linked to words such as "AI" or "Full Stack". The longest linked words found in the title win, then the ones that come first, then the default. On past applications this picked the file really sent 62 of 68 times, against 53 when a file was linked to whole target titles. The words were tuned on the same data, so expect less on new titles.

### A built CV holds only facts from the profile
`make_cv` takes fact ids, prints one column of real text with the user's Chrome, and refuses an id the profile does not hold. Only the app approves the draft, because a rewording is the one thing the user must check by eye. Bullets are text characters: Chrome draws list markers as shapes, and a parser then lost a job's dates.

### The AI uploads files itself
Some sites make the file input only when a button is clicked, or keep it inside a component. The round playbook holds a script that catches that one click and puts a reachable input in the page. `e2e/tests/upload.spec.ts` runs the playbook's own text. Handing the upload to the user is the last step, not the first.

### Letters are left out of an export
`make_letter` prints to `letters/<application id>/`. The text sent is stored with the application, so the file can be printed again.

## The database

### SQLite in WAL mode, one writer path
Several processes share one file: Claude Code, Codex and `shukatsu open`. `write(fn)` always starts with `BEGIN IMMEDIATE`. Two processes opening a new file at once could fail on the switch to WAL, because SQLite answers that one as busy without waiting, so the switch is retried by hand.

### Export is one SQLite file
The export is an online backup plus one table that holds the files in `resumes/`, `cvs/` and `postings/` with their hashes. Import accepts only a file whose schema equals what the migrations build at that version. Checking the version number alone let another program's database replace the live one. The cost: a migration that has shipped can never be edited.

### A damaged file still opens
Every read and write then fails with a message that names the fix, while import and "delete everything" keep working. Crashing at start would leave the user no way to recover in the app.

### "Delete everything" rebuilds the schema
Deleting rows could not repair a damaged file and left them readable in the WAL file while another process held it. It now drops every table, runs the migrations and truncates the WAL.

### The file system is swept, not trusted
A process killed between copying a page PDF and writing its row left a file that no row named. Starting Shukatsu removes such files once they are ten minutes old. Copying after the commit was turned down, because a row could then name a missing file.

## The local web app

### The launch key travels in a header, not a cookie
Browsers send a 127.0.0.1 cookie to every port of that host, so a second local server received the key in all five browsers tested. A random `<label>.localhost` host was turned down: it leaks in the same way once the label is known. See the [threat model](threat-model.md).

### The web server runs inside whichever process needs it
The Claude desktop app runs extensions on its own Node and does not let them start another Node process, so `open_app` serves the app from the MCP process.

## Tools and tokens

### Errors never travel as structured content
Clients check `structuredContent` against the tool's output schema even for errors. A tool's error goes out as text with `isError`, in one envelope with a code.

### The tool list is trimmed only where nothing is lost
Clients pay for every tool description. Repeated choices, and patterns the server checks anyway, leave the listed schemas. In Claude Code the 28 tools went from 36,583 to 30,839 tokens. Each playbook names the tools to load, so a round loads 11,270 tokens of them instead of 21,610. Output schemas stay: removing them saved no tokens in Claude Code, and other clients may use them.

### Server instructions stay under 260 bytes
Codex repeats them under every tool it lists.

## Searching

### No site is on until the user picks it
The built-in sites used to start on, so a new user found sites they never named in their search. The guides still ship with Shukatsu, but every site starts off, and no round starts before the user picks one. The AI may record the pick with `save_sites`, because a site it adds still waits for the user to approve its guide in the app.

### Every title in every place
`finish_site` refuses `searched` while a title or a place the user named is missing. Checking the oldest posting date instead was turned down, because LinkedIn's results are not in date order.

### LinkedIn search pages open 10 seconds apart
The first value, 20 seconds, was a guess, and half of one round's time went to waiting. Rounds run at 6 to 12 seconds met no block. A round also applies place by place, so applying starts before all the searching is done.

### The AI works through the gap between search pages
One round spent 82 of its 150 working minutes asleep. The AI started scripts that paged through whole sites, then slept up to 9 minutes for each to end. The gaps stay, because a site blocks a burst of searches. The playbook now forbids any wait longer than one gap and has the AI open jobs, or search another site, meanwhile. `test/fake-board/failures.mjs` counts the waits over 15 seconds in a round's log.

### A blocked page is asked about at once
One round reached a company's login page, recorded that the job needed an account, and told the user only in the report. The user can clear a CAPTCHA or create an account in a minute while the form is still open, so the round now stops and asks. The cost: the round waits while the user is away. Other questions still wait until the end of the site.

### Past applications are imported only when asked
Reading old lists is slow, and most old rows do not matter. The cost: without history, a repeat rests on the site's own "Applied" mark.

### Email is read only after a yes
The `inbox` playbook prefers a mail connector, checks that it is signed in to the right mailbox, and falls back to the browser. It never replies or opens a link. A stage or a deadline is recorded only when the user picks it.

## Testing

### A fake job board with planted traps
Real sites have no list of right answers. `test/fake-board/` has five sites and scores a round on duplicates, rule breaks, missing postings and help needed. A clean score does not prove a real round: the board once passed a version that sent most real form questions to the user. So replay changes to the gate on real postings too, and keep those out of the repository.

### A mistake made twice becomes a check
Rules written only in prose were forgotten. The scripts in `scripts/check-*.ts` fail for banner comments, descriptions of replaced behaviour, and code that opens the owner's browser.
