import type { CountryCode, HttpUrl, SiteGuideContent, SiteId } from "@shukatsu/shared/domain";
import { firstRulesInput } from "@shukatsu/shared/testing/rules";
import { searchedWhole } from "@shukatsu/shared/testing/searches";
import { tools } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BUILTIN_SITES } from "@/modules/sites/builtin-guides";
import { latestGuide } from "@/modules/sites/sites.service";
import {
  DAY,
  err,
  firstRules,
  type Harness,
  HOUR,
  LINKEDIN,
  later,
  ok,
  openHarness,
  rules,
  T0,
} from "../../test/round-fixtures";

let h: Harness;
beforeEach(() => {
  h = openHarness("round");
});
afterEach(() => h.close());

const onboard = async () => ok(await h.ai.save_rules(firstRules));
const linkedin = "linkedin" as SiteId;
const wuzzuf = "wuzzuf" as SiteId;
const start = (siteIds: SiteId[], lookBack: { siteId: SiteId; days: number }[] = []) =>
  h.ai.start_round({ sites: { kind: "only", siteIds }, lookBack });
const searched = async (roundId: never, siteId: SiteId) => {
  const round = ok(await start([siteId]));
  return h.ai.finish_site({ roundId, siteId, outcome: searchedWhole(round, siteId), help: [] });
};
const searchedThrough = (siteId: SiteId) =>
  h.db.read((r) => r.get("SELECT searched_through FROM sites WHERE id = ?", siteId)?.searched_through ?? null);

const guide = (overrides: Partial<SiteGuideContent> = {}): SiteGuideContent => ({
  ...(BUILTIN_SITES[0]?.content as SiteGuideContent),
  jobId: {
    hosts: ["jobs.example.org"],
    extractors: [{ kind: "path_pattern", pattern: "/postings/(\\d+)" }],
    examples: [
      { url: "https://jobs.example.org/postings/123" as HttpUrl, siteJobId: "123" as never },
      { url: "https://www.jobs.example.org/postings/123?ref=x" as HttpUrl, siteJobId: "123" as never },
    ],
  },
  ...overrides,
});

