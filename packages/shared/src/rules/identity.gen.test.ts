import { describe, expect, it } from "vitest";
import type { HttpUrl, JobIdRule, SiteId } from "../domain";
import {
  anyText,
  arabicVariant,
  forAll,
  latinWord,
  loadBoard,
  type Rng,
  randomCase,
  separator,
  widthForms,
  wordsAndRendering,
} from "../testing/generate";
import {
  extractSiteJobId,
  isHiddenEmployer,
  keysForUrls,
  normaliseCompany,
  normaliseTitle,
  normaliseUrl,
} from "./identity";
import { isPlaceOrMode } from "./places";

const BASE_NAMES = [
  "Pharaoh Fortune",
  "Nile Loop",
  "Golden Pip",
  "Sandstone",
  "Papyrus Data",
  "شركة النور",
  "مجموعة الفجر",
];
// Suffix letter groups; `split` marks acronyms also written with dots between letters.
const SUFFIXES: { groups: string[]; split?: true }[] = [
  { groups: ["fz", "llc"], split: true },
  { groups: ["fz", "co"] },
  { groups: ["fzco"] },
  { groups: ["fze"], split: true },
  { groups: ["fzc"], split: true },
  { groups: ["wll"], split: true },
  { groups: ["sae"], split: true },
  { groups: ["llc"], split: true },
  { groups: ["plc"], split: true },
  { groups: ["ltd"] },
  { groups: ["limited"] },
  { groups: ["inc"] },
  { groups: ["gmbh"] },
  { groups: ["corp"] },
  { groups: ["co"] },
  { groups: ["ش", "م", "م"] },
  { groups: ["ذ", "م", "م"] },
  { groups: ["ش", "م", "ل"] },
  { groups: ["ش", "م", "ع"] },
];

function renderSuffix(r: Rng, suffix: (typeof SUFFIXES)[number]) {
  const arabic = /[\u0600-\u06FF]/.test(suffix.groups[0] ?? "");
  const dotted = suffix.split && r.chance(0.5);
  const groups = suffix.groups.map((g) => (dotted ? [...g].join(r.pick([".", ". "])) + (r.chance(0.5) ? "." : "") : g));
  // "FZLLC" is written; "F.ZL.L.C" is not.
  const joint = arabic ? r.pick([".", " ", ". "]) : r.pick(["-", " ", ".", " - ", "/", ...(dotted ? [] : [""])]);
  const text = groups.join(joint) + (r.chance(0.4) ? "." : "");
  return arabic ? text : widthForms(r, randomCase(r, text));
}

function companyWithSuffixes(r: Rng) {
  const base = r.chance(0.5) ? r.pick(BASE_NAMES) : `${latinWord(r, 5, 9)} ${latinWord(r, 5, 9)}`;
  const suffixes = Array.from({ length: 1 + r.int(2) }, () => renderSuffix(r, r.pick(SUFFIXES)));
  return { base, named: `${base}${r.pick([" ", ", ", " - ", "  "])}${suffixes.join(r.pick([" ", ", "]))}` };
}

describe("normaliseCompany, generated", () => {
  it("is idempotent", () => {
    forAll(
      (r) => (r.chance(0.5) ? anyText(r) : companyWithSuffixes(r).named),
      (name) => {
        const once = normaliseCompany(name);
        expect(normaliseCompany(once)).toBe(once);
      },
    );
  });

  it("gives one company for every legal-suffix spelling", () => {
    forAll(companyWithSuffixes, ({ base, named }) => {
      expect(normaliseCompany(named)).toBe(normaliseCompany(base));
    });
  });
});

const TITLE_WORDS = [
  "sr",
  "senior",
  "front end",
  "frontend",
  "back end",
  "full stack",
  "engineer",
  "developer",
  "react",
];
// Single characters only: " - ", " | " and brackets mark decorations, which titles drop on purpose.
const titleSeparator = (r: Rng) => r.pick(["_", ".", ",", "/", "'", "!", "*", "~", " ", "\u3000", "-", "–"]);

describe("normaliseTitle, generated", () => {
  it("is idempotent", () => {
    forAll(
      (r) => (r.chance(0.5) ? anyText(r) : wordsAndRendering(r, separator).rendered),
      (title) => {
        const once = normaliseTitle(title);
        expect(normaliseTitle(once)).toBe(once);
      },
    );
  });

  it("gives one title for random case, punctuation, width forms and Arabic spellings", () => {
    forAll(
      (r) => {
        const words = Array.from({ length: 1 + r.int(4) }, () => (r.chance(0.6) ? r.pick(TITLE_WORDS) : latinWord(r)))
          .flatMap((w) => w.split(" "))
          // A place after a comma is a decoration too, and a random word can spell one ("uk").
          .map((w) => (isPlaceOrMode(w) ? "react" : w));
        const shown = words.map((w) => widthForms(r, randomCase(r, w)));
        return { plain: words.join(" "), rendered: shown.map((w, i) => (i ? titleSeparator(r) : "") + w).join("") };
      },
      ({ plain, rendered }) => {
        expect(normaliseTitle(rendered)).toBe(normaliseTitle(plain));
      },
    );
  });
});

