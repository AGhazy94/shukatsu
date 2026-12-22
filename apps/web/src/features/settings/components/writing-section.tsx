import { WRITING_PERMISSIONS, type Writing, type WritingPermission, WritingSchema } from "@shukatsu/shared/domain";
import { type FormEvent, useState } from "react";
import { Note, Section } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Choice } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Link } from "@/components/ui/link";
import { Skeleton } from "@/components/ui/skeleton";
import { paths } from "@/config/paths";
import { useRules } from "@/lib/queries";
import { useSaveWriting } from "../api/data";

const LABELS: Record<WritingPermission, string> = {
  never: "Never",
  ask_each_time: "Ask each time",
  always: "Always",
};

const FIELDS = [
  {
    field: "coverLetters",
    legend: "Cover letters",
    hint: "May your AI write a cover letter when a form asks for one?",
  },
  { field: "essayAnswers", legend: "Essay answers", hint: "Longer answers such as “Why this company?”" },
] as const;

function Permission({
  field,
  legend,
  hint,
  value,
  disabled,
  onChange,
}: {
  field: (typeof FIELDS)[number]["field"];
  legend: string;
  hint: string;
  value: WritingPermission;
  disabled: boolean;
  onChange: (value: WritingPermission) => void;
}) {
  return (
    <fieldset className="grid gap-1" disabled={disabled}>
      <legend className="mb-1 font-semibold">{legend}</legend>
      <p className="text-muted-foreground text-sm">{hint}</p>
      <div className="flex flex-wrap gap-x-7">
        {WRITING_PERMISSIONS.map((permission) => (
          <Choice
            key={permission}
            name={field}
            value={permission}
            checked={value === permission}
            onChange={() => onChange(permission)}
            label={
              permission === "ask_each_time" ? (
                <>
                  {LABELS[permission]} <span className="text-muted-foreground font-normal">(default)</span>
                </>
              ) : (
                LABELS[permission]
              )
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

const LETTER_WORDS = WritingSchema.shape.maxLetterWords;

/** The longest cover letter the AI may write; Shukatsu's own 99-word limit still wins when it is lower. */
function LetterWords({
  value,
  disabled,
  onSave,
}: {
  value: number;
  disabled: boolean;
  onSave: (words: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const words = LETTER_WORDS.safeParse(Number(draft.trim()));
    if (!draft.trim() || !words.success) return setError("Enter a whole number from 50 to 500.");
    if (words.data !== value) onSave(words.data);
  }

  return (
    <form noValidate onSubmit={submit} className="grid justify-items-start gap-3">
      <div className="w-full max-w-[22rem]">
        <Field
          label="Longest cover letter, in words"
          name="max-letter-words"
          inputMode="numeric"
          value={draft}
          disabled={disabled}
          hint="Your AI keeps every letter to this many words or fewer, and under 100 in any case."
          error={error ?? undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
        />
      </div>
      <Button type="submit" variant="secondary" disabled={disabled}>
        Save limit
      </Button>
    </form>
  );
}

export function WritingSection() {
  const rules = useRules();
  const save = useSaveWriting();
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);

  const set = rules.data?.state === "set" ? rules.data : null;
  const writing: Pick<Writing, "coverLetters" | "essayAnswers"> = set?.rules.writing ?? {
    coverLetters: "ask_each_time",
    essayAnswers: "ask_each_time",
  };

  async function change(writingChange: Partial<Writing>) {
    if (!set) return;
    setProblem(null);
    setSaved(null);
    try {
      const outcome = await save.mutateAsync({
        version: set.version,
        writing: { ...set.rules.writing, ...writingChange },
      });
      if ("error" in outcome) setProblem(outcome.error.message);
      else setSaved(outcome.result.version);
    } catch {
      setProblem("The change could not be saved. Try again.");
    }
  }

  return (
    <Section title="Writing">
      {rules.isPending ? (
        <div className="grid">
          <Skeleton className="w-28" />
          <Skeleton className="w-[60%]" />
        </div>
      ) : rules.isError ? (
        <Alert tone="error">Your writing rules could not be loaded. Reload the page to try again.</Alert>
      ) : (
        <>
          {FIELDS.map(({ field, legend, hint }) => (
            <Permission
              key={field}
              field={field}
              legend={legend}
              hint={hint}
              value={writing[field]}
              disabled={!set || save.isPending}
              onChange={(value) => change({ [field]: value })}
            />
          ))}
          {set && (
            <LetterWords
              key={set.version}
              value={set.rules.writing.maxLetterWords}
              disabled={save.isPending}
              onSave={(maxLetterWords) => change({ maxLetterWords })}
            />
          )}
          {problem && <Alert tone="error">{problem}</Alert>}
          {/* One reserved line: the setup note before rules exist, then where a change was saved. */}
          <div className="min-h-6 text-sm">
            {!set && (
              <span className="text-muted-foreground">
                Set these first on the <Link to={paths.rules.path}>Rules</Link> page, or in a chat with your AI.
              </span>
            )}
            <span role="status">
              {saved !== null && <span className="animate-fade-in">Saved as rules version {saved}.</span>}
            </span>
          </div>
        </>
      )}
      <Note>Forms that ban AI-written answers are always left to you, whatever you choose here.</Note>
    </Section>
  );
}
