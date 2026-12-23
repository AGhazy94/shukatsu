#!/usr/bin/env node
// Usage: node site/social/icons.mjs   (draws site/assets/icons from the app's own icon)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(new URL("../../e2e/package.json", import.meta.url))("@playwright/test");
const svg = (name) => readFileSync(new URL(`../../apps/web/public/${name}.svg`, import.meta.url), "utf8");
const out = new URL("../assets/icons/", import.meta.url);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const draw = async (art, size) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${art}`);
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
};

/** An .ico file may hold PNG images, each named by a 16-byte entry. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(size, entry);
    head.writeUInt8(size, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...images.map(({ png }) => png)]);
}

const small = svg("favicon");
const sizes = await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await draw(small, size) })));
writeFileSync(new URL("favicon.ico", out), ico(sizes));
writeFileSync(new URL("icon-96.png", out), await draw(small, 96));
// iOS rounds the corners itself, so its icon fills the square.
writeFileSync(new URL("apple-touch-icon.png", out), await draw(svg("app-icon").replace(' rx="13"', ""), 180));
await browser.close();