describe("site guides", () => {
  it("serves the built-in guides approved, by id or by any URL on the site", async () => {
    const byId = ok(await h.ai.get_site_guide({ site: { kind: "id", siteId: linkedin } }));
    expect(byId).toMatchObject({ kind: "guide", site: { id: "linkedin", origin: "builtin" }, guide: { version: 1 } });
    expect(byId.kind === "guide" && byId.guide.review.state).toBe("approved");
    const byUrl = ok(await h.ai.get_site_guide({ site: { kind: "url", url: LINKEDIN.pane as HttpUrl } }));
    expect(byUrl).toMatchObject({ kind: "guide", site: { id: "linkedin" } });
    expect(
      ok(await h.ai.get_site_guide({ site: { kind: "url", url: "https://careers.acme.example/7" as HttpUrl } })),
    ).toEqual({ kind: "unknown_site" });
  });

  it("refuses a guide whose job-id rule does not give each example its id", async () => {
    const broken = guide({
      jobId: {
        hosts: ["jobs.example.org"],
        extractors: [{ kind: "query_param", name: "id" }],
        examples: [{ url: "https://jobs.example.org/postings/123" as HttpUrl, siteJobId: "123" as never }],
      },
    });
    const refused = err(
      await h.ai.save_site_guide({
        site: { kind: "new", name: "Example Jobs", homeUrl: "https://jobs.example.org/" as HttpUrl },
        origin: "researched",
        content: broken,
      }),
    );
    expect(refused).toMatchObject({
      code: "job_id_rules_failed",
      problems: [{ kind: "example_failed", got: { kind: "no_id" } }],
    });
    expect(
      ok(await h.ai.get_site_guide({ site: { kind: "url", url: "https://jobs.example.org/" as HttpUrl } })),
    ).toEqual({ kind: "unknown_site" });
  });

  it("keeps a saved guide out of rounds until the user approves it in the app", async () => {
    await onboard();
    const saved = ok(
      await h.ai.save_site_guide({
        site: { kind: "new", name: "Example Jobs", homeUrl: "https://jobs.example.org/" as HttpUrl },
        origin: "researched",
        content: guide(),
      }),
    );
    expect(saved).toEqual({ kind: "saved", siteId: "jobs-example-org", version: 1, review: "needs_review" });
    expect(
      err(
        await h.ai.save_site_guide({
          site: { kind: "new", name: "Example Jobs", homeUrl: "https://jobs.example.org/" as HttpUrl },
          origin: "researched",
          content: guide(),
        }),
      ),
    ).toMatchObject({ code: "site_already_exists", siteId: "jobs-example-org" });

    const site = "jobs-example-org" as SiteId;
    const before = ok(await start([site], [{ siteId: site, days: 2 }]));
    expect(before.notSearchable).toEqual([{ reason: "guide_needs_review", siteId: site, guideVersion: 1 }]);
    expect(h.services.web.approveSiteGuide(site, 1)).toBe("approved");
    const after = ok(await start([site], [{ siteId: site, days: 2 }]));
    expect(after.sites.map((s) => s.siteId)).toEqual([site]);

    // A changed built-in guide needs the user again before the next search.
    const v2 = ok(
      await h.ai.save_site_guide({ site: { kind: "existing", siteId: linkedin }, origin: "user", content: guide() }),
    );
    expect(v2).toMatchObject({ siteId: "linkedin", version: 2, review: "needs_review" });
    expect(h.services.web.approveSiteGuide(linkedin, 1)).toBe("not_latest");
    expect(h.services.web.approveSiteGuide("nosuchsite" as SiteId, 1)).toBe("not_found");
    expect(
      err(
        await h.ai.save_site_guide({
          site: { kind: "existing", siteId: "nosuchsite" as SiteId },
          origin: "user",
          content: guide(),
        }),
      ),
    ).toMatchObject({ code: "not_found", what: "site" });
  });

  it("keeps several sites served under one local origin apart, each by its own path prefix", async () => {
    const local = (prefix: string, pattern: string, example: string, id: string) =>
      h.ai.save_site_guide({
        site: { kind: "new", name: `Board ${prefix}`, homeUrl: `http://127.0.0.1:4870/${prefix}` as HttpUrl },
        origin: "user",
        content: guide({
          jobId: {
            hosts: [`127.0.0.1:4870/${prefix}`],
            extractors: [{ kind: "path_pattern", pattern }],
            examples: [{ url: `http://127.0.0.1:4870/${prefix}${example}` as HttpUrl, siteJobId: id as never }],
          },
        }),
      });
    const lnk = ok(await local("linkedin", "^/linkedin/jobs/view/(\\d+)", "/jobs/view/46/", "46"));
    const gh = ok(await local("greenhouse", "/jobs/(\\d+)", "/lumengrid/jobs/91", "91"));
    expect([lnk.siteId, gh.siteId]).toEqual(["127-0-0-1-4870-linkedin", "127-0-0-1-4870-greenhouse"]);

    const siteOf = async (u: string) => {
      const found = ok(await h.ai.get_site_guide({ site: { kind: "url", url: u as HttpUrl } }));
      return found.kind === "unknown_site" ? null : found.site.id;
    };
    expect(await siteOf("http://127.0.0.1:4870/linkedin/jobs/view/46/")).toBe(lnk.siteId);
    expect(await siteOf("http://127.0.0.1:4870/greenhouse/lumengrid/jobs/91")).toBe(gh.siteId);
    expect(await siteOf("http://127.0.0.1:4870/greenhouse")).toBe(gh.siteId);
    expect(await siteOf("http://127.0.0.1:4870/wuzzuf/jobs/p/abc")).toBeNull();
    expect(await siteOf("http://127.0.0.1:4999/linkedin/jobs/view/46/")).toBeNull();
  });
});

describe("rounds record the client", () => {
  it("stores the MCP client's name on the round it opens", async () => {
    await onboard();
    const named = h.services.as("ai", { client: () => "claude-code" });
    const round = ok(await named.start_round({ sites: { kind: "only", siteIds: [wuzzuf] }, lookBack: [] }));
    expect(h.db.read((r) => r.get("SELECT client FROM rounds WHERE id = ?", round.roundId)?.client)).toBe(
      "claude-code",
    );
  });
});

