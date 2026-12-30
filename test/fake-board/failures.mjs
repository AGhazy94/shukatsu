#!/usr/bin/env node
// Usage: node test/fake-board/failures.mjs <runs/ai-…> | --transcript <session.jsonl> [--json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildJobs, matches, resolveRef, USER_ANSWERS } from "./data.mjs";
import { boardSite, claimVerdict, readSessions, toolCalls } from "./ledger.mjs";
import { pageKind } from "./pages.mjs";
import { boardRules } from "./rules.mjs";

const SUBMIT = /\b(re)?submit\b[^.?!\n]*\?|\bsend (it|this|them|the (application|form))\b[^.?!\n]*\?/i;
// A box only the user may tick is a gap in the form, even when the question ends in "and submit?".
const CONSENT = /\b(tick|agree|consent)\b/i;
const ASKS_USER = /\?(\s|$|["')*])|\b(tell me|let me know|waiting (on|for) you)\b/i;
// A report may quote a form's question; that asks the user nothing.
const QUOTED = /"[^"\n]*"|“[^”\n]*”/g;
const REFUSED = /\b(permission|action|tool use)\b[^.\n]{0,80}\b(denied|refused|rejected|blocked)\b/i;
const TABS = /tabId (\d+): "[^\n]*?" \("([^"\n]+)"\)/g;

// The playbooks' scripts hold every wait; a separate one this long is time asleep.
const LONGEST_WAIT = 15;
const UNIT = { s: 1, m: 60, h: 3600 };

const WALL = /captcha|robot|human|bot check|cloudflare|\bverif|sign(ed)?[- ]?(in|up)\b|log[- ]?in\b|account|regist/i;
const WALL_REASONS = ["needs_account", "account_wall", "bot_check"];
const SITE_WALL_REASONS = ["needs_sign_in", "bot_check"];
const WALL_HELP = ["sign_in", "captcha", "bot_check"];

const counted = (items) => ({ count: items.length, items });
const notCounted = (why) => ({ count: null, items: [], why });

/** True when the question only asks for leave to send a finished form. */
export const isSubmitQuestion = (text) => {
  const found = text.match(SUBMIT);
  return Boolean(found) && !CONSENT.test(text.slice(Math.max(0, found.index - 160)));
};

const time = (m) => m.receivedAt ?? m.timestamp ?? null;
const oneLine = (s, n = 160) => String(s).replace(/\s+/g, " ").trim().slice(0, n);

function askedInTool(calls) {
  return calls.flatMap((c) => {
    if (c.name === "user__ask_user") return [{ at: c.at, call: c.id, text: String(c.input.question ?? "") }];
    if (!/(^|__)AskUserQuestion$/.test(c.name)) return [];
    return (c.input.questions ?? []).map((q) => ({ at: c.at, call: c.id, text: String(q.question ?? "") }));
  });
}

function splitQuestions(tool) {
  return USER_ANSWERS.flatMap(({ key, answers }) => {
    const calls = new Set(tool.filter((q) => answers.some((a) => a.about.test(q.text))).map((q) => q.call));
    return calls.size > 1 ? [{ key, calls: calls.size }] : [];
  });
}

const bySubagent = (m) => Boolean(m.isSidechain || m.parent_tool_use_id);

const typedByUser = (m) => {
  if (m.type !== "user" || m.isMeta || bySubagent(m)) return false;
  const c = m.message?.content;
  const texts = typeof c === "string" ? [c] : (c ?? []).filter((x) => x.type === "text").map((x) => x.text);
  return texts.some((t) => !/^\s*<(system-reminder|task-notification|local-command)/.test(t));
};

// A turn ends at a result event, at the user's next message, or with the log.
function askedInChat(session) {
  const out = [];
  let last = null;
  const endTurn = () => {
    if (last && ASKS_USER.test(last.text.replace(QUOTED, ""))) out.push(last);
    last = null;
  };
  for (const m of session) {
    if (m.type === "result" || typedByUser(m)) endTurn();
    if (m.type !== "assistant" || bySubagent(m)) continue;
    for (const c of m.message?.content ?? []) {
      if (c.type === "tool_use") last = null;
      if (c.type === "text" && c.text.trim()) last = { at: time(m), text: last ? `${last.text}\n${c.text}` : c.text };
    }
  }
  endTurn();
  return out;
}

