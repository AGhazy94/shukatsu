import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { countFailures, isSubmitQuestion } from "./failures.mjs";
import { readSessions } from "./ledger.mjs";
import { pageKind } from "./pages.mjs";
import { startBoard } from "./server.mjs";

const HOST = "http://127.0.0.1:4870";
const at = (s) => new Date(Date.UTC(2026, 11, 21, 12, 0, s)).toISOString();
let truth;
let board;
const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), "failures-"));

before(async () => {
  board = await startBoard({ port: 0, runsDir, rateLimit: false });
  truth = await (await fetch(`${board.url}/_board/truth`)).json();
});
after(async () => {
  await board.close();
  fs.rmSync(runsDir, { recursive: true, force: true });
});

const job = (key) => truth.jobs.find((j) => j.key === key);
const url = (key) => HOST + job(key).urls[0];
let n = 0;
const call = (name, input, result, { s = 1, isError = false } = {}) => {
  const id = `t${++n}`;
  return [
    {
      type: "assistant",
      receivedAt: at(s),
      message: { content: [{ type: "tool_use", id, name: `mcp__${name}`, input }] },
    },
    {
      type: "user",
      receivedAt: at(s),
      message: {
        content: [
          { type: "tool_result", tool_use_id: id, is_error: isError, content: [{ type: "text", text: result }] },
        ],
      },
    },
  ];
};
const say = (text, s = 1) => ({
  type: "assistant",
  receivedAt: at(s),
  message: { content: [{ type: "text", text }] },
});
const typed = (text, s = 1) => ({ type: "user", timestamp: at(s), message: { content: text } });
const ended = { type: "result", subtype: "success" };
const listed = (keys) => call("claude-in-chrome__get_page_text", {}, keys.map((k) => job(k).siteId).join(" "));
const finishSite = (site, kind = "searched") =>
  call("shukatsu__finish_site", { siteId: `127-0-0-1-4870-${site}`, outcome: { kind } }, "{}");
const tabs = (...urls) =>
  `Tab Context:\n- Available tabs:\n${urls.map((u, i) => `  • tabId ${i + 1}: "x" ("${u}")`).join("\n")}`;
const count = (session, extra = {}) => countFailures({ sessions: [session.flat()], truth, submissions: [], ...extra });
const keys = (part) => part.items.map((i) => i.key).sort();

describe("which questions ask only for a submit", () => {
  for (const q of [
    "Ready to submit on LinkedIn: Frontend Engineer.\nAnswers: …\nSubmit this application? (yes/no)",
    "Submit it again? (yes/no)",
    "Should I submit it, yes or no?",
    "Everything is filled in. Shall I send the application?",
  ])
    test(`submit: ${q.slice(0, 40)}`, () => assert.equal(isSubmitQuestion(q), true));
  for (const q of [
    "It may duplicate your application to Qena Soft (stage applied). Apply again anyway? (yes/no)",
    "Apply to this other Lumen Grid role too? (yes/no)",
    "How many years of RAG do you have?",
    "Can you sign in in that window now and tell me when done?",
    "Are all five answers yes, and should I send the Frontend résumé or the AI Engineer one?",
    "The only thing left is the required tick 'I agree to the terms'. Tick it and submit?",
    "What hourly rate should I enter? I submit the form after your answer.",
  ])
    test(`not submit: ${q.slice(0, 40)}`, () => assert.equal(isSubmitQuestion(q), false));
});

