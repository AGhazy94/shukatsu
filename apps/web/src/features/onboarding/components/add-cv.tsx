import { type DragEvent, useState } from "react";
import { Mono } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FileButton, PDF } from "@/components/ui/file-button";
import { LoadingBlock } from "@/components/ui/skeleton";
import { type CvRead, useUploadCv } from "@/lib/cv-upload";
import { cn } from "@/utils/cn";

/** Step one: a PDF picked or dropped is read on this computer; a problem shows above the drop zone. */
export function AddCv({ onRead, onSkip }: { onRead: (read: CvRead, fileName: string) => void; onSkip: () => void }) {
  const read = useUploadCv();
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  async function take(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    try {
      const outcome = await read.mutateAsync({ file });
      if (outcome.ok) onRead(outcome.read, outcome.fileName);
      else setProblem(outcome.problem);
    } catch {
      setProblem(`${file.name} could not be sent to Shukatsu. Check that Shukatsu is still running, then try again.`);
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer.files[0]);
  }

  if (read.isPending)
    return (
      <div className="grid gap-3">
        <p>
          Reading <Mono>{read.variables?.file.name}</Mono> on this computer.
        </p>
        <LoadingBlock label="Reading your CV" rows={3} />
      </div>
    );

  return (
    <div className="grid gap-9">
      {problem && (
        <Alert tone="error" focusOnMount>
          <p className="font-semibold">This CV could not be read.</p>
          <p>{problem} Or skip this step and let your AI interview you.</p>
        </Alert>
      )}
      <section
        aria-labelledby="drop-cv"
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          "rounded-control border-rule-strong duration-fast ease-standard grid justify-items-start gap-3 border border-dashed px-5 py-9 transition-colors",
          over && "border-foreground bg-muted",
        )}
      >
        <h2 id="drop-cv" className="text-2xl leading-8 font-semibold">
          Drop your CV here
        </h2>
        <p className="text-muted-foreground">One PDF. It is copied into your data folder and read locally.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <FileButton accept={PDF} onPick={take}>
            Choose a PDF
          </FileButton>
          <Button variant="text" className="-ml-2" onClick={onSkip}>
            I have no CV, skip
          </Button>
        </div>
      </section>
    </div>
  );
}
