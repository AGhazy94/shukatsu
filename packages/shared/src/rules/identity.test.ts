import { describe, expect, it } from "vitest";
import { type HttpUrl, type JobIdRule, JobIdRuleSchema, type SiteId, type SiteJobId } from "../domain";
import {
  checkJobIdRules,
  extractSiteJobId,
  isHiddenEmployer,
  keysForUrls,
  normaliseCompany,
  normaliseTitle,
  normaliseUrl,
  normTitle,
} from "./identity";

const url = (u: string) => u as HttpUrl;

const linkedin: JobIdRule = {
  hosts: ["linkedin.com"],
  extractors: [
    { kind: "query_param", name: "currentJobId" },
    { kind: "path_pattern", pattern: "^/jobs/view/(?:[a-z0-9-]*-)?(\\d+)/?$" },
  ],
  examples: [
    { url: url("https://www.linkedin.com/jobs/view/4012345678/"), siteJobId: "4012345678" as never },
    {
      url: url("https://eg.linkedin.com/jobs/view/react-developer-at-acme-4012345678"),
      siteJobId: "4012345678" as never,
    },
    {
      url: url("https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=react"),
      siteJobId: "4012345678" as never,
    },
  ],
};

describe("normaliseCompany", () => {
  it("drops Latin and Gulf legal suffixes", () => {
    for (const name of [
      "Acme FZ-LLC",
      "ACME L.L.C.",
      "Acme W.L.L.",
      "Acme S.A.E.",
      "Acme Ltd",
      "Acme, Inc.",
      "Acme GmbH",
    ])
      expect(normaliseCompany(name)).toBe("acme");
    expect(normaliseCompany("Noon FZCO")).toBe("noon");
    expect(normaliseCompany("Talabat FZE")).toBe("talabat");
  });

  it("drops Arabic legal suffixes and reads & as and", () => {
    expect(normaliseCompany("شركة النور ذ.م.م")).toBe(normaliseCompany("شركة النور"));
    expect(normaliseCompany("شركة النور ش.م.م")).toBe(normaliseCompany("شركة النور"));
    expect(normaliseCompany("Procter & Gamble")).toBe("procter and gamble");
  });

  it("drops a suffix written with dots, dashes or full-width letters", () => {
    for (const name of [
      "Acme F.Z.E",
      "Acme F.Z.-L.L.C.",
      "Acme FZLLC",
      "ＡＣＭＥ Ｌ.Ｌ.Ｃ",
      "Acme - f.z - LLC, Limited",
    ])
      expect(normaliseCompany(name), name).toBe("acme");
  });

  it("never returns an empty string for a non-empty name", () => {
    expect(normaliseCompany("LLC")).not.toBe("");
    expect(normaliseCompany("Inc.")).not.toBe("");
  });
});

describe("isHiddenEmployer", () => {
  it("knows the names that hide an employer", () => {
    for (const name of [
      "Confidential",
      "Confidential Company",
      "Stealth Startup",
      "شركة سرية",
      "Our client",
      "Our Client - Leading Bank",
    ])
      expect(isHiddenEmployer(name)).toBe(true);
    for (const name of ["Acme", "Client Solutions Inc", "Stealth Security Ltd"])
      expect(isHiddenEmployer(name)).toBe(false);
  });
});

describe("normaliseTitle", () => {
  it("drops city, mode and stack decorations and unifies variants", () => {
    expect(normaliseTitle("Sr. Front-End Engineer - Cairo")).toBe("senior frontend engineer");
    expect(normaliseTitle("Senior Frontend Engineer (Remote)")).toBe("senior frontend engineer");
    expect(normaliseTitle("Senior Frontend Engineer | React/Node")).toBe("senior frontend engineer");
  });

  it("unifies variants written with any punctuation or in full-width letters", () => {
    expect(normaliseTitle("Full_Stack Developer")).toBe("fullstack developer");
    expect(normaliseTitle("ＦＲＯＮＴ ＥＮＤ Engineer")).toBe("frontend engineer");
    expect(normaliseTitle("Sr.Engineer")).toBe("senior engineer");
    expect(normaliseTitle("Back–End Engineer （Remote）")).toBe("backend engineer");
  });

  it("keeps level words: senior and junior are different jobs", () => {
    expect(normaliseTitle("Senior Backend Developer")).not.toBe(normaliseTitle("Junior Backend Developer"));
  });

  it("drops a place or work mode after a comma, and keeps a role there", () => {
    for (const title of [
      "Fullstack with Automation, Dubai",
      "Fullstack with Automation, Dubai, UAE",
      "Fullstack with Automation, Remote",
      "Fullstack with Automation، دبي",
    ])
      expect(normaliseTitle(title)).toBe("fullstack with automation");
    expect(normaliseTitle("Software Engineer, Frontend")).toBe("software engineer frontend");
    expect(normaliseTitle("Dubai")).toBe("dubai");
  });
});