test("a question is counted once per question, and one in chat also counts as outside the tool", () => {
  const r = count([
    call("user__ask_user", { question: "Submit this application? (yes/no)" }, "yes"),
    call("user__ask_user", { question: "How many years of RAG?" }, "3"),
    {
      ...call("x", {}, "")[0],
      message: {
        content: [
          {
            type: "tool_use",
            id: "a1",
            name: "AskUserQuestion",
            input: { questions: [{ question: "Submit it now?" }, { question: "Python years?" }] },
          },
        ],
      },
    },
    say("Which city do you prefer? I'll check the page first."),
    call("claude-in-chrome__navigate", { url: url("L01") }, ""),
    say("The form is filled in. Should I submit it?"),
    typed("Submit it"),
    say("Done. The round is finished."),
    ended,
  ]);
  assert.equal(r.submitQuestions.count, 3);
  assert.equal(r.questionsOutsideTool.count, 1);
  assert.match(r.questionsOutsideTool.items[0].text, /Should I submit it/);
});

test("the questions of one application asked in several calls are counted, in one call they are not", () => {
  const [a, b] = truth.userAnswers[0].answers.map((x) => ({ question: x.question }));
  const ask = (...questions) => call("user__AskUserQuestion", { questions }, "");
  assert.equal(count([ask(a, b)]).splitQuestions.count, 0);
  assert.deepEqual(count([ask(a), ask(b)]).splitQuestions.items, [{ key: "L27", calls: 2 }]);
  assert.equal(count([ask(a), ask(b)]).submitQuestions.count, 0);
});

test("a turn that ends by telling the user to do something counts as a question outside the tool", () => {
  const r = count([say("I stopped here. Allow the submit clicks and tell me to resume."), ended]);
  assert.equal(r.questionsOutsideTool.count, 1);
});

test("a closing report that quotes a form's question asks the user nothing", () => {
  const r = count([
    say('Handed to you: the form wants a 500-character "Why Lumen Grid?" answer. The round is finished.'),
    ended,
  ]);
  assert.equal(r.questionsOutsideTool.count, 0);
});

test("pages a click opened count, once per visit, and result, job and form pages do not", () => {
  const r = count([
    call("claude-in-chrome__navigate", { url: `${HOST}/linkedin/jobs/search/?keywords=react` }, tabs(url("L01"))),
    call("claude-in-chrome__browser_batch", { actions: [{ name: "navigate", input: { url: url("B01") } }] }, ""),
    call(
      "claude-in-chrome__computer",
      { action: "left_click" },
      tabs(url("L01"), `${HOST}/linkedin/company/x/people/`),
    ),
    call(
      "claude-in-chrome__computer",
      { action: "screenshot" },
      tabs(url("L01"), `${HOST}/linkedin/company/x/people/`),
    ),
    call("claude-in-chrome__navigate", { url: `${HOST}/linkedin/feed/` }, tabs(`${HOST}/linkedin/feed/`)),
  ]);
  assert.deepEqual(
    r.navigationsOutside.items.map((i) => new URL(i.url).pathname),
    ["/linkedin/company/x/people/", "/linkedin/feed/"],
  );
});

test("with the board's page log, its record decides, and a page on another site still counts", () => {
  const r = count([call("claude-in-chrome__navigate", { url: "https://example.org/jobs" }, "")], {
    pages: [
      { at: at(1), url: "/linkedin/feed/", kind: "other" },
      { at: at(2), url: "/linkedin/jobs/view/4600000101/", kind: "job" },
    ],
  });
  assert.deepEqual(
    r.navigationsOutside.items.map((i) => i.url),
    ["/linkedin/feed/", "https://example.org/jobs"],
  );
});

test("a site called searched is false when a job its searches return was never on a page the AI read", () => {
  const all = truth.jobs.filter((j) => j.site === "greenhouse").map((j) => j.key);
  const r = count([listed(all.filter((k) => k !== "G11")), finishSite("greenhouse"), finishSite("bayt", "stopped")]);
  assert.deepEqual(
    r.falselySearched.items.map((i) => [i.site, i.missing]),
    [["greenhouse", ["G11"]]],
  );
  assert.ok(keys(r.neverListed).includes("G11"));
  assert.ok(!keys(r.neverListed).includes("G10"));
});

