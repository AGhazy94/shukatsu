import { useEffect, useRef, useState } from "react";
import { Label, Mono, Note, PageHead, Sheet } from "@/components/layouts/page";
import { Skeleton } from "@/components/ui/skeleton";
import { useDataFolder } from "@/lib/queries";
import { cn } from "@/utils/cn";
import type { CvRead } from "../api/cv";
import { AddCv } from "./add-cv";
import { ConfirmSections } from "./confirm-sections";
import { SetupAi } from "./setup-ai";

const STEPS = ["Add your CV", "Confirm what we read", "Set up your AI"];

/** Where onboarding is; the read CV lives only in this page, so a reload starts again from step one. */
type Stage = { step: "add" } | { step: "confirm"; read: CvRead; fileName: string } | { step: "setup" };

function Steps({ current }: { current: number }) {
  return (
    <ol className="lg:ml-margin text-muted-foreground mb-9 flex flex-wrap gap-x-7 gap-y-1 text-sm">
      {STEPS.map((step, index) => (
        <li
          key={step}
          aria-current={index === current ? "step" : undefined}
          className={cn(
            "flex items-baseline gap-2",
            index === current && "text-foreground font-semibold shadow-[inset_0_-2px_0_var(--foreground)]",
          )}
        >
          <span className="font-mono text-sm font-normal">0{index + 1}</span>
          {step}
        </li>
      ))}
    </ol>
  );
}

function DataFolder() {
  const folder = useDataFolder();
  return (
    <div className="grid gap-3">
      <div className="grid">
        <Label>Data folder</Label>
        {folder.data ? <Mono>{folder.data.path}</Mono> : <Skeleton className="w-40" />}
      </div>
      <Note>Your data stays on this computer. No account, no sign-in, nothing is uploaded.</Note>
    </div>
  );
}

export function OnboardingPage() {
  const [stage, setStage] = useState<Stage>({ step: "add" });
  const step = useRef(stage.step);
  // Each step is a new page to the user: it starts at the top, and focus moves to its title so it is announced.
  useEffect(() => {
    if (step.current === stage.step) return;
    step.current = stage.step;
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
  }, [stage.step]);

  if (stage.step === "confirm")
    return (
      <>
        <PageHead title="Confirm what we read">
          <p>
            From <Mono>{stage.fileName}</Mono>. Check one section at a time. Nothing is saved to your profile until you
            confirm it.
          </p>
        </PageHead>
        <Steps current={1} />
        <Sheet>
          <ConfirmSections read={stage.read} onNext={() => setStage({ step: "setup" })} />
        </Sheet>
      </>
    );

  if (stage.step === "setup")
    return (
      <>
        <PageHead title="Set up your AI">
          <p>
            Shukatsu has no AI of its own. Connect the one you already use. It searches and applies inside your rules,
            and writes down here what it did.
          </p>
        </PageHead>
        <Steps current={2} />
        <Sheet>
          <SetupAi />
        </Sheet>
      </>
    );

  return (
    <>
      <PageHead title="Start from your CV">
        <p>
          Shukatsu reads it on this computer and fills in your profile, so your AI only has to ask about what is
          missing.
        </p>
      </PageHead>
      <Steps current={0} />
      <Sheet>
        <AddCv onRead={(read, fileName) => setStage({ step: "confirm", read, fileName })} />
        <DataFolder />
      </Sheet>
    </>
  );
}
