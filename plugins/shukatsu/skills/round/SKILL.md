---
name: round
description: Runs one round of job applications with Shukatsu. Searches the sites the user chose inside each site's window, applies only through Shukatsu's gate, and records every job on their computer. Run only when the user asks for a round; never rerun or schedule one.
---

Call the Shukatsu MCP tool `get_playbook` with `{"name": "round"}` and follow the steps it returns.

If no Shukatsu tool is available, its server is not running: tell the user to check it (`/mcp` in Claude Code and Codex) and to run `npx -y shukatsu@0.1.1 doctor`, which checks Node, the data folder and the database.