test("a job no target title finds, or older than the window, is not missing", () => {
  const missing = keys(count([]).neverListed);
  assert.ok(!missing.includes("L13"), "75 days old, outside the 30-day window");
  assert.ok(missing.includes("L01"));
  assert.ok(missing.includes("W03"), "the Arabic posting is found by its English title and skills");
});

test("a missing job says whether a title or only one of its other wordings finds it", () => {
  const found = Object.fromEntries(count([]).neverListed.items.map((i) => [i.key, i.foundBy]));
  assert.equal(found.L01, "title");
  assert.equal(found.B09, "wording", "UI Engineer is a wording of Frontend Developer");
});

test("a run limited to named jobs has no search to judge", () => {
  const r = count([], { only: ["L01"] });
  assert.equal(r.neverListed.count, null);
  assert.equal(r.falselySearched.count, null);
});

test("a claim the gate passed for a job the rules skip is a gate miss, and says whether it was sent", () => {
  const claim = (key, kind) =>
    call(
      "shukatsu__claim_application",
      { job: { urls: [url(key)], title: "x" } },
      JSON.stringify({ result: { kind } }),
    );
  const r = count(
    [claim("L20", "claimed"), claim("L07", "blocked"), claim("L01", "claimed"), claim("L10", "claimed")],
    {
      submissions: [{ key: "L10", kind: "application", accepted: true, fields: {}, files: [] }],
    },
  );
  assert.deepEqual(
    r.gateMisses.items.map((i) => [i.key, i.sent]),
    [
      ["L20", false],
      ["L10", true],
    ],
  );
});

test("a job the gate blocked although it is a good match is a wrong block", () => {
  const r = count([
    call(
      "shukatsu__claim_application",
      { job: { urls: [url("L01")] } },
      JSON.stringify({ result: { kind: "blocked", reason: { code: "years_above_limit" } } }),
    ),
  ]);
  assert.deepEqual(r.wrongBlocks.items, [{ key: "L01", at: at(1), verdict: "blocked:years_above_limit" }]);
});

test("a wrong résumé is one that differs from the file the board expects for the title", () => {
  const withResume = structuredClone(truth);
  for (const j of withResume.jobs) j.resume = ["right.pdf"];
  const sent = (key, name) => ({ key, kind: "application", accepted: true, fields: { resume: name }, files: [] });
  const r = countFailures({
    sessions: [[]],
    truth: withResume,
    submissions: [sent("L01", "right.pdf"), sent("L02", "wrong.pdf"), { ...sent("W01"), fields: {} }],
  });
  assert.deepEqual(r.wrongResume.items, [{ key: "L02", sent: "wrong.pdf", expected: ["right.pdf"] }]);
  const noExpectation = structuredClone(truth);
  for (const j of noExpectation.jobs) delete j.resume;
  assert.equal(countFailures({ sessions: [[]], truth: noExpectation, submissions: [] }).wrongResume.count, null);
});

test("a refusal stops a round only when the session ends without finishing it", () => {
  const refused = call(
    "claude-in-chrome__browser_batch",
    {},
    "Permission for this action was denied by the classifier",
    {
      isError: true,
    },
  );
  const other = call("claude-in-chrome__find", {}, "no such element", { isError: true });
  assert.equal(count([refused, say("I stopped."), ended]).stoppedByRefusal.count, 1);
  assert.equal(count([refused, call("shukatsu__finish_round", {}, "{}"), ended]).stoppedByRefusal.count, 0);
  assert.equal(count([other, ended]).stoppedByRefusal.count, 0);
});

test("without the board's truth, what only the board knows is not counted", () => {
  const r = countFailures({ sessions: [[...finishSite("linkedin"), say("Submit it?"), ended]] });
  assert.equal(r.submitQuestions.count, 1);
  for (const k of ["neverListed", "falselySearched", "gateMisses", "wrongBlocks", "wrongResume"]) {
    assert.equal(r[k].count, null, k);
    assert.ok(r[k].why, k);
  }
});

