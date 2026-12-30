/**
 * The guides Shukatsu ships for six sites. Facts come from the sites' own pages, read
 * on 2026-12-20 (LinkedIn, Wuzzuf, Bayt, Naukrigulf) and from the notes of earlier rounds (Indeed,
 * Tanqeeb, and quirks on every site); `tested` says which. Search syntax only, never a rule about
 * what to apply to.
 */
import type { HelpKind, HttpUrl, IsoDate, SiteGuideContent, SiteId, SiteJobId } from "@shukatsu/shared/domain";

export type BuiltinSite = {
  id: SiteId;
  name: string;
  homeUrl: HttpUrl;
  pacing: { dailyApplyCap: number; resultPageGapSeconds?: number };
  content: SiteGuideContent;
};

const VERIFIED = "2026-12-20" as IsoDate;
const DAY = 86_400;

const param = (
  name: string,
  does: string,
  example: string,
  works: "yes" | "sometimes" | "ignored_by_site" = "yes",
) => ({
  name,
  does,
  example,
  works,
  lastVerified: VERIFIED,
});

const filter = (label: string, days: number, parameter: string, value: string) => ({
  label,
  coversSeconds: days * DAY,
  parameter,
  value,
  lastVerified: VERIFIED,
});

const examples = (id: string, urls: string[]) =>
  urls.map((url) => ({ url: url as HttpUrl, siteJobId: id as SiteJobId }));

/** The site's own id, code or path word for each place it is known by. */
const places = (known: Record<string, string>) => Object.entries(known).map(([name, value]) => ({ name, value }));

const source = (url: string, title: string) => ({ url: url as HttpUrl, title, readOn: VERIFIED });

const steps = (...kinds: HelpKind[]) => kinds;

