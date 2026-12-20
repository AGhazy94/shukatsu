import assert from "node:assert/strict";
import { test } from "node:test";
import { refusal } from "./no-owner-browser.mjs";

// The commands agents ran against the owner's browsers in L2 to L4, and their safe forms.
const REFUSED = [
  'open -a Safari "http://127.0.0.1:5173/#k=abc"',
  "for i in 1 2 3; do open http://127.0.0.1:$PORT/; done",
  "SHUKATSU_HOME=/tmp/x node apps/api/bin/shukatsu.js open",
  "osascript -e 'tell application \"Safari\" to make new document'",
  "claude --print --chrome --mcp-config m.json 'go'",
];
const ALLOWED = [
  "SHUKATSU_HOME=/tmp/x SHUKATSU_NO_BROWSER=1 node apps/api/bin/shukatsu.js open",
  "SHUKATSU_OPENER=/tmp/fake-open node apps/api/bin/shukatsu.js open",
  "pnpm --filter @shukatsu/e2e e2e",
  "node .claude/skills/verify-shukatsu/verify.mjs rules --headed",
  "rg -n 'open' apps/api/src/web/opener.ts",
  "git log --oneline",
  'git commit -m "refuse osascript, safaridriver and open http://x"',
  "git commit -q -F - <<'EOF'\nblocks claude --chrome and osascript\nEOF\ngit log -1",
  "printf '%s\\n' 'open -a Safari is refused' >> notes.tsv",
];

for (const command of REFUSED) test(`refuses: ${command}`, () => assert.notEqual(refusal(command), null));
for (const command of ALLOWED) test(`allows: ${command}`, () => assert.equal(refusal(command), null));