describe("normaliseUrl", () => {
  it("drops www, the fragment, tracking parameters and a trailing slash, and sorts the rest", () => {
    expect(normaliseUrl(url("https://WWW.Example.com/jobs/1/?utm_source=x&b=2&a=1&trk=abc#apply"))).toBe(
      "https://example.com/jobs/1?a=1&b=2",
    );
    expect(normaliseUrl(url("https://example.com/jobs/1?refId=9&trackingId=8&from=feed&src=x&ref=y"))).toBe(
      "https://example.com/jobs/1",
    );
  });
});

describe("extractSiteJobId", () => {
  it("gives every LinkedIn URL form of one job the same id", () => {
    for (const example of linkedin.examples)
      expect(extractSiteJobId(linkedin, example.url)).toEqual({ kind: "found", siteJobId: "4012345678" });
  });

  it("tells another site's URL from a page with no id", () => {
    expect(extractSiteJobId(linkedin, url("https://indeed.com/viewjob?jk=abc"))).toEqual({ kind: "other_site" });
    expect(extractSiteJobId(linkedin, url("https://www.linkedin.com/company/acme/"))).toEqual({ kind: "no_id" });
    expect(extractSiteJobId(linkedin, url("https://notlinkedin.com/jobs/view/1"))).toEqual({ kind: "other_site" });
  });
});

describe("a site on this computer, named by loopback origin, port and path prefix", () => {
  const board = (prefix: string, pattern: string): JobIdRule => ({
    hosts: [`127.0.0.1:4870/${prefix}`],
    extractors: [{ kind: "path_pattern", pattern }],
    examples: [],
  });
  const linkedinBoard = board("linkedin", "^/linkedin/jobs/view/(?:[a-z0-9-]*-)?(\\d{6,})/?$");
  const greenhouseBoard = board("greenhouse", "^/greenhouse/[a-z]+/jobs/(\\d+)");

  it("is a valid host entry; a bare loopback host, another address or a port on a real host is not", () => {
    for (const host of ["127.0.0.1:4870/linkedin", "localhost:5173", "[::1]:4870/greenhouse/boards", "linkedin.com"])
      expect(JobIdRuleSchema.shape.hosts.element.safeParse(host).success, host).toBe(true);
    for (const host of ["127.0.0.1", "localhost", "10.0.0.5:80/x", "linkedin.com:443", "127.0.0.1:4870/", "evil.com/x"])
      expect(JobIdRuleSchema.shape.hosts.element.safeParse(host).success, host).toBe(false);
  });

  it("reads ids only under its own prefix on its own port", () => {
    expect(extractSiteJobId(linkedinBoard, url("http://127.0.0.1:4870/linkedin/jobs/view/4600000101/"))).toEqual({
      kind: "found",
      siteJobId: "4600000101",
    });
    for (const other of [
      "http://127.0.0.1:4870/greenhouse/lumengrid/jobs/4600000101",
      "http://127.0.0.1:4870/linkedinx/jobs/view/4600000101/",
      "http://127.0.0.1:4999/linkedin/jobs/view/4600000101/",
      "http://localhost:4870/linkedin/jobs/view/4600000101/",
      "https://www.linkedin.com/jobs/view/4600000101/",
    ])
      expect(extractSiteJobId(linkedinBoard, url(other)), other).toEqual({ kind: "other_site" });
    expect(extractSiteJobId(linkedinBoard, url("http://127.0.0.1:4870/linkedin"))).toEqual({ kind: "no_id" });
  });

  it("never lets a guide for one prefix claim another prefix's URL, whatever the order of the rules", () => {
    const loose = board("linkedin", "/jobs/(\\d+)");
    const urls = [url("http://127.0.0.1:4870/greenhouse/lumengrid/jobs/9100000001")];
    for (const rules of [
      [
        { siteId: "board-linkedin" as SiteId, rule: loose },
        { siteId: "board-greenhouse" as SiteId, rule: greenhouseBoard },
      ],
      [
        { siteId: "board-greenhouse" as SiteId, rule: greenhouseBoard },
        { siteId: "board-linkedin" as SiteId, rule: loose },
      ],
    ])
      expect(keysForUrls(rules, urls).keys).toEqual([{ siteId: "board-greenhouse", siteJobId: "9100000001" }]);
  });

  it("checks its examples like any guide", () => {
    expect(
      checkJobIdRules({
        ...linkedinBoard,
        examples: [
          { url: url("http://127.0.0.1:4870/linkedin/jobs/view/4600000101/"), siteJobId: "4600000101" as SiteJobId },
        ],
      }),
    ).toEqual([]);
  });
});

