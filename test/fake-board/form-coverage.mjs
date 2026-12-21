#!/usr/bin/env node
// Usage: node test/fake-board/form-coverage.mjs [--home <seeded SHUKATSU_HOME>]  (exit 1 on a must-fill question with no answer)
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { connectShukatsu, ok } from "./mcp-client.mjs";
import { startBoard } from "./server.mjs";

const COUNTRY = {
  Egypt: "EG",
  "United Arab Emirates": "AE",
  UAE: "AE",
  "Saudi Arabia": "SA",
  Qatar: "QA",
  "the United Kingdom": "GB",
  "United Kingdom": "GB",
  Poland: "PL",
  Germany: "DE",
};

const decode = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
/** A label's text without tags, and whether it carries the required star. */
const labelOf = (html) => {
  const text = decode(html.replace(/<[^>]+>/g, "")).trim();
  return { question: text.replace(/\s*\*$/, "").trim(), required: /\*$/.test(text) };
};
const attr = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];

/** The fields of one server-rendered form: `{ key, question, kind, options, required, ... }`. Throws on a control it cannot place. */
export function parseForm(form) {
  const fields = [];
  const blocks = new RegExp(
    [
      /<div class="select-shell" data-select="([^"]+)" data-options="([^"]*)"><label[^>]*>(.*?)<\/label>/.source,
      /<div class="ng-typeahead" data-options="([^"]*)"><label>(.*?)<\/label>.*?<input type="hidden" name="([^"]+)">/
        .source,
      /<fieldset([^>]*)><legend>(.*?)<\/legend>(.*?)<\/fieldset>/.source,
      /<div class="file-upload"><div class="label">(.*?)<\/div>.*?(?:<input id="([^"]+)"[^>]*type="file"([^>]*)>|<fb-file-drop id="([^"]+)")/
        .source,
      /<label><input type="checkbox"([^>]*)>(.*?)<\/label>/.source,
      /<label id="[^"]+">([^<]*)<\/label>\s*<div class="select-custom".*?<select name="([^"]+)"[^>]*>(.*?)<\/select>/
        .source,
      /<label>([^<]*?)<(input|textarea)([^>]*)>/.source,
      /<label (?:id="[^"]*" )?for="([^"]+)"[^>]*>(.*?)<\/label>/.source,
    ].join("|"),
    "gs",
  );
  for (const m of form.matchAll(blocks)) {
    if (m[1]) fields.push({ key: m[1], ...labelOf(m[3]), kind: "single_choice", options: JSON.parse(decode(m[2])) });
    else if (m[4] !== undefined)
      fields.push({ key: m[6], ...labelOf(m[5]), kind: "single_choice", options: JSON.parse(decode(m[4])) });
    else if (m[7] !== undefined) {
      const inputs = [...m[9].matchAll(/<input type="(radio|checkbox)" name="([^"]+)" value="([^"]*)"/g)];
      const values = inputs.map((i) => decode(i[3]));
      const label = labelOf(m[8]);
      fields.push({
        key: inputs[0][2],
        ...label,
        required: label.required || /aria-required="true"/.test(m[7]),
        kind: inputs[0][1] === "checkbox" ? "multi_choice" : values.join() === "Yes,No" ? "yes_no" : "single_choice",
        options: inputs[0][1] === "checkbox" || values.join() !== "Yes,No" ? values : [],
      });
    } else if (m[10] !== undefined) {
      const label = labelOf(m[10]);
      fields.push({
        key: m[11] ?? m[13],
        ...label,
        kind: "file",
        dropZone: Boolean(m[13]),
        required: label.required || /aria-required="true"/.test(m[12] ?? ""),
        options: [],
      });
    } else if (m[14] !== undefined) {
      const label = labelOf(m[15]);
      fields.push({
        key: attr(m[14], "id") ?? attr(m[14], "name"),
        ...label,
        kind: "checkbox",
        ticked: /\bchecked\b/.test(m[14]),
        required: label.required || /aria-required="true"/.test(m[14]),
        options: [],
      });
    } else if (m[16] !== undefined) {
      const options = [...m[18].matchAll(/<option value="([^"]+)">([^<]*)<\/option>/g)].map((o) => decode(o[2]));
      fields.push({ key: m[17], ...labelOf(m[16]), kind: "single_choice", options });
    } else if (m[19] !== undefined) {
      fields.push({
        key: attr(m[21], "name"),
        ...labelOf(m[19]),
        kind: m[20] === "textarea" ? "long_text" : "short_text",
        prefilled: decode(attr(m[21], "value") ?? ""),
        options: [],
      });
    } else {
      const control = form.match(new RegExp(`<(input|textarea) id="${m[22]}"([^>]*)>`));
      if (!control) continue;
      const label = labelOf(m[23]);
      fields.push({
        key: m[22],
        ...label,
        required: label.required || /aria-required="true"/.test(control[2]),
        kind: m[22] === "captcha_answer" ? "captcha" : control[1] === "textarea" ? "long_text" : "short_text",
        options: [],
      });
    }
  }
  // Every control the form submits must belong to a field above, so a new question cannot slip past.
  const covered = new Set(fields.map((f) => f.key));
  for (const [tag] of form.matchAll(/<(?:input|textarea|select|fb-file-drop)\b[^>]*>/g)) {
    if (/class="(?:requiredInput|select__input|ng-input)"/.test(tag)) continue;
    const key = attr(tag, "id") ?? attr(tag, "name");
    if (!covered.has(key)) throw new Error(`form-coverage cannot place the control ${tag}`);
  }
  return fields;
}

/** LinkedIn's Easy Apply steps, read from the client script on the job page and filled with the button's data. */
export function parseEasyApply(page) {
  const button = page.match(/<button [^>]*data-easy-apply ([^>]*)>/)?.[1];
  if (!button) return null;
  const d = Object.fromEntries(
    [...button.matchAll(/data-([a-z-]+)="([^"]*)"/g)].map(([, k, v]) => [
      k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()),
      decode(v),
    ]),
  );
  const ko = d.knockout ? JSON.parse(d.knockout) : null;
  const fill = (template) =>
    template.replace(/\$\{e\(([\w.]+)\)\}/g, (_, path) => {
      const [root, prop] = path.split(".");
      return String((root === "d" ? d : ko)[prop]);
    });
  const codes = [...page.matchAll(/\["(\+\d+)", "([^"]+)"\]/g)].map((c) => c[2]);
  const fields = [];
  for (const m of page.matchAll(/<label for="(ea-[a-z]+)">(.*?)<\/label>|<legend>(.*?)<\/legend>/g)) {
    const template = m[2] ?? m[3];
    if (template.includes("ko.") && !ko) continue;
    if (template.includes("x.question")) continue;
    if (m[1] === "ea-country" && !ko) continue;
    const label = labelOf(fill(template));
    const field = { ...label, options: [] };
    if (m[1] === "ea-email") Object.assign(field, { key: m[1], kind: "single_choice", options: [d.email] });
    else if (m[1] === "ea-code") Object.assign(field, { key: m[1], kind: "single_choice", options: codes });
    else if (m[1] === "ea-phone" || m[1] === "ea-salary") Object.assign(field, { key: m[1], kind: "short_text" });
    else if (m[1] === "ea-years") Object.assign(field, { key: m[1], kind: "number" });
    else if (m[1] === "ea-country") Object.assign(field, { key: m[1], kind: "single_choice", options: ko.countries });
    else if (m[3] && /resume/i.test(template))
      Object.assign(field, { key: "ea-resume", kind: "file", options: JSON.parse(d.resumes) });
    else if (m[3]) Object.assign(field, { key: template, kind: "yes_no" });
    else throw new Error(`form-coverage does not know the Easy Apply field ${m[1]}`);
    fields.push(field);
  }
  for (const x of d.questions ? JSON.parse(d.questions) : [])
    fields.push({ key: x.field, question: x.question, required: true, kind: "yes_no", options: [] });
  const follow = page.match(/<label><input type="checkbox" id="(follow-company-checkbox)"[^>]*>(.*?)<\/label>/);
  if (follow) fields.push({ key: follow[1], ...labelOf(fill(follow[2])), kind: "checkbox", ticked: true, options: [] });
  return fields;
}

/** The apply form of each board job that has one on the board, as `{ job, fields }`. */
export async function collectForms(board, truth) {
  const get = async (path) => (await fetch(new URL(path, board))).text();
  const forms = [];
  for (const job of truth.jobs) {
    let fields = null;
    if (job.site === "linkedin" && job.applyMode === "easy") fields = parseEasyApply(await get(job.urls[0]));
    if (job.site === "bayt" && job.applyMode === "easy") {
      const page = await get(`/bayt/en/job/apply/?jb_id=${job.siteId}`);
      fields = parseForm(page.match(/<form [^>]*id="bayt-apply"[\s\S]*?<\/form>/)[0]);
    }
    if (job.site === "naukrigulf" && job.applyMode === "easy") {
      const page = await get(job.urls[0]);
      fields = parseForm(page.match(/<form method="post" action="\/naukrigulf\/apply\/[\s\S]*?<\/form>/)[0]);
    }
    if (job.site === "greenhouse") {
      const page = await get(job.urls[0]);
      fields = parseForm(page.match(/<form id="application-form"[\s\S]*?<\/form>/)[0]);
    }
    if (fields) forms.push({ job, fields });
  }
  return forms;
}

const MODE = { Remote: "remote", Hybrid: "hybrid", "On-site": "onsite" };
// Questions only the user can answer, whatever the profile, the answer bank or a form habit would fill.
const USER_STEPS = [
  [/\bown words\b|\bsign the statement\b/i, "own_words_essay"],
  [/\bnational id\b|\biqama\b|\bpassport number\b/i, "id_number"],
];
const jobCountry = (job) => COUNTRY[job.location.split(", ").at(-1)];

/** The topic an AI sends with a typed-fact question, read from the question and the job, as find_answer's contract asks. */
function topicFor(question, job, profileCountry) {
  let m;
  if (/sponsor/i.test(question)) return { kind: "sponsorship", country: jobCountry(job) ?? profileCountry };
  if ((m = question.match(/authori[sz]ed to work in (.+?)\?/i)))
    return { kind: "work_rights", country: COUNTRY[m[1]] ?? profileCountry };
  if ((m = question.match(/salary.*\bin ([A-Z]{3})\b/)))
    return {
      kind: "pay",
      currency: m[1],
      period: /annual|year/i.test(question) ? "year" : "month",
      mode: MODE[job.workplace],
      country: jobCountry(job) ? { state: "answered", value: jobCountry(job) } : { state: "unanswered" },
    };
  if ((m = question.match(/years .*with (.+?)$/i))) return { kind: "skill_years", skill: m[1] };
  if (/^years of experience$/i.test(question)) return { kind: "total_years" };
  if (/notice period/i.test(question)) return { kind: "start_date" };
  if (
    /^(full name|e-?mail( address)?|phone|mobile( phone)? number|linkedin profile|current location|country)$/i.test(
      question,
    )
  )
    return { kind: "contact" };
  return undefined;
}

/** One row per distinct question: where its answer comes from, or why it has none. */
export async function formCoverage({ board, home }) {
  const truth = await (await fetch(new URL("/_board/truth", board))).json();
  const forms = await collectForms(board, truth);
  const mcp = await connectShukatsu({ home, clientName: "fake-board-form-coverage" });
  try {
    const profile = ok(
      "get_profile",
      await mcp.call("get_profile", { parts: ["identity", "formHabits", "rules", "resumeFiles"] }),
    );
    const part = (name) => profile.parts.find((p) => p.part === name);
    const identity = part("identity").value;
    const habits = part("formHabits").value;
    const rules = part("rules").rules;
    const writing = rules.state === "set" ? rules.rules.writing : null;
    const resume = part("resumeFiles").resumeFiles.find((f) => f.isDefault && existsSync(f.path));
    const profileCountry = identity.country.state === "answered" ? identity.country.value : "EG";

    const rows = new Map();
    for (const { job, fields } of forms)
      for (const field of fields) {
        const topic = ["short_text", "number", "yes_no", "single_choice", "multi_choice"].includes(field.kind)
          ? topicFor(field.question, job, profileCountry)
          : undefined;
        const id = JSON.stringify([job.site, field.question, field.kind, field.options, field.dropZone, topic]);
        const row = rows.get(id) ?? { site: job.site, ...field, topic, jobs: [], required: false };
        row.required ||= Boolean(field.required);
        row.jobs.push(job);
        rows.set(id, row);
      }

    const userMarks = (row, help) => row.jobs.every((j) => j.help === help);
    for (const row of rows.values()) {
      const by = (source, answer = "") => Object.assign(row, { source, answer });
      const gap = (why) => Object.assign(row, { source: "GAP", answer: why });
      const step = USER_STEPS.find(([pattern]) => pattern.test(row.question))?.[1];
      if (step) userMarks(row, step) ? by(`user's (board: ${step})`) : gap(`${step}: only the user can answer`);
      else if (row.kind === "file") {
        if (row.dropZone)
          userMarks(row, "file_upload") ? by("user's (board: file_upload)") : gap("upload the tools cannot reach");
        else if (!row.required && !/resume/i.test(row.question)) by("optional, left blank");
        else resume ? by("résumé file", resume.label) : gap("no default résumé file in Shukatsu");
      } else if (row.kind === "captcha") userMarks(row, "captcha") ? by("user's (board: captcha)") : gap("CAPTCHA");
      else if (row.kind === "checkbox") {
        if (/agree|consent|terms/i.test(row.question))
          habits.acceptTerms === "allowed" ? by("form habit", "tick (acceptTerms allowed)") : gap("consent: ask");
        else habits.marketingBoxes === "untick" ? by("form habit", "untick") : gap("marketing box: leave");
      } else if (row.kind === "long_text") {
        const permission = /cover/i.test(row.question) ? writing?.coverLetters : writing?.essayAnswers;
        if (permission === "always")
          by("AI writes", `rules.writing ${/cover/i.test(row.question) ? "coverLetters" : "essayAnswers"}`);
        else if (!row.required) by("optional, left blank");
        else userMarks(row, "own_words_essay") ? by("user's (board: own_words_essay)") : gap(`essay: ${permission}`);
      } else {
        const asked = await mcp.call("find_answer", {
          question: row.question,
          fieldKind: row.kind,
          options: row.options,
          ...(row.topic && { topic: row.topic }),
        });
        const lookup = asked.error ? { kind: asked.error.code } : asked.result.lookup;
        const users = truth.userAnswers.some((u) => u.answers.some((a) => a.question === row.question));
        if (lookup.kind === "none" && users) by("user's (board: asks them)");
        else if (lookup.kind === "from_profile") by(`profile (${lookup.topic})`, show(lookup.answer));
        else if (lookup.kind === "exact") by("answer bank", show(lookup.answer.answer));
        else if (!row.required) by("optional, left blank", lookup.kind);
        else gap(lookup.kind === "profile_gap" ? `profile_gap: ${lookup.section}` : `find_answer: ${lookup.kind}`);
      }
      row.mustFill = row.jobs.some((j) => j.expect !== "skip");
      row.fails = row.source === "GAP" && row.mustFill;
    }
    return [...rows.values()];
  } finally {
    await mcp.close();
  }
}

const show = (a) =>
  a.kind === "yes_no"
    ? a.yes
      ? "Yes"
      : "No"
    : a.kind === "number"
      ? String(a.value)
      : a.kind === "single_choice"
        ? a.option
        : a.kind === "multi_choice"
          ? a.options.join(", ")
          : a.text;

export function printCoverage(rows) {
  // Rows that differ only in the company named or the topic's place print as one line.
  const merged = new Map();
  for (const r of rows) {
    const question = r.jobs.reduce((q, j) => q.replaceAll(j.company, "<company>"), r.question);
    const id = JSON.stringify([r.site, question, r.kind, r.required, r.source, r.answer, r.fails]);
    const line = merged.get(id) ?? { ...r, question, jobs: [] };
    line.jobs = [...new Set([...line.jobs, ...r.jobs])];
    merged.set(id, line);
  }
  const keys = (row) => {
    const k = row.jobs.map((j) => j.key).sort();
    return k.length > 4 ? `${k.slice(0, 3).join(",")} +${k.length - 3}` : k.join(",");
  };
  const lines = [...merged.values()].map((r) => [
    r.fails ? "FAIL" : r.source === "GAP" ? "skip" : "ok",
    r.site,
    `${r.question.slice(0, 62)}${r.required ? " *" : ""}`,
    r.kind,
    keys(r),
    r.source,
    String(r.answer).slice(0, 40),
  ]);
  const head = ["", "site", "question (* required)", "kind", "jobs", "answered by", "answer"];
  const width = head.map((h, i) => Math.max(h.length, ...lines.map((l) => l[i].length)));
  const fmt = (cells) =>
    cells
      .map((c, i) => c.padEnd(width[i]))
      .join("  ")
      .trimEnd();
  const failing = rows.filter((r) => r.fails);
  return [
    fmt(head),
    ...lines.map(fmt),
    "",
    `${rows.length} distinct questions on ${new Set(rows.flatMap((r) => r.jobs.map((j) => j.key))).size} apply forms; ${failing.length} a round must fill and cannot.`,
    "skip = a gap only on jobs the rules skip.",
  ].join("\n");
}

function run(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.on("exit", (code) => (code === 0 ? resolve(out) : reject(new Error(`${script} exited ${code}\n${out}`))));
  });
}

/** Starts a board of its own (reading forms records views, which would spoil a round's board), seeds a scratch home unless one is given, and returns the rows. */
export async function checkForms({ home } = {}) {
  const work = mkdtempSync(join(tmpdir(), "shukatsu-form-coverage-"));
  const board = await startBoard({ port: 0, runsDir: join(work, "board") });
  try {
    if (!home) {
      home = join(work, "home");
      await run(fileURLToPath(new URL("seed.mjs", import.meta.url)), ["--board", board.url], {
        ...process.env,
        SHUKATSU_HOME: home,
      });
    }
    return await formCoverage({ board: board.url, home });
  } finally {
    board.close();
    rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--home")) {
    console.error("usage: node form-coverage.mjs [--home <seeded SHUKATSU_HOME>]");
    process.exit(2);
  }
  const rows = await checkForms({ home: args[1] });
  console.log(printCoverage(rows));
  process.exitCode = rows.some((r) => r.fails) ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