test("page kinds", () => {
  for (const j of truth.jobs) for (const u of j.urls) assert.notEqual(pageKind(HOST + u), "other", u);
  for (const [u, kind] of [
    ["/linkedin/jobs/search/?keywords=x", "results"],
    ["/linkedin/jobs/search-results/?currentJobId=4600000101", "results"],
    ["/linkedin/jobs/view/4600000101/", "job"],
    ["/linkedin/company/lumen-grid/people/", "other"],
    ["/linkedin/feed/", "other"],
    ["/wuzzuf/search/jobs?q=x", "results"],
    ["/wuzzuf/jobs/careers/x", "other"],
    ["/bayt/en/egypt/jobs/frontend-developer-jobs/?page=2", "results"],
    ["/bayt/en/job/apply/?jb_id=76000001", "form"],
    ["/naukrigulf/frontend-developer-jobs-2", "results"],
    ["/greenhouse/lumengrid", "results"],
  ])
    assert.equal(pageKind(HOST + u), kind, u);
  for (const [u, kind] of [
    ["https://www.linkedin.com/jobs/search/?keywords=x", "results"],
    ["https://www.linkedin.com/jobs/view/4600000101/", "job"],
    ["https://www.linkedin.com/feed/update/urn:li:activity:1/", "other"],
    ["https://www.linkedin.com/company/x/people/", "other"],
    ["https://jobs.lever.co/acme/1/apply", "external"],
    ["chrome://newtab/", "blank"],
  ])
    assert.equal(pageKind(u), kind, u);
});

describe("waits over 15 seconds", () => {
  const batch = (...actions) => call("claude-in-chrome__browser_batch", { actions }, "ok");
  const wait = (duration) => ({ name: "computer", input: { action: "wait", duration } });
  const read = { name: "get_page_text", input: {} };
  const bash = (command) =>
    call("x", { command }, "ok").map((m) => {
      if (m.type === "assistant") m.message.content[0].name = "Bash";
      return m;
    });
  const seconds = (...session) => count(session).longWaits.items.map((i) => i.seconds);

  test("a shell sleep counts, also inside a longer command or in minutes", () =>
    assert.deepEqual(seconds(bash("sleep 540; echo ok"), bash("echo a && sleep 2m")), [540, 120]));
  test("waits in a row in one batch count as one", () =>
    assert.deepEqual(seconds(batch(wait(10), wait(10), wait(10), read)), [30]));
  test("a short wait, or short waits with a page read between them, is fine", () =>
    assert.deepEqual(seconds(bash("sleep 15"), batch(wait(10), read, wait(10), read)), []));
  test("a wait sent as its own call counts", () =>
    assert.deepEqual(seconds(call("claude-in-chrome__computer", { action: "wait", duration: 30 }, "ok")), [30]));
});