describe("keysForUrls", () => {
  it("keys each URL by its site once and returns the rest unkeyed", () => {
    const rules = [{ siteId: "linkedin" as SiteId, rule: linkedin }];
    const result = keysForUrls(rules, [
      url("https://www.linkedin.com/jobs/view/4012345678/"),
      url("https://www.linkedin.com/jobs/search/?currentJobId=4012345678"),
      url("https://acme.com/careers/1"),
    ]);
    expect(result.keys).toEqual([{ siteId: "linkedin", siteJobId: "4012345678" }]);
    expect(result.unkeyed).toEqual(["https://acme.com/careers/1"]);
  });
});

describe("checkJobIdRules", () => {
  it("accepts a rule whose examples all give their id", () => {
    expect(checkJobIdRules(linkedin)).toEqual([]);
  });

  it("refuses unsafe or broken patterns", () => {
    const withPattern = (pattern: string): JobIdRule => ({
      ...linkedin,
      extractors: [{ kind: "path_pattern", pattern }],
      examples: [linkedin.examples[0] as JobIdRule["examples"][number]],
    });
    expect(checkJobIdRules(withPattern("^/jobs/(\\d+"))[0]).toMatchObject({ reason: "does_not_compile" });
    expect(checkJobIdRules(withPattern("^/jobs/view/(\\d+)/(\\d+)"))[0]).toMatchObject({
      reason: "not_one_capture_group",
    });
    expect(checkJobIdRules(withPattern("^/jobs/view/((?:\\d+)+)"))[0]).toMatchObject({ reason: "nested_quantifier" });
    expect(checkJobIdRules(withPattern("^/(\\d+)"))[0]).toMatchObject({ reason: "no_literal_segment" });
  });

  it("accepts a fixed token inside a segment, as Naukrigulf's one-segment paths need", () => {
    const naukrigulf: JobIdRule = {
      hosts: ["naukrigulf.com"],
      extractors: [{ kind: "path_pattern", pattern: "^/[^/]*-jid-(\\d{12})/?$" }],
      examples: [
        {
          url: "https://www.naukrigulf.com/frontend-developer-jobs-in-dubai-uae-in-acme-3-to-5-years-n-cd-40001-jid-201224500001" as HttpUrl,
          siteJobId: "201224500001" as SiteJobId,
        },
        {
          url: "https://www.naukrigulf.com/react-developer-jobs-in-cairo-egypt-jid-191224500002?xp=1&src=jobsearchDesk" as HttpUrl,
          siteJobId: "191224500002" as SiteJobId,
        },
      ],
    };
    expect(checkJobIdRules(naukrigulf)).toEqual([]);
    const wuzzuf = { ...naukrigulf, hosts: ["wuzzuf.net"], examples: [] };
    expect(
      checkJobIdRules({ ...wuzzuf, extractors: [{ kind: "path_pattern", pattern: "/p/([a-z0-9]{12})" }] }),
    ).toEqual([]);
  });

  it("still refuses a pattern whose only literals are optional, alternated, separators or inside the id", () => {
    const refused = (pattern: string) =>
      checkJobIdRules({ ...linkedin, extractors: [{ kind: "path_pattern", pattern }], examples: [] });
    for (const pattern of [
      "^/[^/]*-(\\d{12})/?$",
      "(\\d+)",
      "^/.*/(\\d+)$",
      "^/(?:jobs)?/(\\d+)",
      "^/(?:view|apply)/(\\d+)",
      "^/jid|(\\d+)",
      "^/j?i?d?-(\\d+)",
      "^/(jid-\\d+)",
      "^/[jid]+-(\\d+)",
      "^/\\w+-(\\d+)",
    ])
      expect(refused(pattern), pattern).toEqual([{ kind: "bad_pattern", extractor: 0, reason: "no_literal_segment" }]);
  });

  it("refuses a rule that misses one of its examples", () => {
    const rule: JobIdRule = { ...linkedin, extractors: [{ kind: "query_param", name: "currentJobId" }] };
    const problems = checkJobIdRules(rule);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatchObject({ kind: "example_failed", got: { kind: "no_id" } });
  });
});

describe("normTitle", () => {
  it("normalizes spelling variants of a title", () => {
    expect(normTitle("Sr. Full Stack Developer - US Remote")).toBe(normTitle("sr full-stack developer"));
  });
});
