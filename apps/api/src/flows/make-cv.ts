import { buildCv, cvFileName, personStem } from "@shukatsu/shared/rules/cv";
import type { ToolInput, ToolOutcome } from "@shukatsu/shared/tools";
import { printPage } from "@/flows/print";
import type { Database } from "@/lib/db/database";
import { refuseFailingTexts } from "@/lib/text-rules";
import { cvFiles, insertCvVariant, storeCv } from "@/modules/cv/cv.service";
import { cvHtml } from "@/modules/cv/cv-template";
import { type ChromeLookup, pageCount } from "@/modules/cv/render-pdf";
import { readProfile } from "@/modules/profile/profile.service";

/** make_cv: a draft PDF in `cvs/` from facts chosen by id, printed with the user's Chrome; only the app approves it. */
export async function makeCv(
  db: Database,
  cvs: string,
  chrome: () => ChromeLookup,
  input: ToolInput<"make_cv">,
): Promise<ToolOutcome<"make_cv">> {
  const { revision, facts } = db.read((r) => readProfile(r));
  const built = buildCv(facts, input);
  if (built.kind === "unknown_facts")
    return {
      error: {
        code: "unknown_facts",
        message:
          "These facts or skills are not in the profile, so the CV cannot print them. Add them to the profile first.",
        factIds: built.factIds,
        skills: built.skills,
      },
    };
  if (built.kind === "profile_gap")
    return {
      error: {
        code: "profile_gap",
        message: "A CV needs the name and email from the profile. Ask the user for them, then save_profile.",
        fields: built.fields,
      },
    };
  const refused = refuseFailingTexts(built.rewordings);
  if (refused) return refused;
  const printed = await printPage(chrome, cvHtml(built.document));
  if ("error" in printed) return printed;
  const name = cvFileName(personStem(facts.identity), input.targetTitle);
  const cv = db.write((w) => {
    const file = storeCv(cvs, name, printed.bytes, cvFiles(w));
    return insertCvVariant(w, cvs, { ...input, profileRevision: revision, file, now: db.now() });
  });
  return { result: { kind: "drafted", cv, pages: await pageCount(printed.bytes) } };
}
