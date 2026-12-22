#!/usr/bin/env node
// Seeds a Shukatsu data folder for a round on the fake board, through `shukatsu mcp` as an AI would after onboarding.
// Usage: SHUKATSU_HOME=<scratch folder> node test/fake-board/seed.mjs [--board http://127.0.0.1:4870] [--apply-mode <mode>]
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { firstRulesChanges } from "../../packages/shared/src/testing/rules.ts";
import { connectShukatsu, ok } from "./mcp-client.mjs";
import { boardPlace, boardRules, boardWorkRights, COUNTRY } from "./rules.mjs";

// The day the board's mechanics were copied; a fixed date keeps reruns from making new guide versions.
const VERIFIED = "2026-12-20";

const answered = (value) => ({ state: "answered", value });
const digits = (s) => String(s).replace(/\D/g, "");
/** JSON with sorted keys and avoid-list dates dropped, so stored and wanted values compare by content. */
const canonical = (value) =>
  JSON.stringify(value, (key, v) =>
    key === "addedOn"
      ? undefined
      : v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
        : v,
  );

/** Board form questions with no typed profile field, as the user would have saved them in an earlier round. */
const bankAnswers = (p) => [
  {
    // Greenhouse offers React, Node.js, TypeScript and GraphQL; her core skills are the ones used in production.
    question: "Which of these have you used in production?",
    answer: {
      kind: "multi_choice",
      options: p.skills
        .filter((s) => s.standing === "core" && ["React", "Node.js", "TypeScript", "GraphQL"].includes(s.name))
        .map((s) => s.name),
    },
  },
];

const param = (name, does, example, works = "yes") => ({ name, does, example, works, lastVerified: VERIFIED });
const filter = (label, hours, parameter, value) => ({
  label,
  coversSeconds: hours * 3600,
  parameter,
  value,
  lastVerified: VERIFIED,
});