describe("search windows", () => {
  it("needs rules first, and a look-back on a site's first search", async () => {
    expect(err(await start([linkedin]))).toMatchObject({ code: "not_onboarded" });
    await onboard();
    const round = ok(await start([linkedin, wuzzuf], [{ siteId: wuzzuf, days: 3 }]));
    expect(round.resumed).toBe(false);
    expect(round.notSearchable).toEqual([{ reason: "first_search_needs_look_back", siteId: linkedin }]);
    const [site] = round.sites;
    expect(site).toMatchObject({
      siteId: "wuzzuf",
      firstSearch: true,
      window: { from: later(T0, -3 * DAY), to: T0 },
      // The smallest filter covering three days is the week, never the nearest (24 hours).
      filter: { kind: "covers_window", filter: { value: "within_1_week" } },
      state: { state: "pending" },
      claimsLast24h: 0,
    });
    // Calling again with the look-back adds the site to the open round.
    const again = ok(await start([linkedin], [{ siteId: linkedin, days: 3 }]));
    expect(again).toMatchObject({ resumed: true, roundId: round.roundId });
    expect(again.sites.map((s) => s.siteId).sort()).toEqual(["linkedin", "wuzzuf"]);
    expect(again.sites.find((s) => s.siteId === "linkedin")?.filter).toMatchObject({ filter: { value: "r259200" } });
  });

  it("follows the last finished search per site", async () => {
    await onboard();
    const first = ok(
      await start(
        [linkedin, wuzzuf],
        [
          { siteId: linkedin, days: 1 },
          { siteId: wuzzuf, days: 1 },
        ],
      ),
    );
    h.clock.now = later(T0, 2 * HOUR);
    expect(ok(await searched(first.roundId as never, linkedin))).toMatchObject({
      state: { state: "finished", coverage: { kind: "complete" } },
      searchedThrough: { kind: "through", at: T0 },
    });
    ok(await searched(first.roundId as never, wuzzuf));
    ok(await h.ai.finish_round({ roundId: first.roundId }));

    h.clock.now = later(T0, 2 * DAY);
    const second = ok(await start([linkedin, wuzzuf]));
    const windowOf = (id: string) => second.sites.find((s) => s.siteId === id);
    expect(windowOf("linkedin")).toMatchObject({
      firstSearch: false,
      window: { from: T0, to: later(T0, 2 * DAY) },
      filter: { filter: { value: "r172800" } },
    });
    expect(windowOf("wuzzuf")).toMatchObject({
      window: { from: T0 },
      filter: { filter: { value: "within_1_week" } },
    });
  });

  it("leaves the unfinished sites of a crashed round where they were", async () => {
    await onboard();
    h.db.write((w) => w.run("UPDATE sites SET searched_through = ? WHERE id = 'wuzzuf'", later(T0, -5 * DAY)));
    const round = ok(await start([linkedin, wuzzuf], [{ siteId: linkedin, days: 1 }]));
    ok(await searched(round.roundId as never, linkedin));
    // The process dies here: the round stays open with wuzzuf pending.
    h.clock.now = later(T0, HOUR);
    const resumed = ok(await start([linkedin, wuzzuf]));
    expect(resumed).toMatchObject({ roundId: round.roundId, resumed: true });
    expect(resumed.sites.find((s) => s.siteId === "wuzzuf")).toMatchObject({
      state: { state: "pending" },
      window: { from: later(T0, -5 * DAY), to: T0 },
    });
    expect(searchedThrough(wuzzuf)).toBe(later(T0, -5 * DAY));
    expect(searchedThrough(linkedin)).toBe(T0);

    const closed = ok(await h.ai.finish_round({ roundId: round.roundId }));
    expect(closed.report.sites.find((s) => s.siteId === "wuzzuf")?.state).toMatchObject({
      state: "stopped",
      reason: "round_closed",
    });
    expect(searchedThrough(wuzzuf)).toBe(later(T0, -5 * DAY));
    h.clock.now = later(T0, DAY);
    const next = ok(await start([wuzzuf]));
    expect(next.sites[0]).toMatchObject({ window: { from: later(T0, -5 * DAY), to: later(T0, DAY) } });
  });

  it("ignores a searched-through time in the future, with a warning", async () => {
    await onboard();
    const future = later(T0, 3 * DAY);
    h.db.write((w) => w.run("UPDATE sites SET searched_through = ? WHERE id = 'linkedin'", future));
    const warned = ok(await start([linkedin]));
    expect(warned.notSearchable).toEqual([{ reason: "searched_through_in_future", siteId: linkedin, stored: future }]);
    const looked = ok(await start([linkedin], [{ siteId: linkedin, days: 2 }]));
    expect(looked.sites[0]).toMatchObject({ firstSearch: true, window: { from: later(T0, -2 * DAY), to: T0 } });
  });

  it("moves searched-through only forward, records partial coverage, and keeps a stopped site's window", async () => {
    await onboard();
    const round = ok(
      await start(
        [linkedin, wuzzuf],
        [
          { siteId: linkedin, days: 10 },
          { siteId: wuzzuf, days: 2 },
        ],
      ),
    );
    const roundId = round.roundId as never;
    const outside = err(
      await h.ai.finish_site({
        roundId,
        siteId: linkedin,
        outcome: { ...searchedWhole(round, linkedin), reachedBackTo: { kind: "only_to", at: later(T0, HOUR) } },
        help: [],
      }),
    );
    expect(outside).toMatchObject({ code: "reached_back_outside_window" });
    const partial = ok(
      await h.ai.finish_site({
        roundId,
        siteId: linkedin,
        outcome: { ...searchedWhole(round, linkedin), reachedBackTo: { kind: "only_to", at: later(T0, -7 * DAY) } },
        help: ["sign_in"],
      }),
    );
    expect(partial.state).toMatchObject({
      state: "finished",
      coverage: { kind: "partial", uncovered: { from: later(T0, -10 * DAY), to: later(T0, -7 * DAY) } },
    });
    expect(
      err(
        await h.ai.finish_site({
          roundId,
          siteId: linkedin,
          outcome: { kind: "stopped", reason: "bot_check", note: "" },
          help: [],
        }),
      ),
    ).toMatchObject({ code: "site_not_pending_in_round", state: "finished" });
    const stopped = ok(
      await h.ai.finish_site({
        roundId,
        siteId: wuzzuf,
        outcome: { kind: "stopped", reason: "rate_limited", note: "1015" },
        help: [],
      }),
    );
    expect(stopped).toMatchObject({
      state: { state: "stopped", reason: "rate_limited" },
      searchedThrough: { kind: "never" },
    });

    const report = ok(await h.ai.finish_round({ roundId })).report;
    expect(report.uncovered).toEqual([
      { siteId: "linkedin", window: { from: later(T0, -10 * DAY), to: later(T0, -7 * DAY) } },
    ]);
    const late = { roundId, siteId: wuzzuf, outcome: searchedWhole(round, wuzzuf), help: [] };
    expect(err(await h.ai.finish_site(late))).toMatchObject({ code: "round_not_open" });
    expect(ok(await h.ai.finish_round({ roundId })).report).toEqual(report);
    expect(err(await h.ai.finish_round({ roundId: "rnd_nosuchround" as never }))).toMatchObject({
      code: "not_found",
      what: "round",
    });
  });
});

