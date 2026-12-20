import type { Stage } from "@shukatsu/shared/domain";
import { Badge } from "@/components/ui/badge";
import { SealMark } from "@/components/ui/seal-mark";

export const STAGE_LABELS: Record<Stage, string> = {
  saved: "Saved",
  submitting: "Submitted, unconfirmed",
  applied: "Applied",
  assessment: "Assessment",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

/** A stage as a square tag; "submitted, unconfirmed" needs the user, so it is said in seal words instead. */
export function StageTag({ stage }: { stage: Stage }) {
  if (stage === "submitting")
    return (
      <span className="text-seal text-sm font-semibold whitespace-nowrap">
        <SealMark />
        {STAGE_LABELS[stage]}
      </span>
    );
  return <Badge tone={stage}>{STAGE_LABELS[stage]}</Badge>;
}
