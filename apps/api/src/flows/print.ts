import { type ChromeLookup, printPdf } from "@/modules/cv/render-pdf";

/** Prints a page with the user's Chrome, or the tool error saying why not. */
export async function printPage(chrome: () => ChromeLookup, html: string) {
  const found = chrome();
  if (found.kind === "not_found")
    return {
      error: {
        code: "chrome_not_found" as const,
        message:
          "Shukatsu prints PDFs with Google Chrome and could not find it. Install Chrome, or set SHUKATSU_CHROME.",
        looked: found.looked,
      },
    };
  const printed = await printPdf(found.path, html);
  if ("failed" in printed)
    return {
      error: { code: "render_failed" as const, message: "Chrome could not print the PDF.", detail: printed.failed },
    };
  return printed;
}
