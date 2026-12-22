import type { RuleChange, RulesVersion } from "@shukatsu/shared/domain";
import { type ReactNode, useState } from "react";
import { Section } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { useFocusOnSwap } from "@/utils/focus-on-swap";
import { useSaveRules } from "../api/rules";

/** Edit state shared by every rules section: one draft, one save that writes one new version. */
export function useRuleEditor(version: RulesVersion) {
  const save = useSaveRules();
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<RulesVersion | null>(null);

  async function commit(changes: RuleChange[]) {
    setProblem(null);
    setSaved(null);
    if (!changes.length) {
      setEditing(false);
      return;
    }
    try {
      const outcome = await save.mutateAsync({ base: version, changes });
      if (outcome.ok) {
        setSaved(outcome.version);
        setEditing(false);
      } else setProblem(outcome.problem);
    } catch {
      setProblem("The change could not be saved. Check that Shukatsu is still running, then try again.");
    }
  }

  return {
    editing,
    busy: save.isPending,
    problem,
    saved,
    commit,
    refuse: setProblem,
    start: () => {
      setProblem(null);
      setSaved(null);
      setEditing(true);
    },
    cancel: () => {
      setProblem(null);
      setEditing(false);
    },
  };
}

export type RuleEditor = ReturnType<typeof useRuleEditor>;

/** A rules section: the view, or the draft with Save and Cancel; the Edit control hangs in the margin. */
export function RuleSection({
  title,
  hint,
  editor,
  onStart,
  onSave,
  view,
  edit,
}: {
  title: string;
  hint?: ReactNode;
  editor?: RuleEditor;
  /** Seeds the draft from the rules in force when Edit is pressed. */
  onStart?: () => void;
  onSave?: () => void;
  view: ReactNode;
  edit?: ReactNode;
}) {
  const editing = editor?.editing && edit;
  const box = useFocusOnSwap<HTMLElement>(Boolean(editing));
  return (
    <Section
      ref={box}
      title={title}
      hint={hint}
      aside={
        editor &&
        edit &&
        !editor.editing && (
          <Button
            variant="text"
            className="-mx-2"
            aria-label={`Edit ${title.toLowerCase()}`}
            onClick={() => {
              onStart?.();
              editor.start();
            }}
          >
            Edit
          </Button>
        )
      }
    >
      {editing ? (
        <form
          noValidate
          className="grid gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            onSave?.();
          }}
        >
          {edit}
          {editor.problem && (
            <Alert tone="error" focusOnMount>
              {editor.problem}
            </Alert>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" busy={editor.busy} busyLabel="Saving">
              Save {title.toLowerCase()}
            </Button>
            <Button variant="text" onClick={editor.cancel} disabled={editor.busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        view
      )}
      {editor && !editing && (
        <div className="min-h-6 text-sm" role="status">
          {editor.problem && <span className="text-destructive">{editor.problem}</span>}
          {editor.saved !== null && <span className="animate-fade-in">Saved as rules version {editor.saved}.</span>}
        </div>
      )}
    </Section>
  );
}

/** Square outlined chips, read-only; right-to-left values keep their own direction. */
export function Chips({ values, label, empty }: { values: readonly string[]; label: string; empty: string }) {
  if (!values.length) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {values.map((value) => (
        <li key={value} className="rounded-control border-rule-strong border px-2.5 py-1.5 text-sm">
          <Bdi>{value}</Bdi>
        </li>
      ))}
    </ul>
  );
}
