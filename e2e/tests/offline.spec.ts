import { expect, launch, test } from "./app.ts";

const FACES = [
  "400 16px 'IBM Plex Sans'",
  "500 16px 'IBM Plex Sans'",
  "600 16px 'IBM Plex Sans'",
  "400 16px 'IBM Plex Mono'",
  "500 16px 'IBM Plex Mono'",
];

test("renders with its own fonts when nothing outside this computer answers", async ({ page, app }) => {
  const outside: string[] = [];
  await page.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === "127.0.0.1" || host === "localhost") return route.continue();
    outside.push(host);
    return route.abort();
  });
  await launch(page, app);
  await expect(page.locator("main h1")).toBeVisible();

  const loaded = await page.evaluate(async (faces) => {
    await Promise.all(faces.map((face) => document.fonts.load(face, "Shukatsu ĀŁ")));
    return faces.map((face) => document.fonts.check(face, "Shukatsu"));
  }, FACES);

  expect(loaded).toEqual(FACES.map(() => true));
  expect(outside).toEqual([]);
});
