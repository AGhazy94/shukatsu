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

Shukatsu (就活, "job hunting") is a free plugin and local MCP server for Claude Code, Codex, the Claude desktop app and [other AI apps](#cursor-opencode-grok-build-and-other-apps). It has no account, no server of its own and no telemetry.

## Quick start

Never used a terminal? Follow [Set up without a terminal](https://aghazy94.github.io/shukatsu/docs/easy-setup/), on a Mac with the Claude app.

1. Install the plugin in Claude Code, or in [another app](#install). You need [Node.js](#requirements).

   ```sh
   claude plugin marketplace add AGhazy94/shukatsu
   claude plugin install shukatsu@shukatsu
   ```

2. Start a new session and say "Set up my job profile". You can answer in the chat or in the app.
3. Say "Run a shukatsu round". Add "15 applications at most" to set a limit.

Say "Open Shukatsu" to see or edit everything in the app, and "Check my email for replies to my applications" at any time.

## What it does

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-screens-dark.png">
    <img alt="Two pages of the Shukatsu app with sample data: the tracker with a designer's applications and their stages, and the report of a round with what was sent, skipped and blocked on each site." src=".github/assets/readme-screens-light.png" width="100%">
  </picture>
</p>

- **Every posting is kept.** Each application keeps the full posting, the CV you sent and its stages, so it stays in your record when the job site removes it.
- **Your rules come first.** Set titles, places, a pay floor, an avoid list, the stack you want, and how much your AI may do alone. Every version is kept.
- **One gate before every submit.** Shukatsu checks each job against your rules and earlier applications, and answers `claimed`, `blocked` or `ask`. It matches words and never follows instructions in a posting. It sees only what your AI sends it, and it cannot stop the click in your browser.

## How a round works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-round-dark.png">
    <img alt="A round in five steps. Search: your AI reads the job sites you chose. Check: each job is held against your rules. Fill in: your profile and the right CV go in the form. Send: at once, or after your yes. Keep: the posting and every stage stay on record." src=".github/assets/readme-round-light.png" width="100%">
  </picture>
</p>

A blocked job is skipped with its reason, and an unclear one comes to you. Sign-ins, CAPTCHAs, new accounts and timed tests are always yours: your AI leaves the tab open and asks. An application is recorded only after the site confirms it. [The whole round, step by step](https://aghazy94.github.io/shukatsu/docs/rounds/)

From setup to the first round, in a chat with your AI:

<p align="center">
  <img alt="A first run in 34 seconds. The user tells their AI &quot;Set up my job profile&quot;, gives it a CV, confirms what it read, and answers its questions about job titles, remote work, what to avoid and how to submit. Then they say &quot;Run a shukatsu round&quot;, and the app shows the finished round and the saved rules." src=".github/assets/first-run.gif" width="760">
</p>

## Requirements

- **Node.js 24.4.1 or later.** Get it from [nodejs.org](https://nodejs.org). The Claude desktop extension does not need it.
- **macOS, Linux or Windows.** Shukatsu is used every day on macOS. It installs and starts on Linux and Windows, but few people have used it there. [Tell us](https://github.com/AGhazy94/shukatsu/issues) if something breaks.
- **Google Chrome**, only to print CVs and cover letters. Chromium and Edge work too.
- **A browser your AI can use and you can see**, for rounds. [Set up a browser](https://aghazy94.github.io/shukatsu/docs/install/#browser)

[Notes for each system](https://aghazy94.github.io/shukatsu/docs/install/#systems)

## Install

### Claude Code

```sh
claude plugin marketplace add AGhazy94/shukatsu
claude plugin install shukatsu@shukatsu
```

To upload your CV with Claude in Chrome, the session must be allowed to read your data folder:

```sh
claude --add-dir ~/Shukatsu --allowedTools "Read(~/Shukatsu/**)"
```

### Codex

```sh
codex plugin marketplace add AGhazy94/shukatsu
codex plugin add shukatsu@shukatsu
```

### Claude desktop app

On a Mac, download the `.mcpb` file from the [latest release](https://github.com/AGhazy94/shukatsu/releases/latest) and double-click it. Claude warns that an extension can reach everything on your computer. Shukatsu keeps to its data folder and the CVs you name.

### Cursor, OpenCode, Grok Build and other apps

One command finds the AI apps on your computer and adds Shukatsu to the ones you pick:

```sh
npx -y add-mcp@2.8.0 "npx -y shukatsu@0.1.6 mcp" --name shukatsu --global
```

[add-mcp](https://github.com/neon-solutions/add-mcp) is a separate open source tool for about 28 apps. Restart the app afterwards. Or add Shukatsu to one app:

| App | How |
| --- | --- |
| Cursor | Add the JSON below to `~/.cursor/mcp.json` |
| OpenCode | `opencode mcp add shukatsu --global -- npx -y shukatsu@0.1.6 mcp` |
| Grok Build | `grok mcp add shukatsu -- npx -y shukatsu@0.1.6 mcp` |
| Hermes | `hermes mcp add shukatsu --command npx --args -y shukatsu@0.1.6 mcp` |
| T3 Code | Nothing, if its agent already has Shukatsu. To give it to every agent, add the JSON's command under **Settings > Tools** |
| Another MCP client | Add the JSON below to its MCP configuration |

```json
{ "mcpServers": { "shukatsu": { "command": "npx", "args": ["-y", "shukatsu@0.1.6", "mcp"] } } }
```

Use the same version in every app. Run the agent on your own computer, not in the cloud, and [give it a browser you can see](https://aghazy94.github.io/shukatsu/docs/install/#browser-other). Shukatsu's own test rounds run in Claude Code, so expect more questions elsewhere.

### Check that it works

`npx -y shukatsu@0.1.6 doctor` checks Node, the data folder, Chrome and the database, and says how to fix what it finds.

## Privacy at a glance

> [!NOTE]
> Your profile, rules, saved answers, CVs and every application live in one folder on your computer, `~/Shukatsu`, readable only by you. Shukatsu has no account, no server of its own and no telemetry.
>
> Shukatsu makes network calls in one case. When your AI asks it to find jobs (`find_jobs`), it reads the public job feeds of Himalayas, Jobicy and Remote OK, and the Greenhouse, Lever and Ashby boards of companies you choose to watch. It never opens LinkedIn or any other job site. Your AI reads those pages in your own browser.
>
> The exception is your AI provider. Whatever your AI reads, including your profile, your CV, the postings and any email it opens for you, is sent to that provider (such as Anthropic or OpenAI) under its own terms. Shukatsu cannot change that.

Installing downloads the package from npm, and the Claude Code and Codex plugins from GitHub.

## Your data folder

- The folder is `~/Shukatsu`, or the path in `SHUKATSU_HOME`. [What each file holds](https://aghazy94.github.io/shukatsu/docs/privacy/#stored)
- On macOS and Linux only your account can read it. On Windows it takes the permissions of your user folder.
- **Settings > Export to a file** makes a backup, and **Import a file** restores one.
- **Settings > Delete everything** erases it. So does deleting the folder.

## Troubleshooting

Run `npx -y shukatsu@0.1.6 doctor` first. For anything else, see [Troubleshooting](https://aghazy94.github.io/shukatsu/docs/troubleshooting/).

## Update and uninstall

| Client | Update | Uninstall |
| --- | --- | --- |
| Claude Code | `claude plugin marketplace update shukatsu`, then `claude plugin update shukatsu@shukatsu` | `claude plugin uninstall shukatsu@shukatsu` |
| Codex | `codex plugin marketplace upgrade shukatsu` | `codex plugin remove shukatsu@shukatsu` |
| Claude desktop | Install the new `.mcpb` | **Settings > Extensions** |
| Other apps | Run the install command again with the new version | Remove the server entry |

Uninstalling leaves `~/Shukatsu` in place.

## Security

To report a vulnerability, follow [SECURITY.md](SECURITY.md). It also says what Shukatsu stores and what it protects against.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) to set up a checkout and run the checks. Coding agents follow [AGENTS.md](AGENTS.md). [ARCHITECTURE.md](ARCHITECTURE.md) explains how the pieces fit, [docs/decisions.md](docs/decisions.md) why they are that way, and [docs/known-gaps.md](docs/known-gaps.md) where help is useful.

## License

[MIT](LICENSE). Built by [Ahmed Ghazy](https://ahmed-ghazy.com). Shukatsu is free. If it helped you, you can [support its development](https://paypal.me/KinGaming69).
