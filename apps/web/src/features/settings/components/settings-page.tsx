import { Mono, PageHead, Sheet } from "@/components/layouts/page";
import { reportProblemUrl } from "@/config/app";
import { useStatus } from "@/lib/queries";
import { AppearanceSection } from "./appearance-section";
import { DataSection } from "./data-section";
import { WritingSection } from "./writing-section";

export function SettingsPage() {
  const status = useStatus();
  return (
    <>
      <PageHead title="Settings" />
      <Sheet>
        <DataSection />
        <WritingSection />
        <AppearanceSection />
        <p className="text-muted-foreground text-sm">
          Shukatsu {status.data && <Mono>{status.data.version}</Mono>} · sends no usage data ·{" "}
          <a
            href={reportProblemUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="text-foreground underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
          >
            Report a problem on GitHub
          </a>
        </p>
      </Sheet>
    </>
  );
}