describe("days and places a round leaves out", () => {
  const finish = (round: Awaited<ReturnType<typeof started>>, notSearched: unknown[], skip: string[] = []) => {
    const whole = searchedWhole(round, linkedin);
    return h.ai.finish_site({
      roundId: round.roundId,
      siteId: linkedin,
      outcome: {
        ...whole,
        searches: whole.searches.filter((s) => !skip.includes(s.place)),
        notSearched: notSearched as never,
      },
      help: [],
    });
  };
  const started = async (days?: number) => ok(await start([linkedin], days ? [{ siteId: linkedin, days }] : []));
  const lookIn = async (remoteSearchIn: string[]) =>
    ok(await h.ai.save_rules(firstRulesInput({ ...rules, places: { ...rules.places, remoteSearchIn } })));

  it("finishes a site when one place has no search there, and keeps its guide", async () => {
    await lookIn(["Germany", "Atlantis"]);
    const round = await started(1);
    expect(err(await finish(round, [], ["Atlantis"]))).toMatchObject({ code: "searches_missing" });
    const ended = ok(await finish(round, [{ place: "Atlantis", why: "no_such_place" }], ["Atlantis"]));
    expect(ended.state).toMatchObject({
      state: "finished",
      notSearched: [{ place: "Atlantis", why: "no_such_place" }],
    });
    expect(searchedThrough(linkedin)).toBe(T0);
    expect(h.db.read((r) => latestGuide(r, linkedin))?.review.state).toBe("approved");
    ok(await h.ai.finish_round({ roundId: round.roundId }));
    h.clock.now = later(T0, DAY);
    expect((await started()).missed).toEqual([]);
  });

  it("does not finish a site where no search ran at all", async () => {
    await lookIn(["Germany"]);
    const round = await started(1);
    const all = round.sites[0]?.toSearch.places.map((p) => p.name) ?? [];
    const none = all.map((place) => ({ place, why: "empty_page" }));
    expect(err(await finish(round, none, all))).toMatchObject({ code: "searches_missing" });
    expect(searchedThrough(linkedin)).toBeNull();
  });

  it("offers a search the site cut off or showed empty again in the next round", async () => {
    await lookIn(["Germany", "Canada"]);
    const round = await started(2);
    ok(await finish(round, [{ place: "Canada", why: "empty_page" }], ["Canada"]));
    ok(await h.ai.finish_round({ roundId: round.roundId }));
    h.clock.now = later(T0, DAY);
    expect((await started()).missed).toEqual([
      { siteId: linkedin, window: { from: later(T0, -2 * DAY), to: T0 }, places: ["Canada"] },
    ]);
  });

  it("searches only the days the user asks for, reports the ones left out, and offers them next time", async () => {
    await onboard();
    h.db.write((w) => w.run("UPDATE sites SET searched_through = ? WHERE id = 'linkedin'", later(T0, -4 * DAY)));
    const round = await started(1);
    expect(round.sites[0]).toMatchObject({ window: { from: later(T0, -DAY), to: T0 }, firstSearch: false });
    ok(await finish(round, []));
    const leftOut = { from: later(T0, -4 * DAY), to: later(T0, -DAY) };
    const { report } = ok(await h.ai.finish_round({ roundId: round.roundId }));
    expect(report.uncovered).toEqual([{ siteId: linkedin, window: leftOut }]);

    h.clock.now = later(T0, DAY);
    const next = await started();
    expect(next.sites[0]).toMatchObject({ window: { from: T0 } });
    expect(next.missed).toEqual([{ siteId: linkedin, window: leftOut, places: [] }]);

    const wider = await started(5);
    expect(wider).toMatchObject({ roundId: next.roundId, missed: [] });
    expect(wider.sites[0]).toMatchObject({ window: { from: later(T0, -4 * DAY), to: later(T0, DAY) } });
    ok(await finish(wider, []));
    ok(await h.ai.finish_round({ roundId: next.roundId }));
    h.clock.now = later(T0, 2 * DAY);
    expect((await started()).missed).toEqual([]);
  });

  it("takes a time without milliseconds", () => {
    const outcome = { kind: "searched", reachedBackTo: { kind: "only_to", at: "2026-12-19T10:00:00Z" }, searches: [] };
    const parsed = tools.finish_site.input.parse({ roundId: "rnd_12345678", siteId: "linkedin", outcome, help: [] });
    expect(parsed.outcome).toMatchObject({ reachedBackTo: { at: "2026-12-19T10:00:00.000Z" } });
  });
});

