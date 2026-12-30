import { expect, launch, skipOnboarding } from "./app.ts";
import { chooseSites, FIRST_RULES, type Mcp, ok, seen, test } from "./mcp.ts";

const linkedin = (id: string) => `https://www.linkedin.com/jobs/view/${id}/`;

async function claimed(mcp: Mcp, origin: object, company: string, url: string) {
  const outcome = await mcp.call("claim_application", { origin, job: seen(company, url), resolvedAsks: [] });
  expect(outcome.result?.kind).toBe("claimed");
  return outcome.result?.applicationId as string;
}

test("Today shows a round in progress, then its report with the help share per site", async ({ page, app, mcp }) => {
  await launch(page, app);
  await skipOnboarding(page);
  await expect(page.getByRole("heading", { name: "No rounds yet" })).toBeVisible();
  await mcp.call("save_rules", FIRST_RULES);
  await chooseSites(mcp, "linkedin", "wuzzuf");
  const round = await mcp.call("start_round", {
    sites: { kind: "only", siteIds: ["linkedin", "wuzzuf"] },
    lookBack: [
      { siteId: "linkedin", days: 7 },
      { siteId: "wuzzuf", days: 7 },
    ],
  });
  const roundId = round.result?.roundId as string;
  await page.reload();
  const rounds = page.getByRole("region", { name: "Rounds" });
  await expect(rounds.getByText("Round in progress")).toBeVisible();

  const origin = { kind: "round", roundId, siteId: "linkedin" };
  const sent = await claimed(mcp, origin, "Lumen Grid", linkedin("4100000001"));
  await mcp.call("confirm_application", {
    applicationId: sent,
    outcome: {
      kind: "submitted",
      successMarker: "Your application was sent",
      cvSent: { kind: "site_profile" },
      pagePdf: { kind: "none" },
      formQuestions: [],
      help: ["captcha"],
    },
  });
  await claimed(mcp, origin, "Nile Cloud", linkedin("4100000002"));
  const searched = { kind: "searched", reachedBackTo: { kind: "whole_window" } };
  await mcp.call("finish_site", { roundId, siteId: "linkedin", outcome: searched, help: [] });
  await mcp.call("skip_job", {
    roundId,
    siteId: "wuzzuf",
    jobs: [
      {
        url: "https://wuzzuf.net/jobs/p/a1-sales-engineer-cairo-egypt",
        employer: { kind: "named", name: "Delta Works" },
        title: "Sales Engineer",
        why: { kind: "skipped", reason: "title_mismatch", note: "" },
      },
    ],
  });
  await mcp.call("finish_site", {
    roundId,
    siteId: "wuzzuf",
    outcome: { kind: "stopped", reason: "needs_sign_in", note: "", userSaid: "Skip it" },
    help: ["sign_in"],
  });
  await mcp.call("finish_round", { roundId });

  await page.reload();
  await expect(rounds.getByText("Last round")).toBeVisible();
  await expect(rounds.getByRole("img", { name: "50% of jobs on LinkedIn needed your help" })).toBeVisible();
  await expect(rounds.getByText("CAPTCHA ×1")).toBeVisible();
  await expect(rounds.getByText("Not finished: you were signed out.", { exact: false })).toBeVisible();
  await rounds.getByText("Why 1 job was not sent").click();
  await expect(rounds.getByText("Title outside your rules")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(width).toBeLessThanOrEqual(0);
});

test("the user settles unconfirmed claims on Today: one sent, one not sent with the reason", async ({
  page,
  app,
  mcp,
}) => {
  await launch(page, app);
  await skipOnboarding(page);
  await mcp.call("save_rules", FIRST_RULES);
  const elsewhere = { kind: "elsewhere" };
  const first = await claimed(mcp, elsewhere, "Qamar Health", "https://jobs.example/qamar/1");
  const second = await claimed(mcp, elsewhere, "شركة النخبة", "https://jobs.example/nokhba/1");
  await page.reload();
  await expect(page.getByText("Submitted, unconfirmed")).toHaveCount(2);

  await page.getByRole("button", { name: "Yes, it was sent" }).first().click();
  await expect(page.getByText("Marked as applied.")).toBeVisible();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await page.getByRole("button", { name: "Mark as not sent" }).click();
  await expect(page.getByText("Choose why nothing was sent.")).toBeVisible();
  await page.getByLabel("Why was nothing sent?").selectOption({ label: "The posting had closed" });
  await page.getByRole("button", { name: "Mark as not sent" }).click();
  await expect(page.getByText("Marked as not sent.", { exact: false })).toBeVisible();

  const one = await mcp.call("get_application", { applicationId: first });
  const two = await mcp.call("get_application", { applicationId: second });
  const states = [one, two].map((o) => (ok(o).application as { state: { stage: string } }).state.stage).sort();
  expect(states).toEqual(["applied", "saved"]);
  await page.reload();
  await expect(page.getByText("Submitted, unconfirmed")).toHaveCount(0);
});
