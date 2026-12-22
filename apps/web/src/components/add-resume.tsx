import { useState } from "react";
import { Mono } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { ChipInput } from "@/components/ui/chip-input";
import { FileButton, PDF } from "@/components/ui/file-button";
import { useUploadCv } from "@/lib/cv-upload";

type Problem = { at: "file" | "titles" | "upload"; text: string };

/** One more CV with the job titles it is for; the first CV stays the default. */
export function AddResume({ onAdded }: { onAdded?: (fileName: string, titles: string[]) => void }) {
  const upload = useUploadCv();
  const [file, setFile] = useState<File | null>(null);
  const [titles, setTitles] = useState<string[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const at = (place: Problem["at"]) => (problem?.at === place ? problem.text : null);

  async function add() {
    setAdded(null);
    if (!file) return setProblem({ at: "file", text: "Choose the PDF first." });
    if (!titles.length)
      return setProblem({
        at: "titles",
        text: "Add at least one job title, so your AI knows when to send it.",
      });
    setProblem(null);
    try {
      const outcome = await upload.mutateAsync({ file, titles });
      if (!outcome.ok) return setProblem({ at: "upload", text: outcome.problem });
      onAdded?.(outcome.fileName, titles);
      setAdded(outcome.fileName);
      setFile(null);
      setTitles([]);
    } catch {
      setProblem({
        at: "upload",
        text: `${file.name} could not be sent to Shukatsu. Check that Shukatsu is still running, then try again.`,
      });
    }
  }

  return (
    <form
      noValidate
      className="grid max-w-[36em] grid-cols-1 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <FileButton
            variant="secondary"
            accept={PDF}
            disabled={upload.isPending}
            onPick={(picked) => {
              setFile(picked);
              setProblem(null);
              setAdded(null);
            }}
          >
            Choose a PDF
          </FileButton>
          <span role="status" className={file ? "min-w-0 wrap-anywhere" : "text-muted-foreground"}>
            {file ? (
              <Mono>
                <Bdi>{file.name}</Bdi>
              </Mono>
            ) : (
              "No file chosen"
            )}
          </span>
        </div>
        {at("file") && (
          <p role="alert" className="text-destructive text-sm">
            {at("file")}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <ChipInput
          label="Job titles this CV is for"
          values={titles}
          onChange={(values) => {
            setTitles(values);
            setProblem(null);
          }}
          max={20}
          maxLength={60}
          placeholder="AI Engineer, then Enter"
          hint="A word from a title is enough, like AI or Full Stack."
        />
        {at("titles") && (
          <p role="alert" className="text-destructive text-sm">
            {at("titles")}
          </p>
        )}
      </div>
      {at("upload") && (
        <Alert tone="error" focusOnMount>
          {at("upload")}
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" variant="secondary" busy={upload.isPending} busyLabel="Reading">
          Add this CV
        </Button>
        <span role="status" className="text-sm">
          {added && (
            <span className="animate-fade-in">
              Added <Mono>{added}</Mono>.
            </span>
          )}
        </span>
      </div>
    </form>
  );
}