describe("a site stopped at a block", () => {
  const stop = (roundId: string, siteId: SiteId, reason: string, userSaid?: string) =>
    h.ai.finish_site({
      roundId: roundId as never,
      siteId,
      outcome: { kind: "stopped", reason: reason as "bot_check", note: "", userSaid },
      help: [],
    });
  const stateOf = (round: { sites: { siteId: string; state: unknown }[] }, id: string) =>
    round.sites.find((s) => s.siteId === id)?.state;

  it("is not given up at a sign-in page or a bot check before the user has answered", async () => {
    await onboard();
    const { roundId } = ok(await start([wuzzuf], [{ siteId: wuzzuf, days: 1 }]));
    for (const reason of ["needs_sign_in", "bot_check"])
      for (const silent of [undefined, "", "  "])
        expect(err(await stop(roundId, wuzzuf, reason, silent))).toMatchObject({
          code: "ask_user_first",
          siteId: wuzzuf,
          reason,
        });
    expect(stateOf(ok(await start([wuzzuf])), "wuzzuf")).toEqual({ state: "pending" });
    expect(ok(await stop(roundId, wuzzuf, "bot_check", "Skip Wuzzuf")).state).toMatchObject({ reason: "bot_check" });
  });

  it("needs no answer from the user for a block they cannot clear", async () => {
    await onboard();
    const { roundId } = ok(await start([wuzzuf], [{ siteId: wuzzuf, days: 1 }]));
    expect(ok(await stop(roundId, wuzzuf, "rate_limited")).state).toMatchObject({ reason: "rate_limited" });
  });

  it("goes on in the same round, with the same window, when start_round names it", async () => {
    await onboard();
    const first = ok(
      await start(
        [linkedin, wuzzuf],
        [
          { siteId: linkedin, days: 1 },
          { siteId: wuzzuf, days: 3 },
        ],
      ),
    );
    ok(await stop(first.roundId, wuzzuf, "bot_check", "Not now"));
    ok(await searched(first.roundId as never, linkedin));
    h.clock.now = later(T0, HOUR);

    const all = ok(await h.ai.start_round({ sites: { kind: "all_enabled" }, lookBack: [] }));
    expect(stateOf(all, "wuzzuf")).toMatchObject({ state: "stopped" });

    const again = ok(await start([linkedin, wuzzuf]));
    expect(again).toMatchObject({ roundId: first.roundId, resumed: true, notSearchable: [] });
    expect(again.sites.find((s) => s.siteId === "wuzzuf")).toMatchObject({
      state: { state: "pending" },
      window: { from: later(T0, -3 * DAY), to: T0 },
    });
    expect(stateOf(again, "linkedin")).toMatchObject({ state: "finished" });

    ok(await searched(first.roundId as never, wuzzuf));
    const { report } = ok(await h.ai.finish_round({ roundId: first.roundId }));
    expect(stateOf(report, "wuzzuf")).toMatchObject({ state: "finished" });
  });

  it("stays stopped when its guide is what broke", async () => {
    await onboard();
    const { roundId } = ok(await start([wuzzuf], [{ siteId: wuzzuf, days: 1 }]));
    ok(await stop(roundId, wuzzuf, "guide_broken"));
    expect(stateOf(ok(await start([wuzzuf])), "wuzzuf")).toMatchObject({ state: "stopped", reason: "guide_broken" });
  });
});