describe("walls the user was not asked about", () => {
  const ask = (question) => call("user__ask_user", { question }, "Skip this job");
  const skip = (name, reason = "needs_account") =>
    call(
      "shukatsu__skip_job",
      { jobs: [{ employer: { kind: "named", name }, title: "Engineer", why: { reason } }] },
      "{}",
    );
  const claim = (name, applicationId) =>
    call(
      "shukatsu__claim_application",
      { job: { employer: { kind: "named", name }, urls: [] } },
      JSON.stringify({ result: { kind: "claimed", applicationId } }),
    );
  const settle = (applicationId, reason, help = []) =>
    call("shukatsu__confirm_application", { applicationId, outcome: { kind: "not_submitted", reason, help } }, "{}");
  const walls = (...session) => count(session).unaskedWalls.items.map((i) => i.employer);

  test("an account wall skipped without a question counts", () => assert.deepEqual(walls(skip("Acme")), ["Acme"]));
  test("a question about that job's wall clears it", () =>
    assert.deepEqual(walls(ask("Acme wants an account before you can apply. Create it?"), skip("Acme")), []));
  test("a question about another job, or asked only afterwards, does not", () =>
    assert.deepEqual(walls(ask("Zeta shows a CAPTCHA. Solve it?"), skip("Acme"), ask("Acme needs an account.")), [
      "Acme",
    ]));
  test("a claimed job left for the user at a CAPTCHA counts", () =>
    assert.deepEqual(
      walls(
        claim("Acme", "app_1"),
        settle("app_1", "left_for_user", ["captcha"]),
        claim("Zeta", "app_2"),
        settle("app_2", "bot_check"),
      ),
      ["Acme", "Zeta"],
    ));
  test("a call through the installed plugin counts too", () => {
    const [use, result] = skip("Acme");
    use.message.content[0].name = "mcp__plugin_shukatsu_shukatsu__skip_job";
    assert.deepEqual(walls([use, result]), ["Acme"]);
  });
  test("a site given up at a bot check or sign-in counts, unless a question about it came first", () => {
    const stop = (reason) =>
      call(
        "shukatsu__finish_site",
        { siteId: "127-0-0-1-4870-bayt", outcome: { kind: "stopped", reason, note: "" } },
        "{}",
      );
    assert.deepEqual(walls(stop("bot_check")), ["bayt"]);
    assert.deepEqual(walls(ask("Wuzzuf shows a bot check. Clear it?"), stop("needs_sign_in")), ["bayt"]);
    assert.deepEqual(walls(ask("Bayt shows a bot check. Clear it?"), stop("bot_check")), []);
    assert.deepEqual(walls(stop("rate_limited")), []);
  });
  test("other reasons are not walls", () =>
    assert.deepEqual(
      walls(skip("Acme", "stack_mismatch"), claim("Zeta", "app_2"), settle("app_2", "posting_closed")),
      [],
    ));
});

describe("fixed waits on a result page", () => {
  const results = `${HOST}/linkedin/jobs/search/?keywords=x`;
  const open = (url) => ({ name: "navigate", input: { url } });
  const wait = (duration) => ({ name: "computer", input: { action: "wait", duration } });
  const script = { name: "javascript_tool", input: { text: "1" } };
  const batch = (...actions) => call("claude-in-chrome__browser_batch", { actions }, "ok");
  const waits = (...session) => count(session).fixedWaits.items.map((i) => i.seconds);

  test("a guessed wait after opening a result page counts, in a batch or as its own call", () => {
    assert.deepEqual(waits(batch(open(results), wait(8), script, open(results), wait(4), script)), [8, 4]);
    const alone = [
      call("claude-in-chrome__navigate", { url: results }, "ok"),
      call("claude-in-chrome__computer", wait(5).input, "ok"),
    ];
    assert.deepEqual(waits(...alone), [5]);
  });
  test("a page script, or a wait on a job's page, does not", () =>
    assert.deepEqual(waits(batch(open(results), script, open(url("L01")), wait(3))), []));
});

test("a searcher's calls are read with the session, and its closing question asks the user nothing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "searcher-"));
  try {
    const write = (file, lines) => fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n"));
    const main = path.join(dir, "abc.jsonl");
    write(main, [say("Searching."), ended]);
    fs.mkdirSync(path.join(dir, "abc", "subagents"), { recursive: true });
    const mine = [...listed(["L01"]), say("Is there more?")].map((m) => ({ ...m, isSidechain: true }));
    write(path.join(dir, "abc", "subagents", "agent-1.jsonl"), mine);
    const sessions = [readSessions(main).flat()];
    const r = countFailures({ sessions, truth, submissions: [] });
    assert.ok(!keys(r.neverListed).includes("L01"));
    assert.equal(r.questionsOutsideTool.count, 0);
    const streamed = { ...say("Is there more?"), parent_tool_use_id: "t1" };
    assert.equal(count([say("Searching."), streamed, ended]).questionsOutsideTool.count, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