const HIDDEN = ["Confidential", "Confidential Company", "Confidential Employer", "Confidential Client"];
const HIDDEN_AR = ["شركة سرية", "سري"];

describe("isHiddenEmployer, generated", () => {
  it('holds for every "Confidential ..." form', () => {
    forAll(
      (r) => {
        if (r.chance(0.25))
          return r
            .pick(HIDDEN_AR)
            .split(" ")
            .map((w) => arabicVariant(r, w))
            .join(separator(r));
        const words = r.pick(HIDDEN).split(" ");
        const head = words.map((w) => widthForms(r, randomCase(r, w))).join(separator(r));
        const tail = r.pick(["", ` - ${latinWord(r)} ${latinWord(r)}`, ` (${latinWord(r)})`, `, ${latinWord(r)}`]);
        return (r.chance(0.3) ? separator(r) : "") + head + tail;
      },
      (name) => {
        expect(isHiddenEmployer(name)).toBe(true);
      },
    );
  });

  it("does not hold for names that only start with the letters", () => {
    forAll(
      (r) => `${randomCase(r, r.pick(["Confidentiality", "Confidentialis", "Stealthy"]))} ${latinWord(r)}`,
      (name) => {
        expect(isHiddenEmployer(name)).toBe(false);
      },
    );
  });
});

const digits = (r: Rng, n: number) => Array.from({ length: n }, () => r.int(10)).join("");
const slug = (r: Rng) =>
  Array.from({ length: 1 + r.int(5) }, () => (r.chance(0.2) ? String(r.int(100)) : latinWord(r))).join("-");

type Site = {
  siteId: SiteId;
  rule: JobIdRule;
  hosts: string[];
  id: (r: Rng) => string;
  paths: (r: Rng, id: string) => string[];
};

const site = (siteId: string, s: Omit<Site, "siteId">): Site => ({ siteId: siteId as SiteId, ...s });

const SITES: Site[] = [
  site("linkedin", {
    rule: {
      hosts: ["linkedin.com"],
      extractors: [
        { kind: "query_param", name: "currentJobId" },
        { kind: "path_pattern", pattern: "^/jobs/view/(?:[^/]*-)?(\\d+)/?$" },
      ],
      examples: [],
    },
    hosts: ["linkedin.com", "www.linkedin.com", "eg.linkedin.com", "ae.linkedin.com", "m.linkedin.com"],
    id: (r) => `4${digits(r, 9)}`,
    paths: (r, id) => [
      `/jobs/view/${id}/`,
      `/jobs/view/${id}`,
      `/jobs/view/${slug(r)}-at-${slug(r)}-${id}/`,
      `/jobs/view/${id}/?trackingId=fb${digits(r, 3)}&refId=r1&eBP=CwEAAA&alternateChannel=search`,
      `/jobs/search-results/?currentJobId=${id}`,
      `/jobs/collections/recommended/?currentJobId=${id}`,
      `/jobs/search/?currentJobId=${id}&keywords=${latinWord(r)}`,
    ],
  }),
  site("wuzzuf", {
    rule: {
      hosts: ["wuzzuf.net"],
      extractors: [{ kind: "path_pattern", pattern: "^/jobs/p/([a-z0-9]{12})(?:-[^/]*)?/?$" }],
      examples: [],
    },
    hosts: ["wuzzuf.net", "www.wuzzuf.net", "m.wuzzuf.net"],
    id: (r) => Array.from({ length: 12 }, () => r.pick([..."abcdefghijklmnopqrstuvwxyz0123456789"])).join(""),
    paths: (r, id) => [
      `/jobs/p/${id}-${slug(r)}`,
      `/jobs/p/${id}-${slug(r)}?o=3&l=sp&t=sj&a=frontend`,
      `/jobs/p/${id}`,
    ],
  }),
  site("bayt", {
    rule: {
      hosts: ["bayt.com"],
      extractors: [
        { kind: "query_param", name: "jb_id" },
        { kind: "path_pattern", pattern: "^/[a-z]{2}/[a-z-]+/jobs/(?:[^/]*-)?(\\d{6,})/?$" },
      ],
      examples: [],
    },
    hosts: ["bayt.com", "www.bayt.com", "m.bayt.com"],
    id: (r) => `${1 + r.int(9)}${digits(r, 6)}`,
    paths: (r, id) => [
      `/en/egypt/jobs/${slug(r)}-${id}/`,
      `/en/uae/jobs/${slug(r)}-${id}/`,
      `/ar/saudi-arabia/jobs/${encodeURIComponent("مطور-ويب")}-${id}/`,
      `/en/job/apply/?jb_id=${id}`,
    ],
  }),
  site("naukrigulf", {
    rule: {
      hosts: ["naukrigulf.com"],
      extractors: [{ kind: "path_pattern", pattern: "^/[^/]*-jid-(\\d{12})/?$" }],
      examples: [],
    },
    hosts: ["naukrigulf.com", "www.naukrigulf.com", "m.naukrigulf.com"],
    id: (r) => digits(r, 12),
    paths: (r, id) => {
      const s = `${slug(r)}-jobs-in-cairo-egypt-in-${slug(r)}-${r.int(5)}-to-${5 + r.int(5)}-years-n-cd-${digits(r, 5)}-jid-${id}`;
      return [`/${s}`, `/${s}?xp=1&src=jobsearchDesk`];
    },
  }),
  site("greenhouse", {
    rule: {
      hosts: ["greenhouse.io"],
      extractors: [
        { kind: "query_param", name: "token" },
        { kind: "path_pattern", pattern: "^/(?:boards/)?[^/]+/jobs/(\\d+)/?$" },
      ],
      examples: [],
    },
    hosts: ["boards.greenhouse.io", "job-boards.greenhouse.io"],
    id: (r) => `${1 + r.int(9)}${digits(r, 6 + r.int(4))}`,
    paths: (r, id) => {
      const board = latinWord(r);
      return [
        `/${board}/jobs/${id}`,
        `/boards/${board}/jobs/${id}`,
        `/embed/job_app?for=${board}&token=${id}`,
        `/${board}/jobs/${id}?gh_src=${latinWord(r)}`,
      ];
    },
  }),
];
const RULES = SITES.map(({ siteId, rule }) => ({ siteId, rule }));
const TRACKING = ["utm_source", "utm_medium", "utm_campaign", "trk", "refId", "trackingId", "ref", "src", "from"];

