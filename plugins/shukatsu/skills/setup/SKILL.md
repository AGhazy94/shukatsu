---
name: setup
description: Onboards a new Shukatsu user, or changes their profile and rules, from their CV and a short interview. Use when the user asks to set up or change their job profile, or when a tool answers not_onboarded.
---

Call the Shukatsu MCP tool `get_playbook` with `{"name": "setup"}` and follow the steps it returns.

If no Shukatsu tool is available, its server is not running: tell the user to check it (`/mcp` in Claude Code and Codex) and to run `npx -y shukatsu@0.1.2 doctor`, which checks Node, the data folder and the database.
