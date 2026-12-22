// Two AI clients and the app on one data folder at once: no write is lost, and "no loosening during a round" holds across processes.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { firstRulesInput, sampleRules } from "../../packages/shared/src/testing/rules.ts";
import { searchedWhole } from "../../packages/shared/src/testing/searches.ts";
import { connectShukatsu, ok } from "../fake-board/mcp-client.mjs";
import { checkoutLaunch, job, rules, startWeb, stop, submitted, tables } from "./lifecycle.mjs";

const withAvoid = sampleRules({
  ...rules,
  avoid: { titles: [], fields: [{ text: "crypto", note: "", addedOn: "2026-12-20" }], companies: [], keywords: [] },
});
const loosen = { change: "avoid_remove", list: "fields", text: "crypto" };
const tighten = (text) => ({ change: "avoid_add", list: "keywords", text, note: "" });

test("two clients and the app write one folder at once; nothing is lost and no loosening gets through a round", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "shukatsu-concurrent-"));
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const a = await connectShukatsu({ home, clientName: "client-a", launch: checkoutLaunch.mcp });
  const b = await connectShukatsu({ home, clientName: "client-b", launch: checkoutLaunch.mcp });
  const web = await startWeb(home, checkoutLaunch.open);
  t.after(async () => {
    await Promise.all([a.close(), b.close()]);
    await stop(web.child);
  });
  const rulesCall = (client, changes, version) =>
    client.call("save_rules", {
      base: { kind: "version", version },
      changes,
      userSaid: "A change the user asked for.",
    });
  const webRules = async (changes, version) =>
    (
      await web.api("POST", "/tools/save_rules", {
        base: { kind: "version", version },
        changes,
        userSaid: "A change the user asked for.",
      })
    ).json;

  ok("save_rules", await a.call("save_rules", firstRulesInput(withAvoid, "Frontend roles, crypto avoided.")));
  ok("save_sites", await a.call("save_sites", { siteIds: ["linkedin"] }));
  const started = ok(
    "start_round",
    await a.call("start_round", {
      sites: { kind: "only", siteIds: ["linkedin"] },
      lookBack: [{ siteId: "linkedin", days: 7 }],
    }),
  );

  // A round client A opened stops a loosening from client B, but not from the user in the app.
  const refused = await rulesCall(b, [loosen], 1);
  assert.equal(refused.error?.code, "loosening_refused_during_round", JSON.stringify(refused));
  const byUser = await webRules([loosen], 1);
  assert.equal(byUser.result?.version, 2, JSON.stringify(byUser));
  const stale = await rulesCall(b, [tighten("unpaid")], 1);
  assert.equal(stale.error?.code, "stale_rules_version", JSON.stringify(stale));
  assert.equal(ok("save_rules", await rulesCall(b, [tighten("unpaid")], 2)).version, 3);
  ok(
    "finish_site",
    await a.call("finish_site", {
      roundId: started.roundId,
      siteId: "linkedin",
      outcome: searchedWhole(started, "linkedin"),
      help: [],
    }),
  );
  ok("finish_round", await a.call("finish_round", { roundId: started.roundId }));
  const loosened = await rulesCall(b, [{ change: "avoid_remove", list: "keywords", text: "unpaid" }], 3);
  assert.equal(loosened.result?.version, 4, `after the round closed: ${JSON.stringify(loosened)}`);

  // Both clients claim and confirm 12 jobs each while the app edits the rules 12 times and reads the list.
  const round = ok(
    "start_round",
    await a.call("start_round", {
      sites: { kind: "only", siteIds: ["linkedin"] },
      lookBack: [{ siteId: "linkedin", days: 7 }],
    }),
  );
  const origin = { kind: "round", roundId: round.roundId, siteId: "linkedin" };
  const claimAll = async (client, label) => {
    const ids = [];
    for (let i = 0; i < 12; i++) {
      const claimed = ok(
        "claim_application",
        await client.call("claim_application", {
          origin,
          job: job(`https://www.linkedin.com/jobs/view/${label}${i}/`, `Company ${label}${i}`),
          resolvedAsks: [],
        }),
      );
      assert.equal(claimed.kind, "claimed", `${label}${i}: ${JSON.stringify(claimed)}`);
      ok("confirm_application", await client.call("confirm_application", submitted(claimed.applicationId)));
      ids.push(claimed.applicationId);
    }
    return ids;
  };
  let accepted = 0;
  const editRules = async () => {
    for (let i = 0; i < 12; i++) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const { versions } = (await web.api("GET", "/rules/history")).json;
        const latest = Math.max(...versions.map((v) => v.version));
        const out = await webRules(
          [{ change: "set_writing", value: { ...rules.writing, maxLetterWords: 100 + i } }],
          latest,
        );
        if (out.result) {
          accepted++;
          break;
        }
        assert.equal(out.error?.code, "stale_rules_version", JSON.stringify(out));
      }
      assert.equal((await web.api("GET", "/applications")).status, 200);
    }
  };
  const [idsA, idsB] = await Promise.all([claimAll(a, "a"), claimAll(b, "b"), editRules()]);
  assert.equal(accepted, 12);

  // A claim the AI never confirms, settled in the app while client A finishes the round.
  const open = ok(
    "claim_application",
    await a.call("claim_application", {
      origin,
      job: job("https://www.linkedin.com/jobs/view/open1/", "Company open"),
      resolvedAsks: [],
    }),
  );
  ok(
    "finish_site",
    await a.call("finish_site", {
      roundId: round.roundId,
      siteId: "linkedin",
      outcome: searchedWhole(round, "linkedin"),
      help: [],
    }),
  );
  const [settled, finished] = await Promise.all([
    web.api("POST", `/applications/${open.applicationId}/settle`, { outcome: { kind: "sent" } }),
    a.call("finish_round", { roundId: round.roundId }),
  ]);
  assert.equal(settled.status, 200, JSON.stringify(settled.json));
  assert.ok(finished.result?.report, JSON.stringify(finished));

  // Nothing lost, and each door reads what the other wrote.
  const { counts, integrity, foreignKeys } = tables(home);
  assert.equal(integrity, "ok");
  assert.equal(foreignKeys, 0);
  assert.equal(counts.applications, 25);
  assert.equal(counts.postings, 25);
  const versions = (await web.api("GET", "/rules/history")).json.versions.map((v) => v.version).sort((x, y) => x - y);
  assert.deepEqual(
    versions,
    Array.from({ length: 4 + 12 }, (_, i) => i + 1),
    "rules versions are gapless: no edit was lost or doubled",
  );
  assert.equal((await web.api("GET", "/applications")).json.applications.length, 25);
  for (const id of [...idsA, ...idsB, open.applicationId]) {
    const read = ok("get_application", await b.call("get_application", { applicationId: id }));
    assert.equal(read.application.state.stage, "applied", id);
  }
});