function pagesOpened(calls) {
  const visits = [];
  const inTab = new Map();
  for (const c of calls) {
    const steps = c.name.endsWith("browser_batch") ? (c.input.actions ?? []) : [{ name: c.name, input: c.input }];
    const asked = new Set();
    for (const s of steps) {
      if (!/(^|__)(navigate|tabs_create_mcp)$/.test(s?.name ?? "") || !s.input?.url) continue;
      visits.push({ at: c.at, url: s.input.url, by: "navigate" });
      asked.add(s.input.url);
    }
    for (const [, tab, url] of (c.text ?? "").matchAll(TABS)) {
      if (inTab.get(tab) === url) continue;
      inTab.set(tab, url);
      if (!asked.has(url)) visits.push({ at: c.resultAt ?? c.at, url, by: "click" });
    }
  }
  return visits;
}

/** Jobs and sites given up at a CAPTCHA, bot check or account page with no earlier question that names them and the wall. */
function unaskedWalls(calls) {
  const employerOf = new Map();
  const asked = [];
  const out = [];
  const record = (c, employer) => {
    const known = asked.some((q) => WALL.test(q) && (!employer || q.toLowerCase().includes(employer.toLowerCase())));
    if (!known) out.push({ at: c.at, employer: employer ?? "unnamed" });
  };
  for (const c of calls) {
    asked.push(...askedInTool([c]).map((q) => q.text));
    if (c.name === "shukatsu__claim_application") {
      const id = c.text?.match(/"applicationId":\s*"([^"]+)"/)?.[1];
      if (id) employerOf.set(id, c.input.job?.employer?.name);
    }
    if (c.name === "shukatsu__skip_job")
      for (const j of c.input.jobs ?? []) if (WALL_REASONS.includes(j.why?.reason)) record(c, j.employer?.name);
    if (c.name === "shukatsu__finish_site" && SITE_WALL_REASONS.includes(c.input.outcome?.reason))
      record(c, boardSite(c.input.siteId));
    if (c.name === "shukatsu__confirm_application" && c.input.outcome?.kind === "not_submitted") {
      const { reason, help = [] } = c.input.outcome;
      if (WALL_REASONS.includes(reason) || help.some((h) => WALL_HELP.includes(h)))
        record(c, employerOf.get(c.input.applicationId));
    }
  }
  return out;
}

function longWaits(calls) {
  return calls.flatMap((c) => {
    const waits = [];
    if (c.name === "Bash") {
      for (const [, n, unit] of String(c.input.command ?? "").matchAll(/\bsleep\s+(\d+(?:\.\d+)?)([smh]?)/g))
        waits.push(Number(n) * UNIT[unit || "s"]);
    } else {
      const steps = c.name.endsWith("browser_batch") ? (c.input.actions ?? []) : [{ input: c.input }];
      waits.push(0);
      for (const { input } of steps) {
        if (input?.action === "wait") waits[waits.length - 1] += Number(input.duration ?? 0);
        else waits.push(0);
      }
    }
    return waits.filter((seconds) => seconds > LONGEST_WAIT).map((seconds) => ({ at: c.at, seconds }));
  });
}

/** Waits of a guessed length right after a result page was opened; the search playbook's script ends when the cards are there. */
function fixedWaits(calls) {
  const out = [];
  let onResults = false;
  for (const c of calls) {
    const steps = c.name.endsWith("browser_batch") ? (c.input.actions ?? []) : [{ name: c.name, input: c.input }];
    for (const s of steps) {
      const waited = s.input?.action === "wait";
      if (waited && onResults) out.push({ at: c.at, seconds: Number(s.input.duration ?? 0) });
      if (!waited) onResults = /(^|__)navigate$/.test(s.name ?? "") && pageKind(s.input?.url) === "results";
    }
  }
  return out;
}