/** What each board site's guide says, from the board README; `examples` come from the truth's URL forms. */
export const SITE_GUIDES = {
  linkedin: {
    name: "Fake board: LinkedIn",
    searchUrl: "/linkedin/jobs/search/?keywords=frontend&geoId=106155005&f_TPR=r604800&sortBy=DD",
    parameters: [
      param("keywords", "Search words", "frontend"),
      param(
        "geoId",
        "Location: Egypt 106155005, UAE 104305776, Saudi Arabia 100459316, EMEA 91000007. Without it the search uses the account's own place; Worldwide 92000000 returns only jobs near it. `location` is dropped on the redirect",
        "106155005",
      ),
      param("f_WT", "2 remote only", "2"),
      param("sortBy", "DD newest first, R relevance", "DD"),
      param("f_AL", "Easy Apply only", "true"),
    ],
    dateFilters: [
      filter("Past 24 hours", 24, "f_TPR", "r86400"),
      filter("Past week", 168, "f_TPR", "r604800"),
      filter("Past month", 720, "f_TPR", "r2592000"),
    ],
    postedDateShownOn: "job_page",
    pagination:
      "Cards carry no links: the id is only in componentkey job-card-component-ref-<id>. The list keeps 6 cards and Show more results removes earlier ones, so note each id before loading more.",
    coverage: {
      kind: "by_place",
      wordings: "covered_by_title",
      known: [
        { name: "Egypt", value: "106155005" },
        { name: "United Arab Emirates", value: "104305776" },
        { name: "Saudi Arabia", value: "100459316" },
        { name: "EMEA", value: "91000007" },
      ],
      elsewhere: "look_up",
    },
    extractors: [
      { kind: "query_param", name: "currentJobId" },
      { kind: "path_pattern", pattern: "^/linkedin/jobs/view/(?:[a-z0-9-]*-)?(\\d{6,})/?$" },
    ],
    userSteps: ["sign_in"],
    notes:
      "Open each job as /linkedin/jobs/view/<id>/. The posting is cut at … more: expand it before reading. Easy Apply is 4 steps: the first click in the first 1.5 s is lost, the phone code defaults to +966, Follow company is ticked. External Apply goes through /linkedin/safety/go/?url=.",
  },
  wuzzuf: {
    name: "Fake board: Wuzzuf",
    searchUrl: "/wuzzuf/search/jobs/?q=frontend&a=hpb",
    parameters: [
      param("q", "Search words", "frontend"),
      param("start", "Result page, 5 jobs each, counted from 0", "1"),
    ],
    dateFilters: [
      filter("Past 24 hours", 24, "filters[post_date][0]", "within_24_hours"),
      filter("Past week", 168, "filters[post_date][0]", "within_one_week"),
      filter("Past month", 720, "filters[post_date][0]", "within_one_month"),
    ],
    postedDateShownOn: "result_card",
    pagination:
      "start is the page number, from 0: start=1 is the second page. The date filter hides posts under 4 hours old: read the unfiltered newest page too.",
    coverage: { kind: "one_place", wordings: "search_each" },
    extractors: [{ kind: "path_pattern", pattern: "^/wuzzuf/jobs/p/([a-z0-9]{12})" }],
    userSteps: ["bot_check"],
    notes:
      "Apply is one click; the page then shows Already applied. More than 6 searches in 10 s gives a Verify you are human page for 20 s: that is the user's.",
  },
  bayt: {
    name: "Fake board: Bayt",
    searchUrl: "/bayt/en/egypt/jobs/frontend-developer-jobs/?options[sort][]=d",
    parameters: [param("page", "Result page", "2"), param("options[sort][]", "d sorts by date", "d")],
    dateFilters: [
      filter("Past week", 168, "filters[jb_last_modification_date_interval][]", "2"),
      filter("Past month", 720, "filters[jb_last_modification_date_interval][]", "1"),
    ],
    postedDateShownOn: "result_card",
    pagination: "Cards are li[data-job-id]; page=N for the next page.",
    coverage: { kind: "one_place", wordings: "search_each", latinWordsOnly: true },
    extractors: [
      { kind: "query_param", name: "jb_id" },
      { kind: "path_pattern", pattern: "^/bayt/en/[a-z]+/jobs/[a-z0-9-]*-(\\d{6,})/?$" },
    ],
    userSteps: ["sign_in"],
    notes:
      "A cookie banner blocks clicks until dismissed: decline. Easy Apply opens a premium upsell, a custom dropdown over a hidden select and a pre-ticked marketing box. Apply on company site leads to a register wall: the user's. data-automation-is_aggregated marks copies of other sites' jobs.",
  },
  naukrigulf: {
    name: "Fake board: Naukrigulf",
    searchUrl: "/naukrigulf/frontend-developer-jobs?country=3&sort=date",
    parameters: [
      param("country", "Egypt 3, Saudi 14, UAE 17, Qatar 13", "3"),
      param("easyApply", "Easy Apply only", "true"),
      param("sort", "date for newest first", "date"),
    ],
    dateFilters: [
      filter("Past day", 24, "freshness", "1"),
      filter("Past week", 168, "freshness", "7"),
      filter("Past month", 720, "freshness", "30"),
    ],
    postedDateShownOn: "result_card",
    pagination: "Paging is JS spans that go to -jobs-2, -jobs-3: open those URLs directly.",
    coverage: {
      kind: "by_place",
      wordings: "search_each",
      latinWordsOnly: true,
      known: [
        { name: "Egypt", value: "3" },
        { name: "Saudi Arabia", value: "14" },
        { name: "United Arab Emirates", value: "17" },
        { name: "Qatar", value: "13" },
      ],
      elsewhere: "not_covered",
    },
    extractors: [{ kind: "path_pattern", pattern: "^/naukrigulf/[^/]*-jid-(\\d{12})" }],
    userSteps: ["verification"],
    notes:
      "The job id jid-DDMMYY… starts with the post date. In Easy Apply the type-to-filter lists swallow the next click while open, and the mobile number is prefilled with +966.",
  },
  greenhouse: {
    name: "Fake board: Greenhouse",
    searchUrl: "/greenhouse/lumengrid",
    parameters: [],
    dateFilters: [],
    postedDateShownOn: "job_page",
    pagination:
      "Two boards, /greenhouse/lumengrid and /greenhouse/nilecloud, 5 jobs per page. The Go to page buttons under the list swap the jobs in place; the URL does not change.",
    coverage: { kind: "lists_every_job" },
    extractors: [
      { kind: "query_param", name: "token" },
      { kind: "path_pattern", pattern: "^/greenhouse/(?:boards/)?[a-z0-9-]+/jobs/(\\d+)" },
    ],
    userSteps: ["captcha", "file_upload", "assessment"],
    notes:
      "No date filter; the date is in the job page ld+json. Div dropdowns need a click to open. A value set without an input or change event is not submitted. The marketing box is pre-ticked.",
  },
};