describe("skip_job", () => {
  it("records skips with their reasons and keeps jobs over the cap as leads for the next round", async () => {
    await onboard();
    const round = ok(await start([linkedin], [{ siteId: linkedin, days: 1 }]));
    const roundId = round.roundId as never;
    const recorded = ok(
      await h.ai.skip_job({
        roundId,
        siteId: linkedin,
        jobs: [
          {
            url: "https://www.linkedin.com/jobs/view/4000000001/" as HttpUrl,
            employer: { kind: "named", name: "Lumen Labs" },
            title: "Backend Engineer",
            why: { kind: "skipped", reason: "stack_mismatch", note: "Java only" },
          },
          {
            url: "https://www.linkedin.com/jobs/view/4000000002/" as HttpUrl,
            employer: { kind: "named", name: "Nile Cloud" },
            title: "Frontend Engineer",
            why: { kind: "left_over" },
          },
        ],
      }),
    );
    expect(recorded).toEqual({ kind: "recorded", skipped: 1, leftOverAsLeads: 1 });
    expect(
      err(
        await h.ai.skip_job({
          roundId,
          siteId: wuzzuf,
          jobs: [
            {
              url: "https://wuzzuf.net/jobs/p/abc" as HttpUrl,
              employer: { kind: "named", name: "X" },
              title: "Y",
              why: { kind: "left_over" },
            },
          ],
        }),
      ),
    ).toMatchObject({ code: "site_not_pending_in_round", state: "absent" });
    const report = ok(await h.ai.finish_round({ roundId })).report;
    expect(report.sites[0]).toMatchObject({ skipped: [{ reason: "stack_mismatch", count: 1 }], leftOverAsLeads: 1 });

    h.clock.now = later(T0, DAY);
    const next = ok(await start([linkedin]));
    expect(next.leftOver).toEqual([
      expect.objectContaining({
        source: { kind: "round", siteId: "linkedin", siteJobId: "4000000002" },
        company: "Nile Cloud",
        posting: { kind: "not_read" },
      }),
    ]);
  });
});

