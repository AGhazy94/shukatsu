import type { ResumeFile } from "@shukatsu/shared/domain";
import { linksThatPick } from "@shukatsu/shared/rules/resume";
import { Label, List, Mono, Note, Section } from "@/components/layouts/page";
import { Bdi } from "@/components/ui/bdi";
import { Chips } from "@/components/ui/chips";
import { SealMark } from "@/components/ui/seal-mark";

function FileRow({ file, files }: { file: ResumeFile; files: ResumeFile[] }) {
  const { picks, taken } = linksThatPick(file, files);
  const neverSent = picks.length === 0 && !file.isDefault;
  return (
    <article aria-label={file.label} className="grid grid-cols-1 gap-3 py-6">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="min-w-0 font-semibold wrap-anywhere">
            <Bdi>{file.label}</Bdi>
          </h3>
          {file.isDefault && (
            <span className="text-sm font-semibold">
              Default, {picks.length > 0 ? "also sent" : "sent"} when no title matches
            </span>
          )}
          {neverSent && (
            <span className="text-seal text-sm font-semibold">
              <SealMark />
              Never sent
            </span>
          )}
        </div>
        <p className="text-muted-foreground">
          <Mono>
            <Bdi>{file.originalName}</Bdi>
          </Mono>
        </p>
      </div>
      {picks.length > 0 && (
        <div className="grid gap-2">
          <Label>Sent when the job title says</Label>
          <Chips label="Sent when the job title says" values={picks} empty="" />
        </div>
      )}
      {taken.map(({ words, by }) => (
        <Note key={words}>
          “<Bdi>{words}</Bdi>” jobs get the résumé “<Bdi>{by.label}</Bdi>” instead, because it was added later.
        </Note>
      ))}
      {neverSent && taken.length === 0 && <Note>No title words are linked to it, and it is not the default.</Note>}
    </article>
  );
}

/** The uploaded résumés and the job titles each one goes out for, decided by the rule the round uses. */
export function ResumeFiles({ files }: { files: ResumeFile[] }) {
  return (
    <Section title="Résumé files" count={files.length}>
      <List className="border-t-0">
        {files.map((file) => (
          <FileRow key={file.id} file={file} files={files} />
        ))}
      </List>
      <div className="grid gap-3">
        {!files.some((file) => file.isDefault) && (
          <p className="max-w-measure">
            <SealMark />
            No résumé is the default, so a job whose title matches none of your CVs gets no résumé.
          </p>
        )}
        <Note>
          If a title has words from two CVs, the longest match wins, then the one that comes first in the title.
        </Note>
        <Note>
          To change which titles a résumé is sent for, tell your AI, for example “Send my AI résumé for LLM jobs too”.
        </Note>
      </div>
    </Section>
  );
}
