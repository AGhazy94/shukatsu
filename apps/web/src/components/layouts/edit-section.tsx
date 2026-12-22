import { type ReactNode, useState } from "react";
import { Section } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useFocusOnSwap } from "@/utils/focus-on-swap";

/** `said` is the line shown under the section after a save; null when there was nothing to save. */
export type SaveOutcome = { ok: true; said: string | null } | { ok: false; problem: string };

/** Edit state of one section: one draft, one save, and what the last save said. */
export function useSectionEditor<Change>(save: (change: Change) => Promise<SaveOutcome>, startsOpen = false) {
  const [editing, setEditing] = useState(startsOpen);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  async function commit(change: Change) {
    setProblem(null);
    setSaid(null);
    setBusy(true);
    try {
      const outcome = await save(change);
      if (outcome.ok) {
        setSaid(outcome.said);
        setEditing(false);
      } else setProblem(outcome.problem);
    } catch {
      setProblem("The change could not be saved. Check that Shukatsu is still running, then try again.");
    } finally {
      setBusy(false);
    }
  }

  return {
    editing,
    busy,
    problem,
    said,
    commit,
    refuse: setProblem,
    start: () => {
      setProblem(null);
      setSaid(null);
      setEditing(true);
    },
    cancel: () => {
      setProblem(null);
      setEditing(false);
    },
  };
}

export type SectionEditor = Pick<
  ReturnType<typeof useSectionEditor>,
  "editing" | "busy" | "problem" | "said" | "start" | "cancel"
>;

/** A section with its view, or its draft with Save and Cancel; the Edit control hangs in the margin. */
export function EditSection({
  id,
  title,
  hint,
  mark,
  editor,
  verb = "Save",
  onStart,
  onSave,
  onCancel,
  view,
  edit,
}: {
  id?: string;
  title: string;
  hint?: ReactNode;
  /** What the section still needs from the user, beside its name. */
  mark?: ReactNode;
  editor: SectionEditor;
  verb?: "Save" | "Keep";
  /** Seeds the draft from what is saved when Edit is pressed. */
  onStart?: () => void;
  onSave?: () => void;
  /** Left out where the form has no view to go back to. */
  onCancel?: (() => void) | false;
  view: ReactNode;
  edit?: ReactNode;
}) {
  const editing = Boolean(editor.editing && edit);
  const box = useFocusOnSwap<HTMLElement>(editing);
  const name = title.toLowerCase();
  return (
    <Section
      ref={box}
      id={id}
      title={title}
      hint={hint}
      aside={
        <>
          {mark}
          {edit && !editing && (
            <Button
              variant="text"
              className="-mx-2"
              aria-label={`Edit ${name}`}
              onClick={() => {
                onStart?.();
                editor.start();
              }}
            >
              Edit
            </Button>
          )}
        </>
      }
    >
      {editing ? (
        <form
          noValidate
          className="grid grid-cols-1 gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            onSave?.();
            requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
          }}
        >
          {edit}
          {editor.problem && (
            <Alert tone="error" focusOnMount>
              {editor.problem}
            </Alert>
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              variant={verb === "Keep" ? "secondary" : "primary"}
              busy={editor.busy}
              busyLabel="Saving"
            >
              {verb} {name}
            </Button>
            {onCancel !== false && (
              <Button
                variant="text"
                disabled={editor.busy}
                onClick={() => {
                  onCancel?.();
                  editor.cancel();
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
      ) : (
        <>
          {view}
          <div className="min-h-6 text-sm" role="status">
            {editor.problem && <span className="text-destructive">{editor.problem}</span>}
            {editor.said !== null && <span className="animate-fade-in">{editor.said}</span>}
          </div>
        </>
      )}
    </Section>
  );
}
