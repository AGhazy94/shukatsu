// A posting of exactly the limit is stored whole; one character more is refused and leaves nothing behind.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { firstRulesInput } from "../../packages/shared/src/testing/rules.ts";
import { connectShukatsu, ok } from "../fake-board/mcp-client.mjs";
import { checkoutLaunch, job, rules, tables } from "./lifecycle.mjs";

const LIMIT = 100_000;

test("a posting of 100,000 characters is stored whole and one of 100,001 is refused", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "shukatsu-posting-size-"));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const mcp = await connectShukatsu({ home, clientName: "posting-size", launch: checkoutLaunch.mcp });
  t.after(() => mcp.close());
  ok("save_rules", await mcp.call("save_rules", firstRulesInput(rules, "Frontend roles.")));
  const withText = (url, length) => {
    const j = job(url, "Long Text Co");
    const tail = "\nJob reference: FB-LONG";
    return { ...j, postingText: "x".repeat(length - tail.length) + tail };
  };
  const refused = await mcp.call("claim_application", {
    origin: { kind: "elsewhere" },
    job: withText("https://long.example/jobs/2", LIMIT + 1),
    resolvedAsks: [],
  });
  assert.equal(refused.error?.code, "invalid_input", JSON.stringify(refused).slice(0, 300));
  assert.equal(tables(home).counts.applications, 0, "a refused claim left a row behind");
  const claimed = ok(
    "claim_application",
    await mcp.call("claim_application", {
      origin: { kind: "elsewhere" },
      job: withText("https://long.example/jobs/1", LIMIT),
      resolvedAsks: [],
    }),
  );
  assert.equal(claimed.kind, "claimed");
  const read = ok("get_application", await mcp.call("get_application", { applicationId: claimed.applicationId }));
  assert.equal(read.application.postings[0].text.length, LIMIT);
  assert.ok(read.application.postings[0].text.endsWith("Job reference: FB-LONG"));
});
