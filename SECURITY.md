# Security

## Report a vulnerability

Report a vulnerability privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for it. Include the Shukatsu version you installed (for example `shukatsu@0.1.0`), your AI client and its version, and the steps that reproduce the problem.

Only the latest release gets security fixes.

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
- **Instructions planted in job pages.** The AI must pass `claim_application` before every submit. The gate checks duplicates and your rules in one transaction, and page text cannot change its verdict. The round tools cannot change your rules: only `save_rules` can, and only after you ask in chat.
- **Other accounts on the same Mac.** The data folder's modes keep other accounts out.
- **Two clients at once.** Writes use `BEGIN IMMEDIATE` and unique indexes, so two processes cannot record the same application twice.

## What it does not protect against

- Software running as your own user can read and change the data folder, like any file you own. Disk encryption and your account password protect it at rest.
- A model that follows planted page text can still fill a form badly or skip a job. It cannot pass the submit gate, change your rules or delete data.
- MCP tool annotations are hints for the client, and no safety property depends on them.
