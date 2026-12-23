import { BASE, FACTS, ORIGIN } from "./facts.ts";
import { DOCS, type Page, urlOf } from "./layout.ts";

const NAME = "Shukatsu";
const AUTHOR = { "@type": "Person", name: "Ahmed Ghazy", url: FACTS.author };
const HOME = `${ORIGIN}${BASE}`;
const IMAGE_ALT =
  "The Shukatsu logo over the words: Your AI applies to jobs. Your rules decide which. Below, a job is stamped blocked because “gambling” is on the avoid list.";

/** Proves to Google Search Console who owns the site. It is public and tracks nobody. */
const SEARCH_CONSOLE = "2BuwtwsX3inKsGE83b55LSZ2ioukIdEy0HQSYSF2Ms8";

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const meta = (kind: "name" | "property", key: string, value: string) =>
  `<meta ${kind}="${key}" content="${escapeHtml(value)}">`;

const homeGraph = (page: Page) => [
  { "@type": "WebSite", "@id": `${HOME}#website`, name: NAME, url: HOME, inLanguage: "en" },
  {
    "@type": "SoftwareApplication",
    "@id": `${HOME}#app`,
    name: NAME,
    url: HOME,
    description: page.description,
    softwareVersion: FACTS.version,
    applicationCategory: "BusinessApplication",
    operatingSystem: "macOS, Linux, Windows",
    license: `${FACTS.repo}/blob/main/LICENSE`,
    author: AUTHOR,
    offers: { "@type": "Offer", price: 0 },
  },
  // schema.org gives codeRepository to source code, not to an application.
  {
    "@type": "SoftwareSourceCode",
    name: NAME,
    codeRepository: FACTS.repo,
    targetProduct: { "@id": `${HOME}#app` },
  },
];

function docsGraph(page: Page) {
  const trail = [
    { name: NAME, item: HOME },
    { name: "Docs", item: urlOf(DOCS[0]) },
  ];
  const doc = DOCS.find((one) => one.path === page.path);
  if (doc && doc !== DOCS[0]) trail.push({ name: doc.nav, item: urlOf(doc) });
  return [
    {
      "@type": "BreadcrumbList",
      itemListElement: trail.map((step, i) => ({ "@type": "ListItem", position: i + 1, ...step })),
    },
  ];
}

/** Canonical, social and structured data tags for a page's head. */
export function headTags(page: Page): string {
  if (page.path === "404.html") return meta("name", "robots", "noindex");
  const url = urlOf(page);
  const graph = page.path === "" ? homeGraph(page) : docsGraph(page);
  // A "<" in the data could close the script element.
  const data = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");
  return [
    ...(page.path === "" ? [meta("name", "google-site-verification", SEARCH_CONSOLE)] : []),
    `<link rel="canonical" href="${escapeHtml(url)}">`,
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", NAME),
    meta("property", "og:title", page.title),
    meta("property", "og:description", page.description),
    meta("property", "og:url", url),
    meta("property", "og:image", `${HOME}social.png`),
    meta("property", "og:image:type", "image/png"),
    meta("property", "og:image:width", "1200"),
    meta("property", "og:image:height", "630"),
    meta("property", "og:image:alt", IMAGE_ALT),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", page.title),
    meta("name", "twitter:description", page.description),
    meta("name", "twitter:image", `${HOME}social.png`),
    meta("name", "twitter:image:alt", IMAGE_ALT),
    `<script type="application/ld+json">${data}</script>`,
  ].join("\n");
}

/** No lastmod: the build does not know when a page's text last changed. */
export const sitemap = (pages: readonly Page[]): string =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((page) => `  <url><loc>${escapeHtml(urlOf(page))}</loc></url>`).join("\n")}
</urlset>
`;