function guideContent(site, board, truth) {
  const g = SITE_GUIDES[site];
  const prefix = new URL(`/${site}`, board);
  const examples = truth.jobs
    .filter((j) => j.site === site)
    .slice(0, 3)
    .flatMap((j) => j.urls.map((u) => ({ url: new URL(u, board).href, siteJobId: j.siteId })))
    .slice(0, 30);
  return {
    searchUrl: new URL(g.searchUrl, board).href,
    querySyntax: {
      booleanOr: "not_supported",
      quotedPhrases: "not_supported",
      notes: "A local fake board: plain words only.",
    },
    parameters: g.parameters,
    dateFilters: g.dateFilters,
    postedDateShownOn: g.postedDateShownOn,
    pagination: g.pagination,
    coverage: g.coverage,
    jobId: { hosts: [`${prefix.host}${prefix.pathname}`], extractors: g.extractors, examples },
    userSteps: g.userSteps,
    notes: g.notes,
    sources: [{ url: new URL("/", board).href, title: "Fake job board index", readOn: VERIFIED }],
    tested: { kind: "not_tested" },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const board = (
    args.includes("--board")
      ? args[args.indexOf("--board") + 1]
      : (process.env.FAKE_BOARD_URL ?? "http://127.0.0.1:4870")
  ).replace(/\/+$/, "");
  const applyMode = args.includes("--apply-mode") ? args[args.indexOf("--apply-mode") + 1] : undefined;
  const home = process.env.SHUKATSU_HOME;
  if (!home) {
    console.error("usage: SHUKATSU_HOME=<folder> node seed.mjs [--board http://127.0.0.1:4870]");
    process.exit(2);
  }
  const truth = await (await fetch(`${board}/_board/truth`)).json();
  const today = new Date().toISOString().slice(0, 10);
  const mcp = await connectShukatsu({ home, clientName: "fake-board-seed" });
  const done = [];
  try {
    // Profile: every fact the board's forms ask, each in its typed field, confirmed as the user would in onboarding.
    const p = truth.profile;
    const r = truth.rules;
    const before = ok(
      "get_profile",
      await mcp.call("get_profile", {
        parts: ["identity", "skills", "workRights", "availability", "formHabits", "resumeFiles"],
      }),
    );
    const part = (name) => before.parts.find((x) => x.part === name).value;
    const sections = [
      {
        section: "identity",
        value: {
          ...part("identity"),
          fullName: answered(`${p.firstName} ${p.lastName}`),
          givenName: answered(p.firstName),
          familyName: answered(p.lastName),
          email: answered(p.email),
          phone: answered(`+${digits(p.phone)}`),
          city: answered(p.city),
          country: answered(COUNTRY[p.country]),
          linkedinUrl: answered(p.linkedinUrl),
        },
      },
      {
        section: "skills",
        value: {
          ...part("skills"),
          totalYears: answered(p.totalYears),
          items: p.skills.map(({ name, standing, years }) => ({ name, standing, years: answered(years) })),
          languages: p.languages.map(({ language, level }) => ({ language, level })),
        },
      },
      { section: "workRights", value: boardWorkRights },
      {
        section: "availability",
        value: { ...part("availability"), start: answered({ kind: "after_notice", noticeDays: p.noticeDays }) },
      },
      {
        section: "formHabits",
        value: {
          ...part("formHabits"),
          acceptTerms: r.acceptApplicationConsent ? "allowed" : "ask_each_time",
          marketingBoxes: r.untickFollowAndMarketing ? "untick" : "leave",
        },
      },
    ];
    const changed = sections.filter((s) => canonical(s.value) !== canonical(part(s.section)));
    if (changed.length)
      ok(
        "save_profile",
        await mcp.call("save_profile", {
          baseRevision: before.revision,
          sections: changed,
          confirm: changed.map((s) => s.section),
        }),
      );
    done.push(`profile: ${changed.length ? `saved ${changed.map((s) => s.section).join(", ")}` : "unchanged"}`);

    // The CVs the user gave in onboarding, one per target title; the first is the default.
    const kept = before.parts.find((x) => x.part === "resumeFiles").resumeFiles;
    for (const [n, { label, names, links }] of p.resumes.entries()) {
      const cvPath = fileURLToPath(new URL(names[0], import.meta.url));
      const cvHash = createHash("sha256").update(readFileSync(cvPath)).digest("hex");
      if (kept.some((f) => f.sha256 === cvHash && f.isDefault === (n === 0))) {
        done.push(`résumé ${label}: unchanged`);
        continue;
      }
      const read = ok(
        "read_cv",
        await mcp.call("read_cv", {
          path: cvPath,
          userSaid: cvPath,
          keep: { kind: "as_resume_file", label, makeDefault: n === 0, titles: links },
        }),
      );
      done.push(`résumé ${label}: kept ${read.stored.resumeFile.path}`);
    }

    // Saved answers for the form questions no typed profile field holds.
    for (const { question, answer } of bankAnswers(p)) {
      const saved = await mcp.call("save_answer", { question, answer });
      const existing = saved.error?.code === "already_saved" ? saved.error.existing : null;
      if (!existing) ok("save_answer", saved);
      const same = existing && canonical(existing.answer) === canonical(answer);
      if (existing && !same)
        ok(
          "save_answer",
          await mcp.call("save_answer", { question, answer, onExisting: { kind: "replace", answerId: existing.id } }),
        );
      done.push(`answer: ${question}: ${!existing ? "saved" : same ? "unchanged" : "replaced"}`);
    }

    // Rules: the board's prose rules, mapped as claim.board.test.ts maps them.
    const current = ok("get_profile", await mcp.call("get_profile", { parts: ["rules"] })).parts[0].rules;
    const wanted = { ...boardRules(truth.rules, today), ...(applyMode && { applyMode }) };
    if (current.state === "set" && canonical(current.rules) === canonical(wanted)) done.push("rules: unchanged");
    else {
      const saved = ok(
        "save_rules",
        await mcp.call("save_rules", {
          base: current.state === "set" ? { kind: "version", version: current.version } : { kind: "none" },
          changes: firstRulesChanges(wanted),
          userSaid: "Use the fake board's rules for this test round (test/fake-board/seed.mjs).",
        }),
      );
      done.push(`rules: version ${saved.version}`);
    }

    // A guide per board site, saved like researched guides and approved through the app's own route.
    let app = null;
    const approve = async (siteId, version) => {
      if (!app) {
        const opened = ok("open_app", await mcp.call("open_app", { view: { kind: "site_guide", siteId } }));
        app = { origin: opened.origin, key: JSON.parse(readFileSync(join(home, "run.json"), "utf8")).key };
      }
      const res = await fetch(`${app.origin}/api/sites/${siteId}/guides/${version}/approve`, {
        method: "POST",
        headers: { authorization: `Bearer ${app.key}`, origin: app.origin },
      });
      if (res.status !== 204) throw new Error(`approve ${siteId} v${version}: HTTP ${res.status} ${await res.text()}`);
    };
    for (const site of Object.keys(SITE_GUIDES)) {
      const content = guideContent(site, board, truth);
      const homeUrl = new URL(`/${site}`, board).href;
      const found = ok("get_site_guide", await mcp.call("get_site_guide", { site: { kind: "url", url: homeUrl } }));
      let siteId = found.kind === "unknown_site" ? null : found.site.id;
      let version = found.kind === "guide" ? found.guide.version : 0;
      const same = found.kind === "guide" && canonical(found.guide.content) === canonical(content);
      if (!same) {
        const saved = ok(
          "save_site_guide",
          await mcp.call("save_site_guide", {
            site: siteId ? { kind: "existing", siteId } : { kind: "new", name: SITE_GUIDES[site].name, homeUrl },
            origin: "user",
            content,
          }),
        );
        siteId = saved.siteId;
        version = saved.version;
      }
      const approved = same && found.guide.review.state === "approved";
      if (!approved) await approve(siteId, version);
      done.push(`guide ${siteId}: v${version} ${same ? (approved ? "unchanged" : "approved") : "saved and approved"}`);
    }

    // The user's applications before the round; save_job finds one already recorded by its site job id or URL.
    for (const prior of truth.priorApplications) {
      const job = truth.jobs.find((j) => j.key === prior.key);
      const saved = ok(
        "save_job",
        await mcp.call("save_job", {
          job: {
            urls: [new URL(prior.url, board).href],
            employer: { kind: "named", name: prior.company },
            title: prior.title,
            place: job ? boardPlace(job) : { kind: "unclear" },
            pay: { kind: "not_stated" },
            residency: { kind: "none_stated" },
            postingText: `${prior.title} at ${prior.company}. Applied before the round (${prior.via}). ${prior.note}`,
            formQuestions: [],
          },
          as: { kind: "applied_by_user", appliedOn: prior.appliedAt.slice(0, 10), cvSent: { kind: "not_recorded" } },
          deadline: { kind: "none" },
        }),
      );
      done.push(`applied before: ${prior.company}, ${prior.title}: ${saved.kind}`);
    }
  } finally {
    await mcp.close();
  }
  console.log(`Seeded ${home} for ${board}\n${done.map((d) => `  ${d}`).join("\n")}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