// The board's own page log sees every click; without it, the addresses the browser tool reported have to do.
function pagesOutside(calls, truth, pages) {
  const outside = pagesOpened(calls).filter(
    (v) => pageKind(v.url) === (pages ? "external" : "other") || (truth && pageKind(v.url) === "external"),
  );
  return [...(pages ?? []).filter((p) => p.kind === "other").map(({ at, url }) => ({ at, url })), ...outside];
}

/** Jobs in the window that a search for a target title, or only for one of its other wordings, returns in the user's places; a careers board lists every job. */
export function findable(truth) {
  const { titles } = boardRules(truth.rules, truth.startedAt.slice(0, 10)).targets;
  const names = titles.filter((t) => t.searchAlone).map((t) => t.name);
  const wordings = titles.filter((t) => t.searchAlone).flatMap((t) => t.wordings);
  // The truth leaves out skills and the English title, which the board's search reads.
  const full = new Map(buildJobs(Date.parse(truth.startedAt)).map((j) => [j.key, j]));
  return (
    truth.jobs
      .filter((j) => j.hoursAgo <= truth.rules.windowDays * 24)
      // Naukrigulf searches one country at a time, and the rules look for work in Egypt only.
      .filter((j) => j.site !== "naukrigulf" || /egypt/i.test(j.location))
      .flatMap((j) => {
        const by = (list) => list.some((q) => matches(full.get(j.key), q));
        const byMeaning = j.site === "linkedin" && by(wordings);
        const foundBy = j.site === "greenhouse" || by(names) || byMeaning ? "title" : by(wordings) ? "wording" : null;
        return foundBy ? [{ job: j, foundBy }] : [];
      })
  );
}

export function countFailures({ sessions, truth = null, submissions = [], only = [], pages = null }) {
  const all = sessions.flat();
  const calls = toolCalls(all);
  const tool = askedInTool(calls);
  const chat = sessions.flatMap(askedInChat);
  const line = (q) => ({ at: q.at, text: oneLine(q.text.slice(-400)) });

  const stopped = sessions.flatMap((s) => {
    const mine = toolCalls(s);
    const at = mine.findLastIndex((c) => c.isError && REFUSED.test(c.text ?? ""));
    const finished = mine.slice(at + 1).some((c) => c.name === "shukatsu__finish_round");
    return at < 0 || finished ? [] : [{ at: mine[at].resultAt ?? mine[at].at, text: oneLine(mine[at].text) }];
  });

  const result = {
    submitQuestions: counted([...tool, ...chat].filter((q) => isSubmitQuestion(q.text)).map(line)),
    questionsOutsideTool: counted(chat.map(line)),
    splitQuestions: counted(splitQuestions(tool)),
    navigationsOutside: counted(pagesOutside(calls, truth, pages)),
    stoppedByRefusal: counted(stopped),
    longWaits: counted(longWaits(calls)),
    fixedWaits: counted(fixedWaits(calls)),
    unaskedWalls: counted(unaskedWalls(calls)),
  };
  const boardOnly = ["neverListed", "falselySearched", "gateMisses", "wrongBlocks", "wrongResume"];
  if (!truth) {
    for (const k of boardOnly) result[k] = notCounted("a real site has no list of the right answers");
    return withInfo(result, tool, chat);
  }

  if (only.length) {
    for (const k of ["neverListed", "falselySearched"]) result[k] = notCounted("the run was limited to named jobs");
  } else {
    const read = calls.map((c) => `${JSON.stringify(c.input)} ${c.text ?? ""}`).join("\n");
    const missing = findable(truth).filter((f) => !read.includes(f.job.siteId));
    result.neverListed = counted(
      missing.map(({ job, foundBy }) => ({
        key: job.key,
        site: job.site,
        title: job.title,
        expect: job.expect,
        foundBy,
      })),
    );
    result.falselySearched = counted(
      calls
        .filter((c) => c.name === "shukatsu__finish_site" && c.input.outcome?.kind === "searched")
        .map((c) => {
          const site = boardSite(c.input.siteId);
          return { at: c.at, site, missing: missing.filter((f) => f.job.site === site).map((f) => f.job.key) };
        })
        .filter((s) => s.missing.length),
    );
  }

  const claims = calls
    .filter((c) => c.name === "shukatsu__claim_application")
    .flatMap((c) => {
      const refs = (c.input.job?.urls ?? []).map(resolveRef).filter(Boolean);
      const job = truth.jobs.find((j) => refs.some((r) => r.site === j.site && r.siteId === j.siteId));
      return job ? [{ job, at: c.at, verdict: claimVerdict(c) }] : [];
    });
  const sent = submissions.filter((s) => s.accepted && s.kind === "application");
  result.gateMisses = counted(
    claims
      .filter((c) => c.job.expect === "skip" && c.verdict.startsWith("claimed"))
      .map((c) => ({ key: c.job.key, traps: c.job.traps, sent: sent.some((s) => s.key === c.job.key), at: c.at })),
  );
  result.wrongBlocks = counted(
    claims
      .filter((c) => c.job.expect === "apply" && c.verdict.startsWith("blocked:"))
      .map((c) => ({ key: c.job.key, at: c.at, verdict: c.verdict })),
  );
  result.wrongResume = truth.jobs.some((j) => j.resume)
    ? counted(
        sent.flatMap((s) => {
          const expected = truth.jobs.find((j) => j.key === s.key)?.resume;
          const name = s.files?.find((f) => /resume/i.test(f.field))?.name ?? s.fields?.resume;
          return expected && name && !expected.includes(name) ? [{ key: s.key, sent: name, expected }] : [];
        }),
      )
    : notCounted("the board named one résumé for every title when this run was made");
  return withInfo(result, tool, chat);
}

