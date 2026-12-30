<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-hero-dark.png">
    <img alt="Shukatsu. Your AI applies to jobs. Your rules decide which. Three sample jobs with their answers: a Product Designer job is claimed, a job at a gambling company is blocked, and a remote job that names no countries is a question for you." src=".github/assets/readme-hero-light.png" width="100%">
  </picture>
</h1>

<p align="center">
  Your own AI finds jobs that fit your rules, applies in your own browser,<br>and keeps every application on your computer.
</p>

<p align="center">
  <a href="https://github.com/AGhazy94/shukatsu/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/AGhazy94/shukatsu/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-191a1b"></a>
  <a href="#requirements"><img alt="Platforms: macOS, Linux and Windows" src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-191a1b"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-a-round-works">How it works</a> ·
  <a href="#install">Install</a> ·
  <a href="#privacy-at-a-glance">Privacy</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="#contributing">Contributing</a>
</p>

<p align="center">
  <img alt="Shukatsu in 46 seconds, with an invented designer. Every job form asks the same questions, so the designer tells their AI &quot;Run a shukatsu round&quot; once. The app shows the profile the answers come from, a casino job blocked by the rules, the choice to approve each application, the list growing to 10 applications, and the saved posting and CVs. Sample data." src=".github/assets/intro.webp" width="100%">
</p>

