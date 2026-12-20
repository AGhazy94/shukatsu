import type { DataFolderInfo } from "@shukatsu/shared";
import { type ReactNode, useState } from "react";
import { Item, List, Mono, Note, Section } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fileSize, plural } from "@/lib/format";
import { useDataFolder } from "@/lib/queries";
import { useExport, useShowFolder } from "../api/data";
import { DeleteEverythingDialog } from "./delete-dialog";
import { ExportButton, ExportStatus } from "./export-button";
import { ImportDialog } from "./import-dialog";

function Action({
  title,
  text,
  action,
  children,
}: {
  title: string;
  text: string;
  action: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Item roomy>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-[1_1_12rem]">
          <b className="font-semibold">{title}</b>
          <div className="text-muted-foreground text-sm">{text}</div>
          {children}
        </div>
        {action}
      </div>
    </Item>
  );
}

export function counts(folder: DataFolderInfo) {
  return `${plural(folder.applications, "application")}, ${plural(folder.postings, "posting snapshot")}, ${plural(folder.cvs, "CV")}, ${plural(folder.resumes, "uploaded CV file")}`;
}

export function DataSection() {
  const folder = useDataFolder();
  const show = useShowFolder();
  const exporter = useExport();
  const [dialog, setDialog] = useState<"import" | "delete" | null>(null);

  return (
    <Section title="Your data">
      <List className="border-t-0">
        <Item roomy>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="min-w-0 flex-[1_1_12rem]">
              {folder.data ? (
                <>
                  <div className="font-mono text-sm wrap-anywhere">{folder.data.path}</div>
                  <div className="text-muted-foreground text-sm">
                    <Mono>{fileSize(folder.data.bytes)}</Mono> · {counts(folder.data)}
                  </div>
                </>
              ) : folder.isError ? (
                <Alert tone="error">The data folder could not be read. Reload the page to try again.</Alert>
              ) : (
                <>
                  <Skeleton className="w-32" />
                  <Skeleton className="w-72" />
                </>
              )}
            </div>
            <Button variant="secondary" busy={show.isPending} busyLabel="Opening…" onClick={() => show.mutate()}>
              Show folder
            </Button>
          </div>
          {(show.data === false || show.isError) && (
            <Alert tone="error">The folder could not be opened from here. Open it yourself at the path above.</Alert>
          )}
          <Note>Everything stays on this computer. Only your account on this computer can read the folder.</Note>
        </Item>
        <Action
          title="Export"
          text="One file with your profile, rules, answers and applications, plus your CVs, résumé files and saved postings."
          action={<ExportButton exporter={exporter} />}
        >
          <ExportStatus exporter={exporter} />
        </Action>
        <Action
          title="Import"
          text="Replaces everything here with the contents of an export file."
          action={
            <Button variant="secondary" onClick={() => setDialog("import")}>
              Import a file
            </Button>
          }
        />
        <Action
          title="Delete everything"
          text="Removes your profile, every application, CV and posting from this computer. This cannot be undone."
          action={
            <Button variant="seal-text" onClick={() => setDialog("delete")}>
              Delete everything
            </Button>
          }
        />
      </List>
      <ImportDialog
        open={dialog === "import"}
        onClose={() => setDialog(null)}
        folder={folder.data}
        exporter={exporter}
      />
      <DeleteEverythingDialog open={dialog === "delete"} onClose={() => setDialog(null)} folder={folder.data} />
    </Section>
  );
}
