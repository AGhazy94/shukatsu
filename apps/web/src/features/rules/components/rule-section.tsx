import type { RuleChange } from "@shukatsu/shared/domain";
import { type ReactNode, useEffect } from "react";
import { EditSection, useSectionEditor } from "@/components/layouts/edit-section";
import { SealMark } from "@/components/ui/seal-mark";
import type { RuleDoor } from "../api/rules";

/** A first draft's unanswered section starts as its form, so no value in it passes for the user's choice. */
export const useRuleEditor = (door: RuleDoor) => useSectionEditor<RuleChange[]>(door.write, isUnanswered(door));

export const isUnanswered = (door: RuleDoor) => door.draft !== null && !door.draft.answered;

/** A rules section on the stored rules, or on the first draft, where Save becomes Keep. */
export function RuleSection({
  door,
  editor,
  edit,
  ...section
}: {
  title: string;
  hint?: ReactNode;
  door: RuleDoor;
  editor: ReturnType<typeof useRuleEditor>;
  /** Seeds the draft from the rules in force when Edit is pressed. */
  onStart?: () => void;
  onSave?: () => void;
  view: ReactNode;
  edit?: ReactNode;
}) {
  const unanswered = isUnanswered(door);
  const open = Boolean(editor.editing && edit);
  const onOpen = door.draft?.onOpen;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `onOpen` is a new function each render; only `open` is news
  useEffect(() => onOpen?.(open), [open]);
  return (
    <EditSection
      {...section}
      id={door.draft?.id}
      editor={editor}
      edit={edit}
      verb={door.draft ? "Keep" : "Save"}
      onCancel={unanswered ? false : undefined}
      mark={
        unanswered && (
          <span className="text-seal text-sm font-semibold">
            <SealMark />
            To answer
          </span>
        )
      }
    />
  );
}