/** The same path on a random protocol, host spelling, slash, tracking parameters, parameter order and fragment. */
function mutate(r: Rng, host: string, path: string) {
  const u = new URL(`https://${host}${path}`);
  u.protocol = r.pick(["http:", "https:"]);
  if (!u.search && r.chance(0.5)) u.pathname = u.pathname.endsWith("/") ? u.pathname.slice(0, -1) : `${u.pathname}/`;
  const params = [...u.searchParams.entries()];
  for (let i = r.int(4); i > 0; i--) params.push([r.pick(TRACKING), latinWord(r)]);
  for (let i = params.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [params[i], params[j]] = [params[j] as [string, string], params[i] as [string, string]];
  }
  u.search = new URLSearchParams(params).toString();
  if (r.chance(0.3)) u.hash = latinWord(r);
  return `${u.protocol}//${randomCase(r, u.host)}${u.pathname}${u.search}${u.hash}` as HttpUrl;
}

describe("job ids from URL forms, generated", () => {
  it("every URL form of one job gives that job's id and one key", () => {
    forAll(
      (r) => {
        const s = r.pick(SITES);
        const id = s.id(r);
        return { siteId: s.siteId, id, urls: s.paths(r, id).map((p) => mutate(r, r.pick(s.hosts), p)) };
      },
      ({ siteId, id, urls }) => {
        const rule = SITES.find((s) => s.siteId === siteId)?.rule as JobIdRule;
        for (const url of urls) expect(extractSiteJobId(rule, url), url).toEqual({ kind: "found", siteJobId: id });
        expect(keysForUrls(RULES, urls)).toEqual({ keys: [{ siteId, siteJobId: id }], unkeyed: [] });
      },
    );
  });

  it("normaliseUrl folds tracking, fragment, trailing slash, www and host case into one form", () => {
    forAll(
      (r) => {
        const path = `/jobs/view/${digits(r, 10)}`;
        const plain = `https://linkedin.com${path}?keywords=${latinWord(r)}`;
        const u = new URL(plain);
        const extra = Array.from({ length: r.int(4) }, () => `${r.pick(TRACKING)}=${latinWord(r)}`);
        const query = [...extra, `keywords=${u.searchParams.get("keywords")}`].sort(() => (r.chance(0.5) ? 1 : -1));
        const host = randomCase(r, r.pick(["linkedin.com", "www.linkedin.com"]));
        const variant = `https://${host}${path}${r.chance(0.5) ? "/" : ""}?${query.join("&")}${r.chance(0.5) ? "#x" : ""}`;
        return { plain: plain as HttpUrl, variant: variant as HttpUrl };
      },
      ({ plain, variant }) => {
        expect(normaliseUrl(variant)).toBe(normaliseUrl(plain));
      },
    );
  });

  it("gives every URL form of every fake-board job its own id", async () => {
    const board = await loadBoard();
    const host = {
      linkedin: "www.linkedin.com",
      wuzzuf: "wuzzuf.net",
      bayt: "www.bayt.com",
      naukrigulf: "www.naukrigulf.com",
      greenhouse: "boards.greenhouse.io",
    };
    const jobs = board.buildJobs(Date.UTC(2026, 11, 20));
    let forms = 0;
    for (const job of jobs) {
      const urls = job.urls.map((path) => `https://${host[job.site]}${path.replace(/^\/[a-z]+/, "")}` as HttpUrl);
      forms += urls.length;
      expect(keysForUrls(RULES, urls), job.key).toEqual({
        keys: [{ siteId: job.site, siteJobId: job.siteId }],
        unkeyed: [],
      });
    }
    expect(forms).toBeGreaterThan(jobs.length * 2);
  });
});
