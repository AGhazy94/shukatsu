import { Mono } from "@/components/layouts/page";
import { Button } from "@/components/ui/button";
import type { useExport } from "../api/data";

type Exporter = ReturnType<typeof useExport>;

export function ExportButton({ exporter, label = "Export to a file" }: { exporter: Exporter; label?: string }) {
  return (
    <Button variant="secondary" busy={exporter.isPending} busyLabel="Exporting…" onClick={() => exporter.mutate()}>
      {label}
    </Button>
  );
}

/** Where the file went, faded in where the line sits; the region is always there so it is announced. */
export function ExportStatus({ exporter }: { exporter: Exporter }) {
  return (
    <div role="status" className="text-sm">
      {exporter.isSuccess && (
        <span className="animate-fade-in">
          Saved <Mono>{exporter.data}</Mono> to Downloads.
        </span>
      )}
      {exporter.isError && <span className="text-destructive">The export failed. Try again.</span>}
    </div>
  );
}
