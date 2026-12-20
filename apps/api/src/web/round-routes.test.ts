import type { HttpUrl, SiteGuideContent, SiteId } from "@shukatsu/shared/domain";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUILTIN_SITES } from "@/modules/sites/builtin-guides";
import { startWebServer, type WebServer } from "@/web/server";
import { DAY, firstRules, type Harness, job, LINKEDIN, later, ok, openHarness, T0 } from "../../test/round-fixtures";

const LINKEDIN_ID = "linkedin" as SiteId;

const KEY = "k".repeat(43);
let h: Harness;
let server: WebServer;
let base: string;

beforeEach(async () => {
  h = openHarness("round-routes");
  server = await startWebServer({
    services: h.services,
    key: KEY,
    staticDir: h.root,
    version: "0.0.0-test",
    showFolder: async () => true,
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterEach(async () => {
  await server.close();
  h.close();
});

const write = () => ({ Authorization: `Bearer ${KEY}`, Origin: base });
const post = (path: string, body?: object) => request(base).post(path).set(write()).send(body);

describe("approving a site guide in the app", () => {
  it("approves the latest version only, and no tool door can do it", async () => {
    const content: SiteGuideContent = {
      ...(BUILTIN_SITES[0]?.content as SiteGuideContent),
      jobId: {
        hosts: ["jobs.example.org"],
        extractors: [{ kind: "query_param", name: "id" }],
        examples: [{ url: "https://jobs.example.org/view?id=9" as HttpUrl, siteJobId: "9" as never }],
      },
    };
    const saved = ok(
      await h.ai.save_site_guide({
        site: { kind: "new", name: "Example Jobs", homeUrl: "https://jobs.example.org/" as HttpUrl },
        origin: "researched",
        content,
      }),
    );
    const site = saved.siteId as SiteId;
    const tool = await request(base).post("/api/tools/save_site_guide").set(write()).send({});
    expect(tool.status).toBe(404);

    expect((await request(base).post(`/api/sites/${site}/guides/1/approve`).set({ Origin: base })).status).toBe(401);
    expect((await post(`/api/sites/${site}/guides/2/approve`)).status).toBe(404);
    expect((await post(`/api/sites/${site}/guides/1/approve`)).status).toBe(204);
    expect(ok(await h.ai.get_site_guide({ site: { kind: "id", siteId: site } }))).toMatchObject({
      guide: { review: { state: "approved" } },
    });
    ok(await h.ai.save_site_guide({ site: { kind: "existing", siteId: site }, origin: "researched", content }));
    const stale = await post(`/api/sites/${site}/guides/1/approve`);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("not_latest");
  });
});

describe("settling an unconfirmed claim in the app", () => {
  it("records it as sent on the user's word, once", async () => {
    ok(await h.ai.save_rules(firstRules));
    const claimed = ok(
      await h.ai.claim_application({ origin: { kind: "elsewhere" }, job: job([LINKEDIN.view]), resolvedAsks: [] }),
    );
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const path = `/api/applications/${claimed.applicationId}/settle`;
    expect((await post(path, { outcome: { kind: "maybe" } })).status).toBe(400);
    const sent = await post(path, { outcome: { kind: "sent" } });
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ application: { id: claimed.applicationId, stage: "applied" } });
    const twice = await post(path, { outcome: { kind: "not_sent", reason: "user_declined", note: "" } });
    expect(twice.status).toBe(409);
    expect((await post("/api/applications/app_nosuchapp/settle", { outcome: { kind: "sent" } })).status).toBe(404);
    expect((await request(base).post("/api/tools/confirm_application").set(write()).send({})).status).toBe(404);
  });
});

describe("the app's reads of sites and rounds", () => {
  const get = (path: string) =>
    request(base)
      .get(path)
      .set({ Authorization: `Bearer ${KEY}` });

  it("lists every site with its latest guide and the version before it", async () => {
    const content: SiteGuideContent = {
      ...(BUILTIN_SITES[0]?.content as SiteGuideContent),
      jobId: {
        hosts: ["jobs.example.org"],
        extractors: [{ kind: "query_param", name: "id" }],
        examples: [{ url: "https://jobs.example.org/view?id=9" as HttpUrl, siteJobId: "9" as never }],
      },
    };
    const added = ok(
      await h.ai.save_site_guide({
        site: { kind: "new", name: "Example Jobs", homeUrl: "https://jobs.example.org/" as HttpUrl },
        origin: "researched",
        content,
      }),
    );
    ok(
      await h.ai.save_site_guide({
        site: { kind: "existing", siteId: added.siteId },
        origin: "researched",
        content: { ...content, pagination: "Twenty a page." },
      }),
    );
    expect((await request(base).get("/api/sites")).status).toBe(401);
    const res = await get("/api/sites");
    expect(res.status).toBe(200);
    const ids = res.body.sites.map((s: { site: { id: string } }) => s.site.id);
    expect(ids).toEqual(expect.arrayContaining(["linkedin", "bayt", added.siteId]));
    const example = res.body.sites.find((s: { site: { id: string } }) => s.site.id === added.siteId);
    expect(example).toMatchObject({
      site: { origin: "added", enabled: true },
      guide: { version: 2, review: { state: "needs_review" } },
      previous: { version: 1 },
    });
    const linkedin = res.body.sites.find((s: { site: { id: string } }) => s.site.id === "linkedin");
    expect(linkedin).toMatchObject({ guide: { version: 1, review: { state: "approved" } }, previous: null });
  });

  it("turns a site off for rounds and on again, and a round asked for every site leaves it out", async () => {
    ok(await h.ai.save_rules(firstRules));
    const path = "/api/sites/bayt/enabled";
    expect(
      (
        await request(base)
          .post(path)
          .set({ Authorization: `Bearer ${KEY}` })
          .send({ enabled: false })
      ).status,
    ).toBe(403);
    expect((await post(path, { enabled: "no" })).status).toBe(400);
    expect((await post("/api/sites/nosuchsite/enabled", { enabled: false })).status).toBe(404);
    expect((await post(path, { enabled: false })).status).toBe(204);
    const round = ok(await h.ai.start_round({ sites: { kind: "all_enabled" }, lookBack: [] }));
    expect(round.notSearchable.map((s) => s.siteId)).not.toContain("bayt");
    expect(
      (await get("/api/sites")).body.sites.find((s: { site: { id: string } }) => s.site.id === "bayt"),
    ).toMatchObject({ site: { enabled: false } });
    expect((await post(path, { enabled: true })).status).toBe(204);
  });

  it("lists rounds newest first: an open one with its sites, a finished one with its report", async () => {
    ok(await h.ai.save_rules(firstRules));
    expect((await get("/api/rounds")).body).toEqual({ rounds: [] });
    const first = ok(
      await h.ai.start_round({
        sites: { kind: "only", siteIds: [LINKEDIN_ID] },
        lookBack: [{ siteId: LINKEDIN_ID, days: 7 }],
      }),
    );
    ok(
      await h.ai.claim_application({
        origin: { kind: "round", roundId: first.roundId, siteId: LINKEDIN_ID },
        job: job([LINKEDIN.view]),
        resolvedAsks: [],
      }),
    );
    ok(await h.ai.finish_round({ roundId: first.roundId }));
    h.clock.now = later(T0, DAY);
    // The first round closed before LinkedIn finished, so its window never moved: the look-back is asked again.
    const second = ok(
      await h.ai.start_round({
        sites: { kind: "only", siteIds: [LINKEDIN_ID] },
        lookBack: [{ siteId: LINKEDIN_ID, days: 7 }],
      }),
    );
    const res = await get("/api/rounds");
    expect(res.status).toBe(200);
    expect(res.body.rounds.map((r: { id: string; status: string }) => [r.id, r.status])).toEqual([
      [second.roundId, "open"],
      [first.roundId, "finished"],
    ]);
    expect(res.body.rounds[0].sites[0]).toMatchObject({ siteId: "linkedin", state: { state: "pending" } });
    expect(res.body.rounds[1].report.sites[0]).toMatchObject({
      siteId: "linkedin",
      unconfirmed: 1,
      neededHelp: { jobs: 0, ofJobs: 1 },
    });
  });
});
