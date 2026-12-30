# Design decisions

Why Shukatsu is built the way it is, and what was tried or turned down. Read the entry before you propose replacing one of these choices. [ARCHITECTURE.md](../ARCHITECTURE.md) says how the code works now. If this page and the code disagree, the code is right and this page needs a fix.

Add an entry only for a choice someone else would otherwise propose again. Give the decision, the reason, what you turned down, and what it costs. The reason for an ordinary change belongs in its commit message.

All entries date from December 2026. Measurements were taken on macOS.

## Shape of the product

### Everything runs on the user's computer
Shukatsu began as a hosted service and became a local program. A record of applications, pay and work rights is private, and the user already has an AI and a signed-in browser. The cost: no phone access and no sync.

### Shukatsu never opens a job site
LinkedIn blocks bots. The user's AI reads postings in the user's own browser and sends the text. Public job APIs are the exception, for `find_jobs`. The cost: Shukatsu knows only what the AI sends, and it cannot see the browser.

### One bundled package with no dependencies
Rolldown bundles the server and everything it imports into one file. The tarball is about 1.5 MB and installs offline in 0.25 s. With dependencies left outside, `npx` installed 95 packages (40 MB) in about 7 s. esbuild made a larger file with the same start time. Minifying saved no start time, so the bundle stays readable for stack traces.

### An older Node is noted, not refused
The package first asked for Node 24.15.0, and `doctor` failed anything older. The same package then ran on 24.4.1, 24.11.1 and 24.13.0: it saved a profile, printed a CV and opened the app. Only a Node without a usable built-in SQLite is stopped now, by `bin/shukatsu.js`, with one plain message. Contributors still need 24.15.0. The cost: a Node between the two is untested, and `doctor` says so.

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
Tools that store a letter, an essay, an answer or a CV line run `check_text` and refuse a failing one, whoever wrote it. Private notes are not checked: a round had its skip notes refused for style, and no employer reads them.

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

### LinkedIn searches two titles at a time
Each title used to be its own search. On 2026-12-25 the same three countries were searched both ways within minutes. Two OR searches listed every software job that five separate titles listed, in 8 pages against 19. What only the separate searches listed was other work, such as mechanical engineering. The guide's `grouped` wording now joins two titles and their wordings, so `finish_site` still asks for every title. The cost: no forward deployed job was posted that day, and one earlier combined search missed an exact title, so a group stays at two. Sites that match words one by one keep one search per wording. The same test failed on Indeed, where the joined search missed real jobs, and on Tanqeeb, where it found nothing or matched any single word.

### One search that cannot run does not stop a site
A round could not search LinkedIn for "Worldwide", so it ended the site as `guide_broken`, and the next round could not search LinkedIn at all. `finish_site` now takes `notSearched`, with a reason, once at least one search ran. The cost: it believes the AI's reason, so the report names every search left out.

### The user's days win over the site's own window
`lookBack` was ignored on a site searched before. An AI told to search one day narrowed the window by hand, and four days were never searched. The number of days the user names now sets the window, shorter or longer. What a search left out is reported, and offered once, in the next round.

### Pay is compared by the month or the year, never across currencies
A monthly floor answers for a yearly salary, twelve to one. A currency without a floor is asked about once in a round, because rates change and a wrong conversion hides a job.

### A new site's search is tested, not assumed
`site_research` has the AI read a site's own help first, then test each filter and run the same titles joined and apart. A site gets `grouped` only when the joined search lost no target job in two tests. Otherwise every wording is searched by itself, which is slower and loses nothing. The user still approves the guide in the app.

### Every page waits a random 1 to 3 seconds, and only Wuzzuf has a longer gap
Each site used to have its own gap of 5 to 15 seconds between result pages. Reading a page already takes the AI several seconds, so the gap was mostly lost time. A site limits a burst, so pages still open one at a time, and the sites take turns. Wuzzuf is the one site that answered a round with a rate limit (error 1015), so its result pages stay 15 seconds apart. That costs a round about 4 minutes at most. Another site gets a gap only after it limits a user.

### The AI never sleeps
One round spent 82 of its 150 working minutes asleep. The AI started scripts that paged through whole sites, then slept up to 9 minutes for each to end. The playbook now allows only the waits its scripts hold. `test/fake-board/failures.mjs` counts the waits over 15 seconds in a round's log.

### The page times the wait, not the AI
The next round still spent about 40 minutes in waits of 4 to 8 seconds, because the AI has no clock and guessed. The `search` playbook now holds two scripts. One waits a random 1 to 3 seconds before a page opens, and job pages and forms get the same wait. One site never has two pages opening at once, and pages are never loaded by `fetch` or a script. The other ends when the list of cards stops growing. Every search stays. `e2e/tests/search-page.spec.ts` runs the playbook's own text, and `failures.mjs` counts fixed waits after a result page.

### Subagents search, the main AI applies
Search pages were the largest part of a round's context, about 37 % of what one round added. Where the client has subagents, a cheaper model now reads the result pages and returns every card, and the main AI judges, claims and applies. There are at most two searchers, and each takes its sites in turn, because browser calls ran one after another in that round. The cost: `finish_site` believes the searches it is told about, so the main AI must check each report against `toSearch`. A client without subagents runs the same playbook itself.

### A blocked page is asked about at once
One round reached a company's login page, recorded that the job needed an account, and told the user only in the report. The user can clear a CAPTCHA or create an account in a minute while the form is still open, so the round now stops and asks. A second round, run by another client, gave up four sites at a sign-in or a bot check and said so only when asked. The `search` playbook had told an AI that searches by itself to stop the site and report it. Now `finish_site` refuses to stop a site there without the user's answer, and `start_round` opens a stopped site again in the same round. The server cannot tell whether the quoted answer is real. The cost: the round waits while the user is away. Other questions still wait until the end of the site.

### The browser is one the user can see
A client on a cloud machine ran a round in a browser the user could not see. They could not sign in there, and their own signed-in tabs were of no use to it. The round now uses the client's built-in browser pane or an extension in the user's Chrome, never a headless or remote browser. It says so before searching when it has nothing else. Shukatsu cannot see the browser, so this is an instruction and not a check.

### Past applications are imported only when asked
Reading old lists is slow, and most old rows do not matter. The cost: without history, a repeat rests on the site's own "Applied" mark.

### Email is read only after a yes
The `inbox` playbook prefers a mail connector, checks that it is signed in to the right mailbox, and falls back to the browser. It never replies or opens a link. A stage or a deadline is recorded only when the user picks it.

## Testing

### A fake job board with planted traps
Real sites have no list of right answers. `test/fake-board/` has five sites and scores a round on duplicates, rule breaks, missing postings and help needed. A clean score does not prove a real round: the board once passed a version that sent most real form questions to the user. So replay changes to the gate on real postings too, and keep those out of the repository.

### A mistake made twice becomes a check
Rules written only in prose were forgotten. The scripts in `scripts/check-*.ts` fail for banner comments, descriptions of replaced behaviour, and code that opens the owner's browser.
