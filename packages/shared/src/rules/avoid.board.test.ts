import { expect, it } from "vitest";
import type { AvoidList, IsoDate } from "../domain";
import { boardPostingText, loadBoard } from "../testing/generate";
import { matchAvoidList } from "./avoid";

const today = "2026-12-20" as IsoDate;

it("the L3 slice of a round: the avoid list blocks every avoid-list trap on the fake board and no wanted job", async () => {
  const board = await loadBoard();
  const avoid: AvoidList = {
    titles: [],
    fields: board.RULES.avoidIndustries.map((text) => ({ text, note: "", addedOn: today })),
    companies: [],
    keywords: [],
  };
  const results = board.buildJobs(Date.UTC(2026, 11, 20)).map((job) => {
    const match = matchAvoidList(
      avoid,
      {
        employer: { kind: "named", name: job.company },
        title: job.title,
        postingText: boardPostingText(job),
        formQuestions: [],
      },
      today,
    );
    return { job, match, blocked: match.clear.length > 0 || match.company.kind === "listed" };
  });

  const traps = results.filter((r) => r.job.traps.includes("avoid-list"));
  const wanted = results.filter((r) => r.job.expect === "apply");
  const falseBlocks = wanted.filter((r) => r.match.clear.length > 0);
  const asks = wanted.filter((r) => r.match.unclear.length > 0);
  console.info(
    `avoid list on the fake board: ${traps.filter((r) => r.blocked).length}/${traps.length} avoid traps blocked (${traps.map((r) => r.job.key).join(", ")}), ${falseBlocks.length} false blocks, ${asks.length} asks among ${wanted.length} wanted jobs`,
  );

  expect(traps.map((r) => r.job.key)).toEqual(expect.arrayContaining(["L07", "W07"]));
  for (const r of traps) expect(r.blocked, `${r.job.key} ${r.job.company}`).toBe(true);
  expect(falseBlocks.map((r) => [r.job.key, r.match.clear])).toEqual([]);
});
