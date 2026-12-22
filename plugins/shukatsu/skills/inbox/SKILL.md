---
name: inbox
description: Looks through the user's email for replies to their job applications and lists what waits for them, such as an interview invitation, a test or a form. Run only when the user asks, or says yes at the end of a round.
---

Call the Shukatsu MCP tool `get_playbook` with `{"name": "inbox"}` and follow the steps it returns.

If no Shukatsu tool is available, its server is not running: tell the user to check it (`/mcp` in Claude Code and Codex) and to run `npx -y shukatsu@0.1.0 doctor`, which checks Node, the data folder and the database.