it("never lets a tool approve a guide: approval is a web route", () => {
  const writes = Object.keys(h.ai).filter((name) => /approve/.test(name));
  expect(writes).toEqual([]);
  expect(typeof h.services.web.approveSiteGuide).toBe("function");
});

describe("a search counts only when every title was searched in every place", () => {
  const places = {
    remote: { kind: "anywhere" as const },
    inPerson: [{ country: "BR" as CountryCode, modes: ["hybrid" as const], cities: [] }],
    residencyLocked: "ask" as const,
    remoteSearchIn: ["Europe"],
  };
  const open = async () => {
    ok(await h.ai.save_rules(firstRulesInput({ ...rules, places }, "Brazil and remote in Europe.")));
    return ok(
      await start(
        [linkedin, wuzzuf],
        [
          { siteId: linkedin, days: 7 },
          { siteId: wuzzuf, days: 7 },
        ],
      ),
    );
  };

  it("lists, per site, the words and the user's own places", async () => {
    const { sites } = await open();
    const of = (id: SiteId) => sites.find((s) => s.siteId === id)?.toSearch;
    expect(of(linkedin)).toEqual({
      words: ['"Frontend Engineer" OR "Frontend Developer"'],
      places: [
        { name: "Brazil", value: null },
        { name: "Europe", value: "100506914", remoteOnly: true },
      ],
      notCovered: [],
    });
    expect(of(wuzzuf)).toEqual({
      words: ["Frontend Engineer", "Frontend Developer"],
      places: [{ name: "Whole site", value: null }],
      notCovered: [],
    });
  });

  it("refuses searched while one is missing, names it, and moves nothing", async () => {
    const round = await open();
    const outcome = searchedWhole(round, linkedin);
    const partial = { ...outcome, searches: outcome.searches.slice(0, 1) };
    const finish = (o: typeof outcome) =>
      h.ai.finish_site({ roundId: round.roundId, siteId: linkedin, outcome: o, help: [] });
    expect(err(await finish(partial))).toMatchObject({
      code: "searches_missing",
      missing: [{ place: "Europe", words: ['"Frontend Engineer" OR "Frontend Developer"'] }],
    });
    expect(searchedThrough(linkedin)).toBeNull();
    expect(ok(await finish(outcome))).toMatchObject({ state: { state: "finished" } });
    expect(searchedThrough(linkedin)).toBe(round.startedAt);
  });

  it("still lets a search that had to stop end without the list", async () => {
    const { roundId } = await open();
    const outcome = { kind: "stopped", reason: "rate_limited", note: "Read Brazil only." } as const;
    expect(ok(await h.ai.finish_site({ roundId, siteId: linkedin, outcome, help: [] }))).toMatchObject({
      state: { state: "stopped" },
      searchedThrough: { kind: "never" },
    });
  });

  it("reads a guide stored before coverage existed as one place, every wording", async () => {
    ok(await h.ai.save_rules(firstRulesInput({ ...rules, places }, "Brazil.")));
    h.db.write((w) =>
      w.run(
        "INSERT INTO site_guides SELECT site_id, version + 1, 'user', 'approved', reviewed_at, broken_note, json_remove(content, '$.coverage'), created_at FROM site_guides WHERE site_id = 'linkedin' ORDER BY version DESC LIMIT 1",
      ),
    );
    const round = ok(await start([linkedin], [{ siteId: linkedin, days: 7 }]));
    expect(round.sites.find((s) => s.siteId === linkedin)?.toSearch.places).toEqual([
      { name: "Whole site", value: null },
    ]);
  });
});
