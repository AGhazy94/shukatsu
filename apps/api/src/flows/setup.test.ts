import type { SiteId } from "@shukatsu/shared/domain";
import { emptyProfileFacts } from "@shukatsu/shared/rules/profile";
import type { ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureBuiltinSites } from "@/modules/sites/sites.service";
import { err, firstRules, type Harness, ok, openNewUser } from "../../test/round-fixtures";

let h: Harness;
beforeEach(() => {
  h = openNewUser("setup");
});
afterEach(() => h.close());

const ids = (...names: string[]) => names as SiteId[];

async function sites() {
  const [part] = ok(await h.ai.get_profile({ parts: ["sites"] })).parts;
  if (part?.part !== "sites") throw new Error("no sites part");
  return part.sites;
}
const chosen = async () => (await sites()).filter((s) => s.enabled).map((s) => s.id);
const siteGap = { section: "sites", field: "review" };
async function gaps() {
  const [part] = ok(await h.ai.get_profile({ parts: ["gaps"] })).parts;
  if (part?.part !== "gaps") throw new Error("no gaps part");
  return part.gaps;
}

describe("the sites a new user searches", () => {
  it("offers the built-in sites and chooses none of them", async () => {
    const offered = await sites();
    expect(offered.map((s) => s.id)).toEqual(expect.arrayContaining(["linkedin", "wuzzuf", "indeed"]));
    expect(offered.find((s) => s.id === "linkedin")).toMatchObject({ name: "LinkedIn", guide: "approved" });
    expect(await chosen()).toEqual([]);
    expect(await gaps()).toContainEqual(siteGap);
  });

  it("searches exactly the sites the user picked, and a second pick replaces the first", async () => {
    ok(await h.ai.save_sites({ siteIds: ids("linkedin", "bayt") }));
    expect(await chosen()).toEqual(["bayt", "linkedin"]);
    expect(await gaps()).not.toContainEqual(siteGap);
    ok(await h.ai.save_sites({ siteIds: ids("linkedin") }));
    expect(await chosen()).toEqual(["linkedin"]);
  });

  it("changes nothing when one of the sites is unknown", async () => {
    ok(await h.ai.save_sites({ siteIds: ids("linkedin") }));
    expect(err(await h.ai.save_sites({ siteIds: ids("bayt", "nosuchsite") }))).toMatchObject({
      code: "not_found",
      what: "site",
      id: "nosuchsite",
    });
    expect(await chosen()).toEqual(["linkedin"]);
  });

  it("opens no round until a site is chosen", async () => {
    ok(await h.ai.save_rules(firstRules));
    const refused = await h.ai.start_round({ sites: { kind: "all_enabled" }, lookBack: [] });
    expect(err(refused)).toMatchObject({ code: "no_sites_chosen" });
    expect(h.db.read((r) => r.all("SELECT id FROM rounds"))).toEqual([]);
    ok(await h.ai.save_sites({ siteIds: ids("linkedin") }));
    const round = ok(await h.ai.start_round({ sites: { kind: "all_enabled" }, lookBack: [] }));
    expect(round.notSearchable).toEqual([{ reason: "first_search_needs_look_back", siteId: "linkedin" }]);
  });

  it("keeps the user's choice when Shukatsu starts again", async () => {
    ok(await h.ai.save_sites({ siteIds: ids("wuzzuf") }));
    h.db.write((w) => ensureBuiltinSites(w, h.db.now()));
    expect(await chosen()).toEqual(["wuzzuf"]);
  });
});

describe("a personal detail marked as declined", () => {
  const identity = (over: Partial<ReturnType<typeof emptyProfileFacts>["identity"]>) =>
    ({ section: "identity", value: { ...emptyProfileFacts().identity, ...over } }) as const;
  const save = (sections: ToolInput<"save_profile">["sections"], declined?: ToolInput<"save_profile">["declined"]) =>
    h.ai.save_profile({ baseRevision: 1 as never, sections, confirm: [], ...(declined && { declined }) });
  const no = { state: "declined" } as const;

  it("is refused from the AI without the user's words, and nothing is saved", async () => {
    const birthday = { state: "answered", value: "1994-01-02" as never } as const;
    const outcome = await save([
      identity({ dateOfBirth: birthday, gender: no, maritalStatus: no, militaryStatus: no }),
    ]);
    expect(err(outcome)).toMatchObject({
      code: "decline_not_quoted",
      fields: ["identity.gender", "identity.maritalStatus", "identity.militaryStatus"],
    });
    expect(ok(await h.ai.get_profile({ parts: ["identity"] })).revision).toBe(1);
  });

  it("is saved with the user's words, and stays declined on later saves without them", async () => {
    ok(await save([identity({ gender: no })], [{ field: "identity.gender", userSaid: "I'd rather not say" }]));
    ok(
      await h.ai.save_profile({
        baseRevision: 2 as never,
        sections: [identity({ gender: no, city: { state: "answered", value: "Cairo" } })],
        confirm: [],
      }),
    );
    const [part] = ok(await h.ai.get_profile({ parts: ["identity"] })).parts;
    expect(part).toMatchObject({ value: { gender: { state: "declined" }, city: { value: "Cairo" } } });
  });

  it("needs no quote when the user does it in the app", async () => {
    const user = h.services.as("user");
    ok(await user.save_profile({ baseRevision: 1 as never, sections: [identity({ gender: no })], confirm: [] }));
  });
});