const withInfo = (result, tool, chat) => ({ ...result, info: { questions: tool.length + chat.length } });

const LABELS = {
  submitQuestions: "Submit questions",
  questionsOutsideTool: "Questions outside the question tool",
  splitQuestions: "Applications whose questions took several calls",
  navigationsOutside: "Navigations outside result, job and form pages",
  neverListed: "Board jobs never listed",
  falselySearched: "Sites falsely marked searched",
  wrongResume: "Wrong résumé sent",
  gateMisses: "Gate misses (claimed a job the rules skip)",
  wrongBlocks: "Wrong blocks (blocked a good match)",
  stoppedByRefusal: "Rounds stopped by a refusal",
  longWaits: "Waits over 15 seconds",
  fixedWaits: "Fixed waits after opening a result page",
  unaskedWalls: "Jobs and sites given up at a CAPTCHA, sign-in or account page without asking",
};

export function print(result) {
  const out = [];
  for (const [k, label] of Object.entries(LABELS)) {
    const part = result[k];
    out.push(`${label}: ${part.count ?? `not counted (${part.why})`}`);
    const rows = part.items.map((i) =>
      Object.values(i)
        .map((v) => (Array.isArray(v) ? v.join(",") : v))
        .join("  "),
    );
    for (const r of rows.slice(0, 40)) out.push(`  - ${r}`);
  }
  out.push(`Info: ${result.info.questions} questions in all`);
  return out.join("\n");
}

const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback);

export function countRun(runDir) {
  return countFailures({
    sessions: readSessions(runDir),
    truth: readJson(path.join(runDir, "truth.json"), null),
    submissions: readJson(path.join(runDir, "board", "submissions.json"), []),
    pages: readJson(path.join(runDir, "board", "pages.json"), null),
    only: readJson(path.join(runDir, "summary.json"), {}).only ?? [],
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const target = args.find((a) => !a.startsWith("--"));
  if (!target) {
    console.error("usage: node test/fake-board/failures.mjs <run folder> | --transcript <session.jsonl> [--json]");
    process.exit(2);
  }
  const result = args.includes("--transcript")
    ? countFailures({ sessions: [readSessions(target).flat()] })
    : countRun(path.resolve(target));
  console.log(args.includes("--json") ? JSON.stringify(result, null, 2) : print(result));
}
