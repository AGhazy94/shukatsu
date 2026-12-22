import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LocalPath } from "@shukatsu/shared/domain";
import { cvFileName, personStem } from "@shukatsu/shared/rules/cv";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import { printPage } from "@/flows/print";
import type { DataFolder } from "@/lib/data-folder";
import type { Database } from "@/lib/db/database";
import { refuseFailingTexts } from "@/lib/text-rules";
import { ref } from "@/modules/applications/applications.service";
import { letterHtml } from "@/modules/cv/letter-template";
import { type ChromeLookup, pageCount } from "@/modules/cv/render-pdf";
import { readProfile, readRules } from "@/modules/profile/profile.service";

/** make_letter: one application's cover letter as a PDF for an upload field; printing it again replaces the file. */
export async function makeLetter(
  db: Database,
  folder: DataFolder,
  chrome: () => ChromeLookup,
  { applicationId, text }: ToolInput<"make_letter">,
): Promise<ToolOutcome<"make_letter">> {
  const { application, rules, identity } = db.read((r) => ({
    application: ref(r, applicationId),
    rules: readRules(r),
    identity: readProfile(r).facts.identity,
  }));
  if (!application)
    return {
      error: { code: "not_found", message: "No application has this id.", what: "application", id: applicationId },
    };
  const writing = rules.state === "set" ? rules.rules.writing : null;
  if (writing?.coverLetters === "never")
    return {
      error: {
        code: "writing_not_allowed",
        message: "The user's rules.writing.coverLetters is never, so the AI may not write this letter.",
        field: "text",
        rule: "writing.coverLetters",
      },
    };
  const refused = refuseFailingTexts([{ field: "text", text, maxLetterWords: writing?.maxLetterWords }]);
  if (refused) return refused;
  const printed = await printPage(chrome, letterHtml(text));
  if ("error" in printed) return printed;
  const own = join(folder.letters, applicationId);
  mkdirSync(own, { recursive: true, mode: 0o700 });
  const name = cvFileName(personStem(identity), `Cover Letter ${application.company}`);
  const path = join(own, name);
  writeFileSync(path, printed.bytes, { mode: 0o600 });
  chmodSync(path, 0o600);
  return { result: { kind: "printed", path: path as LocalPath, name, pages: await pageCount(printed.bytes) } };
}
