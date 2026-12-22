import type { CvVariant, Identity, WorkHistory } from "@shukatsu/shared/domain";
import { type FactSource, factSource } from "@shukatsu/shared/rules/cv";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { AddResume } from "@/components/add-resume";
import { Label, List, Mono, Note, PageHead, Section, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { SealMark } from "@/components/ui/seal-mark";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { plural, shortDate, stamp } from "@/lib/format";
import { cn } from "@/utils/cn";
import { type CvsView, useApproveCv, useCvPdf, useCvs } from "../api/cvs";
import { ResumeFiles } from "./resume-files";

const LANGUAGES = { en: "English", ar: "Arabic" } as const;

const SECTIONS: Record<FactSource["section"] | "identity", string> = {
  identity: "Profile · about you",
  jobs: "Profile · work history",
  projects: "Profile · projects",
  education: "Profile · education",
  achievements: "Profile · awards and certificates",
};

type Printed = {
  key: string;
  section: keyof typeof SECTIONS;
  entry: string;
  /** What the CV prints. */
  text: string;
  /** The profile's own words, shown when the AI reworded them. */
  saved: string | null;
  gone: boolean;
};

const answered = (fact: Identity["headline"]) => (fact.state === "answered" ? fact.value : "");

/** Every line the CV prints that comes from the profile, in print order, with where it sits there. */
function printed(cv: CvVariant, history: WorkHistory, identity: Identity): Printed[] {
  const own = (
    key: string,
    entry: string,
    wording: CvVariant["selection"]["headline"],
    saved: string,
  ): Printed | null => {
    const text = wording.kind === "reworded" ? wording.text : saved;
    if (!text) return null;
    return { key, section: "identity", entry, text, saved: wording.kind === "reworded" ? saved : null, gone: false };
  };
  const facts = cv.selection.facts.map(({ factId, wording }, i): Printed => {
    const source = factSource(history, factId);
    if (!source)
      return {
        key: `${factId}-${i}`,
        section: "jobs",
        entry: "No longer in your profile",
        text: wording.kind === "reworded" ? wording.text : "",
        saved: null,
        gone: true,
      };
    const reworded = wording.kind === "reworded";
    return {
      key: `${factId}-${i}`,
      section: source.section,
      entry: source.entry,
      text: reworded ? wording.text : source.saved,
      saved: reworded ? source.saved : null,
      gone: false,
    };
  });
  return [
    own("headline", "Headline", cv.selection.headline, answered(identity.headline)),
    own("summary", "Summary", cv.selection.summary, answered(identity.summary)),
    ...facts,
  ].filter((line): line is Printed => line !== null);
}

function Facts({ cv, history, identity }: { cv: CvVariant } & Pick<CvsView, "history" | "identity">) {
  const lines = printed(cv, history, identity);
  return (
    <div className="grid gap-6">
      <ol className="grid gap-4">
        {lines.map((line) => (
          <li key={line.key} className="grid gap-1">
            <Label>{SECTIONS[line.section]}</Label>
            <p className={cn("font-semibold", line.gone && "text-seal")}>
              {line.gone && <SealMark />}
              <Bdi>{line.entry}</Bdi>
            </p>
            {line.text ? (
              <p className="max-w-measure">
                <Bdi>{line.text}</Bdi>
              </p>
            ) : (
              <p className="text-muted-foreground">The entry itself, with its dates.</p>
            )}
            {line.saved !== null && (
              <Note>
                Reworded by your AI. Your profile says: “<Bdi>{line.saved || "nothing"}</Bdi>”
              </Note>
            )}
          </li>
        ))}
      </ol>
      {cv.selection.skills.length > 0 && (
        <div className="grid gap-1">
          <Label>Profile · skills</Label>
          <p>
            <Bdi>{cv.selection.skills.join(", ")}</Bdi>
          </p>
        </div>
      )}
    </div>
  );
}

/** Fetched only while the dialog is open, so a closed preview holds no PDF in memory. */
function Pdf({ cv, onReady }: { cv: CvVariant; onReady: (ready: boolean) => void }) {
  const pdf = useCvPdf(cv.id);
  const fileName = cv.path.split(/[\\/]/).pop() ?? "CV.pdf";
  const ready = pdf.state === "ready";
  useEffect(() => onReady(ready), [ready, onReady]);
  return pdf.state === "loading" ? (
    <div role="status" aria-label="Loading the PDF" className="grid gap-3">
      <Skeleton className="h-[min(60vh,40rem)] w-full" />
    </div>
  ) : pdf.state === "gone" ? (
    <Alert tone="error">The PDF of this CV is no longer in your data folder. Ask your AI to make it again.</Alert>
  ) : pdf.state === "failed" ? (
    <Alert tone="error">The PDF could not be loaded. Check that Shukatsu is still running, then try again.</Alert>
  ) : (
    <div className="grid gap-3">
      <iframe
        title={`PDF of the CV for ${cv.targetTitle}`}
        src={`${pdf.url}#navpanes=0&view=FitH`}
        className="border-border bg-sunk h-[min(60vh,40rem)] w-full border"
      />
      <Note>
        Not showing?{" "}
        <a
          href={pdf.url}
          download={fileName}
          className="text-primary font-medium underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
        >
          Download <Mono>{fileName}</Mono>
        </a>
      </Note>
    </div>
  );
}

function Preview({ cv, open, onClose, onApprove, approving }: PreviewProps) {
  const [ready, setReady] = useState(false);
  return (
    <Dialog open={open} onClose={onClose} title={`Preview · ${cv.targetTitle}`} wide>
      {open && <Pdf cv={cv} onReady={setReady} />}
      <DialogActions>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
        {cv.review.state === "draft" && (
          <Button onClick={onApprove} busy={approving} busyLabel="Approving…" disabled={!ready}>
            Approve
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

type PreviewProps = {
  cv: CvVariant;
  open: boolean;
  onClose: () => void;
  onApprove: () => void;
  approving: boolean;
};

function CvRow({ cv, view, focused }: { cv: CvVariant; view: CvsView; focused: boolean }) {
  const approve = useApproveCv();
  const [previewing, setPreviewing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  const draft = cv.review.state === "draft";

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "start" });
  }, [focused]);

  async function run() {
    setProblem(null);
    try {
      if (!(await approve.mutateAsync(cv.id))) setProblem("This CV is no longer there. Reload the page.");
      setPreviewing(false);
    } catch {
      setProblem("The approval could not be saved. Check that Shukatsu is still running, then try again.");
    }
  }

  return (
    <article ref={ref} aria-label={cv.targetTitle} className="grid scroll-mt-24 gap-3 py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">
          <Bdi>{cv.targetTitle}</Bdi>
        </h3>
        {draft ? (
          <span className="text-seal text-sm font-semibold">
            <SealMark />
            Draft, waiting for your review
          </span>
        ) : (
          <span className="text-muted-foreground animate-fade-in text-sm">Approved</span>
        )}
      </div>
      <p className="text-muted-foreground text-sm">
        {cv.review.state === "approved" ? (
          <>
            Approved by you on <Mono>{shortDate(cv.review.at)}</Mono> · your AI can now send it with applications
          </>
        ) : (
          <>
            Made by your AI on <Mono>{stamp(cv.createdAt)}</Mono> · not sent to anyone until you approve it
          </>
        )}{" "}
        · {LANGUAGES[cv.language]}
      </p>
      <Disclosure
        defaultOpen={focused}
        summary={`Prints ${plural(cv.selection.facts.length, "fact")} from your profile`}
      >
        <Facts cv={cv} history={view.history} identity={view.identity} />
      </Disclosure>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => setPreviewing(true)}>
          Preview
        </Button>
        {draft && (
          <Button onClick={run} busy={approve.isPending} busyLabel="Approving…">
            Approve
          </Button>
        )}
      </div>
      {draft && (
        <Note>Approve once every line is true and reads as you. Ask your AI to change anything that is not.</Note>
      )}
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
      <Preview
        cv={cv}
        open={previewing}
        onClose={() => setPreviewing(false)}
        onApprove={run}
        approving={approve.isPending}
      />
    </article>
  );
}

export function CvsPage() {
  const cvs = useCvs();
  const [params] = useSearchParams();
  const focusedId = params.get("cv");
  const drafts = cvs.data?.cvs.filter((cv) => cv.review.state === "draft").length ?? 0;

  return (
    <>
      <PageHead title="CVs">
        <p>
          The words in a job's title decide which CV goes with it: a résumé you uploaded, or a CV your AI built from
          your profile. A built CV is sent only after you approve it.
        </p>
      </PageHead>
      <Sheet>
        {cvs.isPending ? (
          <LoadingBlock label="Loading your CVs" rows={3} />
        ) : cvs.isError ? (
          <Alert tone="error">Your CVs could not be loaded. Reload the page to try again.</Alert>
        ) : cvs.data.files.length === 0 && cvs.data.cvs.length === 0 ? (
          <EmptyState title="No CVs yet">
            <p>
              Add your résumé below, or ask your AI to build a CV for one of your target titles. Each one appears here
              with the job titles it is sent for.
            </p>
          </EmptyState>
        ) : (
          <>
            {cvs.data.files.length > 0 && <ResumeFiles files={cvs.data.files} />}
            {cvs.data.cvs.length > 0 && (
              <Section
                title="Variants"
                count={cvs.data.cvs.length}
                aside={
                  drafts > 0 && (
                    <span className="text-seal text-sm font-semibold">
                      <SealMark />
                      {drafts} to review
                    </span>
                  )
                }
              >
                <List className="border-t-0">
                  {cvs.data.cvs.map((cv) => (
                    <CvRow key={cv.id} cv={cv} view={cvs.data} focused={cv.id === focusedId} />
                  ))}
                </List>
                <Note>
                  <b className="font-semibold">Default look.</b> Every CV uses one plain, one-column layout that
                  applicant tracking systems read. You can choose a different look later.
                </Note>
              </Section>
            )}
          </>
        )}
        {cvs.data && (
          <Section
            title="Add a résumé"
            hint={
              cvs.data.files.some((file) => file.isDefault)
                ? "It goes to jobs with these titles. Your default stays as it is."
                : "It goes to jobs with these titles, and to every other job, because you have no default yet."
            }
          >
            <AddResume />
          </Section>
        )}
      </Sheet>
    </>
  );
}