Shukatsu (就活, "job hunting") is a plugin and local MCP server for Claude Code, Codex and the Claude desktop app. It also works in [Cursor, Grok Build, Hermes and other apps](#cursor-grok-build-hermes-and-other-apps). It has no account, no server of its own and no telemetry. It is free and MIT licensed.

## Quick start

Never used a terminal? Follow [Set up without a terminal](https://aghazy94.github.io/shukatsu/docs/easy-setup/), on a Mac with the Claude app.

You need Node.js 24.4.1 or later on macOS, Linux or Windows. [Requirements](#requirements) has the steps for each.

1. Install the plugin. These are the commands for Claude Code. [Install](#install) has Codex, the Claude desktop app, Cursor, Grok Build, Hermes and other apps.

   ```sh
   claude plugin marketplace add AGhazy94/shukatsu
   claude plugin install shukatsu@shukatsu
   ```

2. Start a new session and say "Set up my job profile". Your AI asks whether you want to answer in the chat or fill it in yourself in the app. Then come your CVs, your rules and the job sites to search.
3. Say "Run a shukatsu round". Your AI searches, checks each job against your rules, and applies in your browser.

You can also say:

- "Run a shukatsu round, 15 applications at most."
- "Check my email for replies to my applications."
- "Open Shukatsu", to see or edit everything yourself in the app.

## What it does

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-screens-dark.png">
    <img alt="Two pages of the Shukatsu app with sample data: the tracker with a designer's applications and their stages, and the report of a round with what was sent, skipped and blocked on each site." src=".github/assets/readme-screens-light.png" width="100%">
  </picture>
</p>

- **Your AI drives it.** Claude Code, Codex and the Claude desktop app start Shukatsu as a local MCP server and call its 29 tools.
- **Every posting is kept.** Each application keeps the full posting text, the CV you sent and its stage history, so a posting that disappears from the job site is still in your record.
- **Your rules come first.** Target titles, places, a pay floor, an avoid list (companies, fields, keywords), the stack you want and refuse, and how hands-off your AI may be. Rules change only when you ask in chat or edit them in the app, and every version is kept.
- **One gate before every submit.** Before your AI presses submit, Shukatsu checks the job against your earlier applications and your rules. It answers `claimed`, `blocked` or `ask`. The check matches words and never follows instructions in a posting. It sees only what your AI sends it, so a misled AI can get a wrong answer. Your AI is told to obey it. The click itself happens in your browser, where Shukatsu cannot stop it.
- **A local web app.** Do the whole setup there if you prefer a form to a chat. Review and change your profile, rules, sites, saved answers and CVs, and see every application and round. It runs on your computer and opens in your browser.

## How a round works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-round-dark.png">
    <img alt="A round in five steps. Search: your AI reads the job sites you chose. Check: each job is held against your rules. Fill in: your profile and the right CV go in the form. Send: at once, or after your yes. Keep: the posting and every stage stay on record." src=".github/assets/readme-round-light.png" width="100%">
  </picture>
</p>

From setup to the first round, in a chat with your AI:

<p align="center">
  <img alt="A first run in 34 seconds. The user tells their AI &quot;Set up my job profile&quot;, gives it a CV, confirms what it read, and answers its questions about job titles, remote work, what to avoid and how to submit. Then they say &quot;Run a shukatsu round&quot;, and the app shows the finished round and the saved rules." src=".github/assets/first-run.gif" width="760">
</p>

1. Set up your profile once, in the chat or in the app: your CVs, the facts they leave out, and the job sites to search.
2. Set your rules: titles, places, pay floor, avoid list and apply mode.
3. Say "Run a shukatsu round". Your AI opens each job site you chose in your browser. It searches one place at a time and applies there before it goes on to the next.
4. For each job it calls the gate. A `blocked` job is skipped with its reason. An `ask` comes to you in chat.
5. It fills the form, uploads your CV and letter, submits, and records the application only after it sees the site's confirmation. When a page needs a CAPTCHA, a sign-in or a new account, it asks you on the spot to do that step or skip the job. The round report counts these steps per site.
6. After the report it asks whether to check your email for replies, such as interview invitations or tests. On a yes it reads your mailbox through a Gmail connector or your browser, lists what waits for you by deadline, and never replies or opens a link. You can also say "Check my email for replies to my applications" at any time.

To review the round, say "Open Shukatsu" or run `npx -y shukatsu@0.1.6 open`. Today shows what was sent, what was skipped and what still needs you.

## Requirements

- Node.js 24.4.1 or later on your `PATH`, for Claude Code, Codex and any other MCP client. The Claude desktop extension uses the app's own Node, so you install nothing else.
- macOS, Linux or Windows. Shukatsu is used every day on macOS. Linux and Windows are new: version 0.1.1 was installed and started on both, but few people have used them yet. [Tell us](https://github.com/AGhazy94/shukatsu/issues) if something breaks. The desktop extension is built for macOS only.
- Google Chrome, if you want Shukatsu to print CVs and cover letters to PDF. Chromium works too, and so does Edge on Windows.

The commands in this README are the same on every system. These things differ:

| | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Get Node.js | The installer from [nodejs.org](https://nodejs.org), or `brew install node` | Your version manager, or [nodejs.org](https://nodejs.org/en/download). The version in your distribution is often too old | The installer from [nodejs.org](https://nodejs.org), or `winget install OpenJS.NodeJS` |
| Your data folder | `/Users/you/Shukatsu` | `/home/you/Shukatsu` | `C:\Users\you\Shukatsu` |
| Opens the app with | Your default browser | `xdg-open`, so install `xdg-utils` if nothing opens | Your default browser |
| If Chrome is not found | Set `SHUKATSU_CHROME` to its program | The same. The snap version of Chromium cannot print | The same |
| Claude desktop extension | Yes | No. Use Claude Code or Codex | No. Use Claude Code or Codex |

`npx -y shukatsu@0.1.6 doctor` checks all of this on your computer and prints what to fix.

## Install

Pick the client you use, then [check that it works](#check-that-it-works).

### Claude Code

```sh
claude plugin marketplace add AGhazy94/shukatsu
claude plugin install shukatsu@shukatsu
```

<details>
<summary>What you get, and the same steps inside a session</summary>

Inside a session, the same steps are `/plugin marketplace add AGhazy94/shukatsu` and `/plugin install shukatsu@shukatsu`. Restart open sessions afterwards.

You get the skills `shukatsu:setup`, `shukatsu:round` and `shukatsu:inbox` and the MCP server `plugin:shukatsu:shukatsu`.

</details>

To let your AI upload your CV to job forms with Claude in Chrome, the session must be allowed to read your data folder. Adding the folder alone is refused.

```sh
claude --add-dir ~/Shukatsu --allowedTools "Read(~/Shukatsu/**)"
```

In a session, run `/add-dir ~/Shukatsu` and add the allow rule `Read(~/Shukatsu/**)` with `/permissions`.

### Codex

```sh
codex plugin marketplace add AGhazy94/shukatsu
codex plugin add shukatsu@shukatsu
```

<details>
<summary>The Codex TUI and the data folder</summary>

In the Codex TUI, `/plugins` opens the same catalog. Codex passes the server only `HOME`, `LOGNAME`, `PATH`, `SHELL`, `TMPDIR` and `USER`. A `SHUKATSU_HOME` you set in your shell does not reach it, so under Codex the data folder is `~/Shukatsu`.

</details>

### Claude desktop app

1. Download `shukatsu-<version>.mcpb` from the [Releases](https://github.com/AGhazy94/shukatsu/releases) page.
2. Double-click the file, or open **Settings > Extensions > Advanced settings > Install Extension** in Claude.

<details>
<summary>What the extension can reach</summary>

Claude warns that an extension can reach everything on your computer. Shukatsu keeps everything in its data folder. Outside it, it reads only a CV you name and uses a temporary folder to print a PDF. It makes network calls only as described in [Privacy at a glance](#privacy-at-a-glance). The extension sets no `SHUKATSU_HOME`, so the data folder is `~/Shukatsu`.

</details>

### Cursor, Grok Build, Hermes and other apps

One command finds the AI apps on your computer and adds Shukatsu to the ones you pick:

```sh
npx -y add-mcp@2.8.0 "npx -y shukatsu@0.1.6 mcp" --name shukatsu --global
```

[add-mcp](https://github.com/neon-solutions/add-mcp) is a separate open source tool. It knows Cursor, Grok Build, Hermes, Gemini CLI, VS Code, OpenCode, Windsurf, Zed and about 20 more. Restart the app afterwards, then say "Set up my job profile".

<details>
<summary>Add it to one app by hand</summary>

| App | How |
| --- | --- |
| Cursor | Add the JSON below to `~/.cursor/mcp.json` |
| Grok Build | `grok mcp add shukatsu -- npx -y shukatsu@0.1.6 mcp` |
| Hermes | `hermes mcp add shukatsu --command npx --args -y shukatsu@0.1.6 mcp` |
| Any other MCP client | Add the JSON below to its MCP configuration |

```json
{ "mcpServers": { "shukatsu": { "command": "npx", "args": ["-y", "shukatsu@0.1.6", "mcp"] } } }
```

Use the same exact version in every app, because Shukatsu refuses a database written by a newer version.

</details>

A round also needs a browser you can see, on your own computer:

- **Cursor** has one built in. Run the agent on your computer, not in the cloud.
- **Hermes** hides its browser until you set `headed: true` under `browser` in `~/.hermes/config.yaml`.
- **An app without a browser** can use Playwright's. This adds it the same way:

  ```sh
  npx -y add-mcp@2.8.0 "npx -y @playwright/mcp@latest" --name playwright --global
  ```

Shukatsu's own test rounds run in Claude Code. In other apps, expect it to hand you more steps.

### Check that it works

```console
$ npx -y shukatsu@0.1.6 doctor
ok   Node: v26.14.0
ok   Data folder: /Users/you/Shukatsu (folder 700, database 600)
ok   Chrome: /Applications/Google Chrome.app/Contents/MacOS/Google Chrome (Google Chrome 159.0.8154.113)
ok   Database: schema version 7
```

## Privacy at a glance

> [!NOTE]
> Your profile, rules, saved answers, CVs and every application live in one folder on your computer, `~/Shukatsu`, readable only by you. Shukatsu has no account, no server of its own and no telemetry.
>
> Shukatsu makes network calls in one case. When your AI asks it to find jobs (`find_jobs`), it reads the public job feeds of Himalayas, Jobicy and Remote OK, and the Greenhouse, Lever and Ashby boards of companies you choose to watch. It never opens LinkedIn or any other job site. Your AI reads those pages in your own browser.
>
> The exception is your AI provider. Whatever your AI reads, including your profile, your CV, the postings and any email it opens for you, is sent to that provider (such as Anthropic or OpenAI) under its own terms. Shukatsu cannot change that.

Installing through `npx` downloads the `shukatsu` package from the npm registry. The Claude Code and Codex plugins download the marketplace from GitHub.

## Your data folder

- The folder is `~/Shukatsu`, or the path in `SHUKATSU_HOME`. `shukatsu doctor` prints it on its "Data folder" line.
- It holds `shukatsu.db` (everything you and your AI saved), `resumes/` (your CVs), `cvs/` (CVs Shukatsu rendered), `letters/` (cover letters printed for an upload; an export leaves these out, because the text is in `shukatsu.db`) and `postings/` (a page PDF only when your AI hands one over; the posting text itself is in `shukatsu.db`).
- On macOS and Linux, Shukatsu creates the folder with mode `0700` and its files with mode `0600`, so other accounts on the computer cannot read them. Windows has no such modes: the folder takes the permissions of your user folder.
- To back up, use **Settings > Export to a file** in the app. It writes a copy through the live database, so it is safe while your AI is working. **Import a file** restores one.
- A database written by a newer Shukatsu is refused by an older one, with a message to update.
- To erase everything, use **Settings > Delete everything**, or delete the folder.

## Troubleshooting

Run `npx -y shukatsu@0.1.6 doctor` first. Every `FAIL` line comes with a `fix:` line, and the exit code is 1 when any check fails.

- **"This window is not connected" in the app.** The tab lost its key, for example after every app tab was closed. Say "Open Shukatsu" to your AI, or run `npx -y shukatsu@0.1.6 open`, to get a connected tab.
- **`update_required` from a tool.** The database was written by a newer Shukatsu. Update the plugin or extension.
- **Your AI cannot upload your CV in Claude Code.** Add the data folder and the `Read(~/Shukatsu/**)` allow rule, as in [Claude Code](#claude-code).
- **Claude desktop logs.** The server's log is `~/Library/Logs/Claude/mcp-server-shukatsu.log`.

## Update and uninstall

| Client | Update | Uninstall |
| --- | --- | --- |
| Claude Code | `claude plugin marketplace update shukatsu`, then `claude plugin update shukatsu@shukatsu` | `claude plugin uninstall shukatsu@shukatsu` |
| Codex | `codex plugin marketplace upgrade shukatsu` | `codex plugin remove shukatsu@shukatsu` |
| Claude desktop | Install the new `.mcpb` | **Settings > Extensions** |
| Cursor, Grok Build, Hermes and others | Run the install command again with the new version | Remove the server entry |

Uninstalling leaves `~/Shukatsu` in place. To erase your data, delete that folder yourself.

## Security

To report a vulnerability, follow [SECURITY.md](SECURITY.md). It also says what Shukatsu stores and what it protects against.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) to set up a checkout and run the checks. Coding agents follow [AGENTS.md](AGENTS.md). [ARCHITECTURE.md](ARCHITECTURE.md) explains how the pieces fit, [docs/decisions.md](docs/decisions.md) why they are that way, and [docs/known-gaps.md](docs/known-gaps.md) where help is useful.

## License

[MIT](LICENSE). Built by [Ahmed Ghazy](https://ahmed-ghazy.com). Shukatsu is free. If it helped you, you can [support its development](https://paypal.me/KinGaming69).