export const BUILTIN_SITES: readonly BuiltinSite[] = [
  {
    id: "linkedin" as SiteId,
    name: "LinkedIn",
    homeUrl: "https://www.linkedin.com/jobs/" as HttpUrl,
    pacing: { dailyApplyCap: 25 },
    content: {
      searchUrl: "https://www.linkedin.com/jobs/search/?keywords={keywords}&geoId={geoId}&f_TPR={f_TPR}&sortBy=DD",
      querySyntax: {
        booleanOr: "works",
        quotedPhrases: "unreliable",
        notes:
          "The search works by meaning: one title finds its other wordings. Run each of `toSearch`'s words as it stands, quotes and OR included: two titles in one OR search found the same software jobs as each title alone (checked 2026-12-25 in three countries). One combined query missed an exact title on 2026-12-22, so a group holds two titles at most.",
      },
      parameters: [
        param("keywords", "Search words.", "keywords=frontend%20engineer"),
        param(
          "geoId",
          "Country or region id; `toSearch` gives the known ones. For another place, pick it in the location box once and read the id from the address. Without it the search uses the account's own place. The Worldwide id 92000000 is unreliable: it has returned one country's jobs, EMEA's, or none.",
          "geoId=<country id>",
        ),
        param(
          "location",
          "Free text; the search page redirects to /jobs/search-results/ and drops it, falling back to the account's country.",
          "location=Egypt",
          "ignored_by_site",
        ),
        param("f_TPR", "Posted within r<seconds>.", "f_TPR=r604800"),
        param(
          "sortBy",
          "DD newest first, R most relevant. The new layout keeps relevance order.",
          "sortBy=DD",
          "ignored_by_site",
        ),
        param(
          "currentJobId",
          "The selected card's job id; the only place the result list shows it.",
          "currentJobId=<id>",
        ),
        param("f_WT", "Workplace: 2 remote, 3 hybrid. The new layout may drop it.", "f_WT=2", "sometimes"),
        param("f_JT", "Job type: C contract. The new layout may drop it.", "f_JT=C", "sometimes"),
        param(
          "f_AL",
          "Easy Apply only. May be dropped, and shares a radio group with Remote.",
          "f_AL=true",
          "sometimes",
        ),
      ],
      dateFilters: [
        filter("Past 24 hours", 1, "f_TPR", "r86400"),
        filter("Past 2 days", 2, "f_TPR", "r172800"),
        filter("Past 3 days", 3, "f_TPR", "r259200"),
        filter("Past week", 7, "f_TPR", "r604800"),
        filter("Past month", 30, "f_TPR", "r2592000"),
      ],
      postedDateShownOn: "result_card",
      pagination:
        "25 cards per page in a lazy-rendered column; start=25 in the address opens page 2, and the count above the list says how many there are. Cards are not in date order, so only the date filter bounds the window: read every page. No cards come from start=1000 on: a search that long is cut off, so search each title alone. Cards hold no link: read the id from componentkey job-card-component-ref-<id>, or from currentJobId after a click. Collect ids first, then open each as /jobs/view/<id>/; never use Back.",
      coverage: {
        kind: "by_place",
        wordings: "grouped",
        latinWordsOnly: false,
        known: places({
          Egypt: "106155005",
          "Saudi Arabia": "100459316",
          "United Arab Emirates": "104305776",
          Qatar: "104170880",
          Kuwait: "103239229",
          Bahrain: "100425729",
          Oman: "103619019",
          "United States": "103644278",
          "United Kingdom": "101165590",
          Canada: "101174742",
          Australia: "101452733",
          Germany: "101282230",
          Netherlands: "102890719",
          Singapore: "102454443",
          EMEA: "91000007",
          Europe: "100506914",
        }),
        elsewhere: "look_up",
      },
      jobId: {
        hosts: ["linkedin.com"],
        extractors: [
          { kind: "path_pattern", pattern: "/jobs/view/(?:[^/]*-)?(\\d+)" },
          { kind: "query_param", name: "currentJobId" },
        ],
        examples: examples("4012345678", [
          "https://www.linkedin.com/jobs/view/4012345678/",
          "https://www.linkedin.com/jobs/view/4012345678/?trackingId=abc&refId=def&eBP=CwEAAA",
          "https://eg.linkedin.com/jobs/view/frontend-engineer-at-lumen-labs-4012345678",
          "https://www.linkedin.com/comm/jobs/view/4012345678",
          "https://www.linkedin.com/jobs/search-results/?currentJobId=4012345678&keywords=frontend",
          "https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678",
        ]),
      },
      userSteps: steps("sign_in", "bot_check"),
      notes: [
        "Request budget: one page at a time and no parallel fetches; the guest endpoints answer 429 after a handful of calls.",
        "The posting is under About the job and may be cut at 'more': expand it before saving it.",
        'Easy Apply: the first click right after load is often lost; the résumé list order varies; untick Follow company; the salary box takes about 20 characters; long text typed by key can lose letters, so set it with form_input and read it back; the letter box may hold a letter to an earlier employer. External apply opens /safety/go/ in a new tab. The résumé step may have a cover letter upload; its file input exists only after the click, so use the playbook\'s "Uploading a file" steps.',
      ].join(" "),
      sources: [
        source("https://www.linkedin.com/jobs/search/", "Search and result pages, captured signed in"),
        source("https://www.linkedin.com/jobs/view/", "Job page and apply buttons, captured signed in"),
      ],
      tested: { kind: "tested", on: VERIFIED, query: "frontend engineer, past week, newest first", resultsSeen: 25 },
    },
  },
  {
    id: "indeed" as SiteId,
    name: "Indeed",
    homeUrl: "https://www.indeed.com/" as HttpUrl,
    pacing: { dailyApplyCap: 30 },
    content: {
      searchUrl: "https://{country}.indeed.com/jobs?q={keywords}&l={place}&fromage={days}&sort=date",
      querySyntax: {
        booleanOr: "unreliable",
        quotedPhrases: "unreliable",
        notes:
          "OR queries miss jobs: run one keyword per search. On 2026-12-25 a quoted OR of four titles found nothing in the UAE, and a wider one missed jobs that one title alone listed. One domain per country (eg., sa., ae.); www is mostly US-only.",
      },
      parameters: [
        param("q", "Search words.", "q=frontend"),
        param("l", "Place.", "l=Cairo"),
        param("fromage", "Posted within this many days.", "fromage=7"),
        param("sort", "date for newest first.", "sort=date"),
        param("start", "Result offset, in steps of 10.", "start=10", "sometimes"),
        param("vjk", "The job shown in the side pane.", "vjk=<job key>"),
      ],
      dateFilters: [
        filter("Last 24 hours", 1, "fromage", "1"),
        filter("Last 3 days", 3, "fromage", "3"),
        filter("Last 7 days", 7, "fromage", "7"),
        filter("Last 14 days", 14, "fromage", "14"),
      ],
      postedDateShownOn: "result_card",
      pagination:
        "Result pages by start=<offset> in steps of 10; cards are .job_seen_beacon with the job key in data-jk.",
      coverage: {
        kind: "by_place",
        wordings: "search_each",
        latinWordsOnly: false,
        known: places({ Egypt: "eg", "Saudi Arabia": "sa", "United Arab Emirates": "ae", "United States": "www" }),
        elsewhere: "countries_only",
      },
      jobId: {
        hosts: ["indeed.com"],
        extractors: [
          { kind: "query_param", name: "jk" },
          { kind: "query_param", name: "vjk" },
        ],
        examples: examples("4f2a9c1e7b3d5a60", [
          "https://eg.indeed.com/viewjob?jk=4f2a9c1e7b3d5a60",
          "https://eg.indeed.com/jobs?q=frontend&l=Cairo&vjk=4f2a9c1e7b3d5a60",
          "https://ae.indeed.com/rc/clk?jk=4f2a9c1e7b3d5a60&from=serp&vjs=3",
          "https://www.indeed.com/viewjob?jk=4f2a9c1e7b3d5a60&tk=1h2a3b",
        ]),
      },
      userSteps: steps("bot_check", "captcha", "sign_in"),
      notes: [
        "A list with no cards and no 'no results' text is an empty page, not an answer (seen on 2026-12-29 for the UAE, Saudi Arabia and most of Canada). Ignore the hidden card with the key 123456789abcdef0.",
        "Request budget: one page at a time; expect a Cloudflare check on view pages at least once per round per country domain, which the user clears.",
        "Apply flow: contact, location, résumé (the default CV can change), screening questions, review, often a reCAPTCHA at the end. Each country domain has its own Smart Apply and phone prefix. A saved cover letter may be stale.",
        "Not captured on the date above: parameters come from round notes.",
      ].join(" "),
      sources: [source("https://www.indeed.com/", "Round notes on Indeed search and apply")],
      tested: { kind: "not_tested" },
    },
  },
  {
    id: "wuzzuf" as SiteId,
    name: "Wuzzuf",
    homeUrl: "https://wuzzuf.net/" as HttpUrl,
    // The one site that answered a round with a rate limit (Cloudflare error 1015).
    pacing: { dailyApplyCap: 40, resultPageGapSeconds: 15 },
    content: {
      searchUrl: "https://wuzzuf.net/search/jobs/?q={keyword}&a=hpb&filters[post_date][0]={post_date}",
      querySyntax: {
        booleanOr: "not_supported",
        quotedPhrases: "unreliable",
        notes: "One keyword per search; there is no OR. The place is Egypt unless a country filter is set.",
      },
      parameters: [
        param("q", "One keyword.", "q=frontend"),
        param("a", "Where the search started; hpb is the home page box.", "a=hpb"),
        param("start", "Page number, starting at 0.", "start=1"),
        param("filters[post_date][0]", "Posted within a period.", "filters[post_date][0]=within_24_hours"),
      ],
      dateFilters: [
        filter("Past 24 hours", 1, "filters[post_date][0]", "within_24_hours"),
        filter("Past week", 7, "filters[post_date][0]", "within_1_week"),
        filter("Past month", 30, "filters[post_date][0]", "within_one_month"),
      ],
      postedDateShownOn: "job_page",
      pagination:
        "Server-rendered pages of about 15 cards, by start=<page from 0>. Title links are h2 > a[href^='/jobs/p/']. Cards say 'N hours/days ago'; the job page's ld+json datePosted is exact, and the 24-hour filter can hide very fresh posts.",
      coverage: { kind: "one_place", wordings: "search_each", latinWordsOnly: false },
      jobId: {
        hosts: ["wuzzuf.net"],
        extractors: [{ kind: "path_pattern", pattern: "/jobs/p/([a-z0-9]+)(?:-|/|$)" }],
        examples: examples("k3v9qy2mzt7a", [
          "https://wuzzuf.net/jobs/p/k3v9qy2mzt7a-Frontend-Developer-Lumen-Labs-Cairo-Egypt",
          "https://wuzzuf.net/jobs/p/k3v9qy2mzt7a-Frontend-Developer-Lumen-Labs-Cairo-Egypt?o=3&l=sp&t=sj&a=frontend",
          "https://wuzzuf.net/jobs/p/k3v9qy2mzt7a",
        ]),
      },
      userSteps: steps("bot_check", "sign_in"),
      notes: [
        "Request budget: one page at a time; a burst of fetches gives Cloudflare error 1015 for about 20 minutes.",
        "A round on 2026-12-29 saw the site ignore within_one_week and accept within_1_week. The month value was not tried since: when old postings show, try within_1_month and check the dates.",
        "Apply is one click (sometimes two); 'Already applied' on the page is reliable. The CV comes from the site profile; screening text areas need real typing.",
      ].join(" "),
      sources: [
        source("https://wuzzuf.net/search/jobs/", "Search page, captured signed out"),
        source("https://wuzzuf.net/jobs/p/", "Job page with ld+json JobPosting, captured signed out"),
      ],
      tested: { kind: "tested", on: VERIFIED, query: "frontend", resultsSeen: 39 },
    },
  },
  {
    id: "naukrigulf" as SiteId,
    name: "Naukrigulf",
    homeUrl: "https://www.naukrigulf.com/" as HttpUrl,
    pacing: { dailyApplyCap: 40 },
    content: {
      searchUrl: "https://www.naukrigulf.com/{keyword-slug}-jobs?country={countryIds}&sort=date",
      querySyntax: {
        booleanOr: "not_supported",
        quotedPhrases: "not_supported",
        notes:
          "The keyword is a slug in the path (frontend-developer-jobs, full-stack-developer-jobs). Some slugs fall back to a generic list; if one 404s use Jobs > Search.",
      },
      parameters: [
        param("country", "Country ids, comma separated: Egypt 3, Qatar 13, Saudi Arabia 14, UAE 17.", "country=3,14"),
        param("easyApply", "Easy Apply jobs only; drop it to see external-apply jobs too.", "easyApply=true"),
        param("sort", "date for newest first; breaks some slugs.", "sort=date", "sometimes"),
        param(
          "freshness",
          "Posted within this many days. The site's own filter values were not read.",
          "freshness=7",
          "sometimes",
        ),
      ],
      dateFilters: [
        filter("Last day", 1, "freshness", "1"),
        filter("Last 7 days", 7, "freshness", "7"),
        filter("Last 30 days", 30, "freshness", "30"),
      ],
      postedDateShownOn: "result_card",
      pagination:
        "30 cards per page, client-rendered (a plain fetch sees none). Pages are JS click spans with no links; later pages are also /<slug>-jobs-<n>. The job id after jid- starts with the post date as DDMMYY.",
      coverage: {
        kind: "by_place",
        wordings: "search_each",
        latinWordsOnly: true,
        known: places({ Egypt: "3", Qatar: "13", "Saudi Arabia": "14", "United Arab Emirates": "17" }),
        elsewhere: "not_covered",
      },
      jobId: {
        hosts: ["naukrigulf.com"],
        extractors: [{ kind: "path_pattern", pattern: "-jid-(\\d+)" }],
        examples: examples("150125500123", [
          "https://www.naukrigulf.com/frontend-developer-jobs-in-dubai-uae-in-lumen-labs-3-to-5-years-n-cd-10000123-jid-150125500123",
          "https://www.naukrigulf.com/frontend-developer-jobs-in-dubai-uae-in-lumen-labs-3-to-5-years-n-cd-10000123-jid-150125500123?xp=1&src=jobsearchDesk",
        ]),
      },
      userSteps: steps("sign_in"),
      notes: [
        "Request budget: one page at a time; job pages open in a new tab, close it after.",
        "Easy Apply sends the one CV on file; success is a redirect with applied=1 or a banner. Dropdowns filter as you type and an open list swallows the next click. The headline field takes 80 characters.",
      ].join(" "),
      sources: [
        source("https://www.naukrigulf.com/frontend-developer-jobs", "Search page, captured signed in"),
        source("https://www.naukrigulf.com/", "Job page with ld+json JobPosting, captured signed in"),
      ],
      tested: { kind: "tested", on: VERIFIED, query: "frontend developer", resultsSeen: 71 },
    },
  },
  {
    id: "tanqeeb" as SiteId,
    name: "Tanqeeb",
    homeUrl: "https://www.tanqeeb.com/" as HttpUrl,
    pacing: { dailyApplyCap: 40 },
    content: {
      searchUrl:
        "https://www.tanqeeb.com/jobs/search?keywords={keyword}&country={countryId}&state=0&category=-1&workplace=0&search_period={days}&lang=all",
      querySyntax: {
        booleanOr: "not_supported",
        quotedPhrases: "unreliable",
        notes:
          "Run one title per search: on 2026-12-25 two quoted titles joined by OR found nothing, and without quotes 1,189 jobs that matched any one word. Each country redirects to its own subdomain with its own login; a cross-origin fetch is blocked.",
      },
      parameters: [
        param("keywords", "Search words.", "keywords=frontend"),
        param(
          "country",
          "Country id: Egypt 213, Saudi Arabia 54, Qatar 183, Kuwait 48, Bahrain 26, Oman 165, UAE 25, all -1.",
          "country=213",
        ),
        param("workplace", "0 any; remote with country=-1 for remote anywhere.", "workplace=remote"),
        param("search_period", "Posted within days; only 1 and 7 are honoured.", "search_period=7"),
        param("lang", "all for every language.", "lang=all"),
      ],
      dateFilters: [filter("Past day", 1, "search_period", "1"), filter("Past week", 7, "search_period", "7")],
      postedDateShownOn: "nowhere",
      pagination:
        "Cards are .search-job-card with the title link .search-job-title-link. Older ids still appear inside a period: a job id above the last round's highest is new.",
      coverage: {
        kind: "by_place",
        wordings: "search_each",
        latinWordsOnly: false,
        known: places({
          Egypt: "213",
          "Saudi Arabia": "54",
          Qatar: "183",
          Kuwait: "48",
          Bahrain: "26",
          Oman: "165",
          "United Arab Emirates": "25",
          "Remote, anywhere": "-1",
        }),
        elsewhere: "not_covered",
      },
      jobId: {
        hosts: ["tanqeeb.com"],
        extractors: [{ kind: "path_pattern", pattern: "/jobs/(?:view/)?[^/]*?(\\d{5,})" }],
        examples: examples("31234567", [
          "https://www.tanqeeb.com/jobs/view/31234567",
          "https://egypt.tanqeeb.com/jobs/frontend-developer-31234567",
        ]),
      },
      userSteps: steps("sign_in", "other"),
      notes: [
        "The Apply link often reopens Tanqeeb's own page (six of ten jobs on 2026-12-29): then look for the job on the employer's careers page and the other sites.",
        "Request budget: one page at a time.",
        "Almost every tech job is a re-list of LinkedIn, Naukrigulf, Bayt, Wuzzuf or a Saudi portal: Apply Now opens the source, which needs a real click (a modal and a Telegram link can intercept). Claim and apply on the source page, under the source's guide. Tanqeeb's copy can be stale.",
        "The job-id URL forms were not captured: check one job URL in the first round and save a corrected guide if the id is not found.",
      ].join(" "),
      sources: [source("https://www.tanqeeb.com/jobs/search", "Round notes on Tanqeeb search")],
      tested: { kind: "not_tested" },
    },
  },
  {
    id: "bayt" as SiteId,
    name: "Bayt",
    homeUrl: "https://www.bayt.com/" as HttpUrl,
    pacing: { dailyApplyCap: 30 },
    content: {
      searchUrl:
        "https://www.bayt.com/en/{country}/jobs/{keyword-slug}-jobs/?filters[jb_last_modification_date_interval][]={interval}&options[sort][]=d",
      querySyntax: {
        booleanOr: "not_supported",
        quotedPhrases: "not_supported",
        notes:
          "Country and keyword are in the path (/en/egypt/jobs/frontend-developer-jobs/); a city variant ends in -jobs-in-<city>/.",
      },
      parameters: [
        param("page", "Page number, starting at 1.", "page=2"),
        param("options[sort][]", "d by date, r by relevance.", "options[sort][]=d"),
        param(
          "filters[jb_last_modification_date_interval][]",
          "Last changed within: 1 is 30 days, 2 is 7 days.",
          "filters[jb_last_modification_date_interval][]=2",
        ),
        param("date", "Older date parameter.", "date=7", "ignored_by_site"),
      ],
      dateFilters: [
        filter("Past 7 days", 7, "filters[jb_last_modification_date_interval][]", "2"),
        filter("Past 30 days", 30, "filters[jb_last_modification_date_interval][]", "1"),
      ],
      postedDateShownOn: "result_card",
      pagination:
        "30 cards per page, plain links by page=N. Cards are li[data-job-id]; the card's date span carries data-automation-jobactivedate as unix seconds. Job ids grow over time.",
      coverage: {
        kind: "by_place",
        wordings: "search_each",
        latinWordsOnly: true,
        known: places({
          Egypt: "egypt",
          "United Arab Emirates": "uae",
          "Saudi Arabia": "saudi-arabia",
          Qatar: "qatar",
          Kuwait: "kuwait",
          Bahrain: "bahrain",
          Oman: "oman",
          "Remote, anywhere": "international",
        }),
        elsewhere: "not_covered",
      },
      jobId: {
        hosts: ["bayt.com"],
        extractors: [
          { kind: "path_pattern", pattern: "/jobs/[^/]*-(\\d+)/?$" },
          { kind: "query_param", name: "jb_id" },
        ],
        examples: examples("5123456", [
          "https://www.bayt.com/en/egypt/jobs/frontend-developer-5123456/",
          "https://www.bayt.com/en/uae/jobs/frontend-developer-5123456/",
          "https://www.bayt.com/en/job/apply/?jb_id=5123456",
          "https://www.bayt.com/en/register-j/?jb_id=5123456",
        ]),
      },
      userSteps: steps("bot_check", "sign_in", "consent"),
      notes: [
        "Request budget: one page at a time; job pages fetched in parallel get 429, and search pages sit behind Cloudflare.",
        "A cookie banner blocks clicks until answered (decline non-essential). Easy Apply shows an upsell first; dropdowns are custom widgets over hidden selects, so set both. Apply on company site leads to a register wall, which is the user's.",
      ].join(" "),
      sources: [
        source("https://www.bayt.com/en/egypt/jobs/frontend-developer-jobs/", "Search page, captured signed out"),
        source("https://www.bayt.com/en/egypt/jobs/", "Job page with ld+json JobPosting, captured signed out"),
      ],
      tested: { kind: "tested", on: VERIFIED, query: "frontend developer, Egypt", resultsSeen: 128 },
    },
  },
];
