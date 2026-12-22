import { html } from "./cv-template";

/** A plain one-column page for Chrome to print: each paragraph reads in its own language's direction. */
export const letterHtml = (text: string) => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Cover letter</title>
<style>
@page { size: A4; margin: 25mm; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; line-height: 1.5; color: #111; }
p { margin: 0 0 11pt; white-space: pre-line; }
</style>
</head>
<body>
${text
  .trim()
  .split(/\n\s*\n/)
  .map((paragraph) => `<p dir="auto">${html(paragraph.trim())}</p>`)
  .join("\n")}
</body>
</html>`;
