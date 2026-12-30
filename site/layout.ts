import { BASE, ORIGIN } from "./facts.ts";
import { headTags } from "./seo.ts";

export type Page = {
  /** Path under the base: "" for the home page, "docs/install/" for a docs page. */
  path: string;
  title: string;
  description: string;
  /** The page's body, tokens not yet filled. */
  body: string;
};

/** The docs in reading order. The first is the docs' own front page. */
export const DOCS = [
  { file: "quick-start", path: "docs/", nav: "Quick start" },
  { file: "easy-setup", path: "docs/easy-setup/", nav: "Setup without a terminal" },
  { file: "install", path: "docs/install/", nav: "Install" },
  { file: "rounds", path: "docs/rounds/", nav: "How a round works" },
  { file: "rules", path: "docs/rules/", nav: "Rules and the gate" },
  { file: "privacy", path: "docs/privacy/", nav: "Privacy and data" },
  { file: "troubleshooting", path: "docs/troubleshooting/", nav: "Troubleshooting" },
  { file: "changelog", path: "docs/changelog/", nav: "Changelog" },
] as const;

export const urlOf = (page: Pick<Page, "path">) => `${ORIGIN}${BASE}${page.path}`;
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function shell(page: Page, options: { css: string; scripts: string[]; nav: string; main: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
<meta name="description" content="${escapeHtml(page.description)}">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="{{base}}favicon.ico" sizes="32x32">
<link rel="icon" href="{{base}}icon-96.png" type="image/png" sizes="96x96">
<link rel="icon" href="{{base}}favicon.svg" type="image/svg+xml" sizes="any">
<link rel="apple-touch-icon" href="{{base}}apple-touch-icon.png">
<link rel="preload" href="{{base}}fonts/IBMPlexSans-SemiBold-Latin1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{{base}}fonts/IBMPlexSans-Regular-Latin1.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{{base}}${options.css}">
${headTags(page)}
<script>document.documentElement.classList.add("js")</script>
${options.scripts.map((src) => `<script type="module" src="{{base}}${src}"></script>`).join("\n")}
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="top">
  <a class="logo" href="{{base}}" aria-label="Shukatsu, home"></a>
  <nav aria-label="Main">
    ${options.nav}
  </nav>
</header>
<main id="main">
${options.main}
</main>
<footer class="foot">
  <div class="mark" aria-hidden="true"></div>
  <nav aria-label="Project">
    <a href="{{base}}docs/">Docs</a>
    <a href="{{base}}docs/changelog/">Changelog</a>
    <a href="{{repo}}">GitHub</a>
    <a href="{{repo}}/blob/main/CONTRIBUTING.md">Contributing</a>
    <a href="{{repo}}/blob/main/SECURITY.md">Security</a>
    <a href="{{repo}}/issues">Report a problem</a>
    <a href="{{repo}}/blob/main/LICENSE">MIT licence</a>
    <a href="{{donate}}">Support the project</a>
  </nav>
  <p>Built by <a href="{{author}}">Ahmed Ghazy</a>. This site sets no cookies and loads nothing from other sites.</p>
</footer>
<p class="sr" id="spoken" role="status" aria-live="polite"></p>
</body>
</html>
`;
}

export const homePage = (page: Page) =>
  shell(page, {
    css: "home.css",
    scripts: ["site.js", "demo.js"],
    nav: `<a class="wide" href="#gate">The gate</a>
    <a class="wide" href="#round">A round</a>
    <a class="wide" href="#privacy">Privacy</a>
    <a class="wide" href="#limits">Limits</a>
    <a href="#install">Install</a>
    <a href="{{base}}docs/">Docs</a>
    <a class="wide" href="{{repo}}">GitHub</a>`,
    main: page.body,
  });

const SITE_NAV = `<a href="{{base}}#install">Install</a>
    <a href="{{base}}docs/">Docs</a>
    <a class="wide" href="{{repo}}">GitHub</a>`;

export function docsPage(page: Page): string {
  const at = DOCS.findIndex((doc) => doc.path === page.path);
  const links = DOCS.map(
    (doc, i) => `<li><a href="{{base}}${doc.path}"${i === at ? ' aria-current="page"' : ""}>${doc.nav}</a></li>`,
  ).join("\n      ");
  const next = DOCS[at + 1];
  return shell(page, {
    css: "docs.css",
    scripts: ["site.js"],
    nav: SITE_NAV,
    main: `<div class="docs">
  <nav class="contents" aria-label="Docs">
    <ul>
      ${links}
    </ul>
  </nav>
  <article class="article">
${page.body}
${next ? `<p class="next">Next: <a href="{{base}}${next.path}">${next.nav}</a></p>` : ""}
  </article>
</div>`,
  });
}

export const plainPage = (page: Page) =>
  shell(page, { css: "docs.css", scripts: [], nav: SITE_NAV, main: `<div class="plain-page">${page.body}</div>` });
