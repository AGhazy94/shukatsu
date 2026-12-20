import type { DataFolderInfo } from "@shukatsu/shared";
import { useRef, useState } from "react";
import { Mono } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { type useExport, useImport } from "../api/data";
import { ExportButton, ExportStatus } from "./export-button";

export function ImportDialog({
  open,
  onClose,
  folder,
  exporter,
}: {
  open: boolean;
  onClose: () => void;
  folder: DataFolderInfo | undefined;
  exporter: ReturnType<typeof useExport>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const importer = useImport();
  const [problem, setProblem] = useState<string | null>(null);

  function close() {
    setProblem(null);
    onClose();
  }

  async function replace(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    try {
      const outcome = await importer.mutateAsync(file);
      if (!outcome.ok) {
        setProblem(outcome.problem);
        return;
      }
      close();
      toast(`Imported ${file.name}`);
    } catch {
      setProblem(`${file.name} could not be imported. Try again.`);
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Dialog open={open} onClose={close} title="Import replaces your data">
      <div className="grid gap-2">
        <p>
          Everything in {folder ? <Mono>{folder.path}</Mono> : "your data folder"}
          {folder && (
            <>
              {" "}
              (<Mono>{folder.applications}</Mono> applications, <Mono>{folder.cvs}</Mono> CVs, your rules and answers)
            </>
          )}{" "}
          is replaced by the file you choose. Export first if you want to keep a copy.
        </p>
        <ExportStatus exporter={exporter} />
      </div>
      <input
        ref={input}
        type="file"
        accept=".db"
        aria-label="Export file to import"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => replace(event.target.files?.[0])}
      />
      {problem && <Alert tone="error">{problem}</Alert>}
      <DialogActions>
        <Button variant="text" onClick={close}>
          Cancel
        </Button>
        <ExportButton exporter={exporter} label="Export first" />
        <Button busy={importer.isPending} busyLabel="Importing…" onClick={() => input.current?.click()}>
          Choose a file and replace
        </Button>
      </DialogActions>
    </Dialog>
  );
}
