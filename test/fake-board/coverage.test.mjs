import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { findable } from "./failures.mjs";
import { connectShukatsu, ok } from "./mcp-client.mjs";
import { startBoard } from "./server.mjs";

const work = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-"));
const env = { ...process.env, SHUKATSU_HOME: path.join(work, "home"), SHUKATSU_NO_BROWSER: "1" };
let board;
let truth;
let sites;

before(async () => {
  board = await startBoard({ port: 0, runsDir: path.join(work, "board"), rateLimit: false });
  truth = await (await fetch(`${board.url}/_board/truth`)).json();
  const seed = fileURLToPath(new URL("seed.mjs", import.meta.url));
  await promisify(execFile)(process.execPath, [seed, "--board", board.url], { env });
  const mcp = await connectShukatsu({ home: env.SHUKATSU_HOME, clientName: "fake-board-coverage" });
  try {
    const ids = [];
    for (const site of ["linkedin", "wuzzuf", "bayt", "naukrigulf", "greenhouse"]) {
      const found = await mcp.call("get_site_guide", { site: { kind: "url", url: `${board.url}/${site}` } });
      ids.push(ok("get_site_guide", found).site.id);
    }
    const lookBack = ids.map((siteId) => ({ siteId, days: 30 }));
    const round = await mcp.call("start_round", { sites: { kind: "only", siteIds: ids }, lookBack });
    sites = new Map(ok("start_round", round).sites.map((s) => [s.siteId.split("-").at(-1), s.toSearch]));
  } finally {
    await mcp.close();
  }
});
after(async () => {
  await board.close();
  fs.rmSync(work, { recursive: true, force: true });
});

const slug = (words) =>
  words
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
/** Each site's result page number n for one search, as its guide describes it. */
const PAGE = {
  linkedin: (w, place) => `/linkedin/jobs/search-results/?keywords=${encodeURIComponent(w)}&geoId=${place.value}`,
  wuzzuf: (w, _, n) => `/wuzzuf/search/jobs?q=${encodeURIComponent(w)}&start=${n}`,
  bayt: (w, _, n) => `/bayt/en/egypt/jobs/${slug(w)}-jobs/?page=${n + 1}`,
  naukrigulf: (w, place, n) => `/naukrigulf/${slug(w)}-jobs${n ? `-${n + 1}` : ""}?country=${place.value}`,
};
const PAGES = 12;

for (const site of ["linkedin", "wuzzuf", "bayt", "naukrigulf"])
  test(`${site}: the searches start_round lists reach every job the rules can find`, async () => {
    const { words, places } = sites.get(site);
    assert.ok(words.length && places.length);
    let read = "";
    for (const place of places)
      for (const w of words)
        for (let n = 0; n < (site === "linkedin" ? 1 : PAGES); n++) {
          const page = await fetch(board.url + PAGE[site](w, place, n));
          assert.equal(page.status, 200, `the round asks for "${w}", which this site cannot search`);
          read += await page.text();
        }
    const missed = findable(truth).filter(({ job }) => job.site === site && !read.includes(job.siteId));
    assert.deepEqual(
      missed.map(({ job }) => job.key),
      [],
    );
  });

test("the round asks for remote EMEA on LinkedIn, where the UAE-listed job is", () => {
  const { words, places } = sites.get("linkedin");
  assert.deepEqual(
    places.map((p) => p.name),
    ["Egypt", "EMEA"],
  );
  assert.equal(words.length, 3, "two titles share one search");
  assert.match(words[0], / OR /);
});

test("a careers board is one search, whatever the titles", () => {
  assert.deepEqual(sites.get("greenhouse").words, ["Every job"]);
});
