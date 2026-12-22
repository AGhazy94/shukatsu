import { CV_HEADINGS, type CvDocument, type CvEntry, type CvSectionName } from "@shukatsu/shared/rules/cv";

/** The CV look is a marked default (design item 9): one plain column until the owner picks a style. */
export const CV_LOOK = "default-plain-one-column";

export const html = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );

// Latin runs (emails, URLs, phone numbers) keep their own direction inside an Arabic line.
const isolated = (text: string) => `<bdi class="item">${html(text)}</bdi>`;

const entry = (e: CvEntry) =>
  [
    `<h3>${html(e.title)}</h3>`,
    e.where ? `<p>${html(e.where)}</p>` : "",
    e.dates ? `<p>${html(e.dates)}</p>` : "",
    // The bullet is a text character, not a drawn marker, so a parser reading the text sees where each one starts.
    e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>• ${html(b)}</li>`).join("")}</ul>` : "",
  ].join("");

/** A one-column HTML page for Chrome to print: real text, standard headings, no tables, columns, images or running headers. */
export function cvHtml(doc: CvDocument): string {
  const headings = CV_HEADINGS[doc.language];
  const section = (name: CvSectionName, body: string) => (body ? `<h2>${html(headings[name])}</h2>${body}` : "");
  const list = (items: string[]) => (items.length ? `<p>${items.map(html).join(" | ")}</p>` : "");
  const rtl = doc.language === "ar";
  return `<!doctype html>
<html lang="${doc.language}" dir="${rtl ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="generator" content="Shukatsu ${CV_LOOK}">
<title>${html(doc.title)}</title>
<style>
@page { size: A4; margin: 16mm 18mm; }
html { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; line-height: 1.35; color: #111; }
body { margin: 0; }
* { hyphens: none; -webkit-hyphens: none; overflow-wrap: normal; word-break: normal; }
h1 { font-size: 20pt; margin: 0 0 2pt; }
h2 { font-size: 12.5pt; margin: 12pt 0 4pt; padding-bottom: 2pt; border-bottom: 0.75pt solid #999; }
h3 { font-size: 10.5pt; margin: 8pt 0 0; }
p { margin: 0 0 2pt; }
ul { margin: 2pt 0 0; padding: 0; list-style: none; }
li { margin: 0 0 2pt; padding-${rtl ? "right" : "left"}: 10pt; text-indent: -10pt; }
h2, h3 { break-after: avoid; }
li, p { break-inside: avoid; }
.item { white-space: nowrap; }
</style>
</head>
<body>
<h1>${html(doc.name)}</h1>
${doc.headline ? `<p>${html(doc.headline)}</p>` : ""}
<p>${doc.contact.map(isolated).join(" | ")}</p>
${section("summary", doc.summary ? `<p>${html(doc.summary)}</p>` : "")}
${section("experience", doc.experience.map(entry).join(""))}
${section("projects", doc.projects.map(entry).join(""))}
${section("education", doc.education.map(entry).join(""))}
${section("certifications", doc.certifications.map((c) => `<p>${html(c)}</p>`).join(""))}
${section("skills", list(doc.skills))}
${section("languages", list(doc.languages))}
</body>
</html>
`;
}
