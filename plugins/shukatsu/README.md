# Shukatsu

![Shukatsu icon](assets/icon.png)

Shukatsu (就活, "job hunting") helps your own AI find jobs that fit your rules and apply to them in your own browser. It keeps every application on your computer. It has no account, no server of its own and no telemetry, and it is free.

## What you can say

- "Set up my job profile" to add your details, CVs, rules and the job sites to search.
- "Run a shukatsu round" to search those sites and apply to the jobs that fit.
- "Check my email for replies to my applications" to see what waits for you.
- "Open Shukatsu" to see or change everything yourself in an app on your computer.

## How it works

The plugin starts a local MCP server with `npx`, at one exact version. Before each application, your AI sends the job to Shukatsu, which checks it against your rules and your earlier applications and answers whether to apply, stop or ask you. Shukatsu sees only what your AI sends it, and the click itself happens in your browser. You stay in charge of sign-ins, CAPTCHAs, passwords and accounts.

Every application keeps the full job posting and a record of the CV you sent.

## Install

```sh
claude plugin marketplace add AGhazy94/shukatsu
claude plugin install shukatsu@shukatsu
```

## What you need

- Node.js on your computer.
- An AI client that can use your browser, such as Claude Code with Claude in Chrome.
- Google Chrome or Chromium, only to print CVs and letters.

## Your data

Your profile, CVs and applications stay in one folder on your computer, `~/Shukatsu` unless you choose another. Your AI provider sees what your AI reads, and employers get the forms it sends. When you ask it to find jobs, Shukatsu reads public job feeds and the public boards of companies you watch, and sends nothing from your profile. [Privacy and your data](https://aghazy94.github.io/shukatsu/docs/privacy/) lists all of it.

## Help

Read the [quick start](https://aghazy94.github.io/shukatsu/docs/) or [troubleshooting](https://aghazy94.github.io/shukatsu/docs/troubleshooting/), or [open an issue](https://github.com/AGhazy94/shukatsu/issues). Made by [Ahmed Ghazy](https://ahmed-ghazy.com). MIT licensed.
