# Security

## Report a vulnerability

Report a vulnerability privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for it. Include the Shukatsu version you installed (for example `shukatsu@0.1.2`), your AI client and its version, and the steps that reproduce the problem.

Only the latest release gets security fixes.

For the reasoning behind each protection, and what was measured, read the [threat model](docs/threat-model.md).

## What Shukatsu stores

Everything lives in one data folder on your computer, `~/Shukatsu` or the path in `SHUKATSU_HOME`:

- `shukatsu.db`: your profile (contact details, pay, work rights), your rules and their history, saved answers, every application with its posting text and stage history, rounds and site guides.
- `resumes/`, `cvs/`, `letters/` and `postings/`: your uploaded CVs, the CVs and cover letters Shukatsu rendered, and any page PDF your AI hands over.
- `run.json`: the port, launch key and process id of a running web server, while one runs.

The folder is created with mode `0700` and its files with mode `0600`. Shukatsu sends none of this anywhere. Your AI client sends what your AI reads to your AI provider. That includes your email when you say yes to the check for replies: your AI reads the mailbox, and Shukatsu stores only the stage, deadline and short note you agree to record.

## What Shukatsu protects against

- **Other websites in your browser.** The web app listens on `127.0.0.1` only. Every API call needs the per-launch key in an `Authorization` header, so a request from another site gets 401. No cookie carries the key, because cookies on `127.0.0.1` are sent to every port.
- **DNS rebinding.** The server answers only `Host: 127.0.0.1:<port>` and `localhost:<port>`, and checks `Origin` on every write.
- **The key leaking through the process list.** The OS opener gets the path of a short-lived launch file in the data folder, never the key itself.
- **Scripts in saved job pages.** Posting text is stored and shown as text, never served as HTML from the app's origin. A page PDF, when one is stored, is never rendered by the app.
- **Instructions planted in job pages.** The playbooks tell the AI to pass `claim_application` before every submit. The gate checks duplicates and your rules in one transaction. It matches words in the posting and never follows them as instructions. The round tools cannot change your rules: only `save_rules` can, and only after you ask in chat.
- **Other accounts on the same computer.** On macOS and Linux the data folder's modes keep other accounts out. On Windows it relies on the permissions of your user folder.
- **Two clients at once.** Writes use `BEGIN IMMEDIATE` and unique indexes, so two processes cannot record the same application twice.

## What it does not protect against

- **The submit click itself.** Your AI clicks Submit in your browser, and Shukatsu cannot see or stop that click. The gate gives its verdict before the form is filled, and the AI is told to obey it. An AI that ignores the verdict can still send an application, and Shukatsu knows only what the AI records.
- `read_cv` opens a PDF outside the data folder only with your words naming the file. Shukatsu checks that the words hold the file's name, not that you said them. Your AI client may have file tools of its own, which this does not limit.
- Software running as your own user can read and change the data folder, like any file you own. Disk encryption and your account password protect it at rest.
- The gate sees only what the AI sends it. A model that follows planted page text can leave out part of a posting or send a wrong place or pay, and then get a wrong verdict. It can also fill a form badly or skip a job. No tool deletes an application or a CV. `save_profile` can overwrite a section of your profile, and no old version is kept, so export a backup now and then. It could call `save_rules` with words you never said; every rules version and those words are in the history on the Rules screen.
- MCP tool annotations are hints for the client, and no safety property depends on them.
