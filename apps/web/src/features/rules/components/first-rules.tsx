import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { List, Note, Section } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CopyField } from "@/components/ui/copy-field";
import { toast } from "@/components/ui/toast";
import { queryKeys } from "@/lib/queries";
import { moveToTitle } from "@/utils/move-to-title";
import { everySection, FIRST_SECTIONS, type FirstSection, useRulesDraft } from "../api/first-rules";
import { type RuleDoor, useSaveRules } from "../api/rules";
import {
  ApplyModeSection,
  AvoidSection,
  EmploymentSection,
  LanguagesSection,
  OtherRoleSection,
  PaySection,
  PlacesSection,
  StackSection,
  TitlesSection,
  WritingSection,
  YearsSection,
} from "./rule-sections";

const COMPONENTS = {
  titles: TitlesSection,
  employment: EmploymentSection,
  years: YearsSection,
  otherRole: OtherRoleSection,
  stack: StackSection,
  languages: LanguagesSection,
  places: PlacesSection,
  pay: PaySection,
  avoid: AvoidSection,
  applyMode: ApplyModeSection,
  writing: WritingSection,
} as const satisfies Record<FirstSection, unknown>;

const anchor = (key: FirstSection) => `rules-${key}`;

/** Moves to a section and into its first control, as a link in an error summary does. */
function goToSection(key: FirstSection) {
  const section = document.getElementById(anchor(key));
  section?.scrollIntoView({ block: "start" });
  section?.querySelector<HTMLElement>("input, select, textarea, button")?.focus({ preventScroll: true });
}

function Links({ label, keys }: { label: string; keys: readonly FirstSection[] }) {
  if (!keys.length) return null;
  return (
    <div className="grid gap-1">
      <p className="font-semibold">{label}</p>
      <ul aria-label={label} className="flex flex-wrap gap-x-3">
        {FIRST_SECTIONS.filter(({ key }) => keys.includes(key)).map(({ key, title }) => (
          <li key={key}>
            <Button variant="text" className="-ml-2" onClick={() => goToSection(key)}>
              {title}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Rules set in the app before any exist: sections fill a draft, and one save stores them all as version 1. */
export function FirstRules() {
  const { draft, keep, clear } = useRulesDraft();
  const save = useSaveRules({ kind: "none" });
  const queryClient = useQueryClient();
  const stored = () => queryClient.getQueryData<{ state: string }>(queryKeys.rules)?.state === "set";
  const [open, setOpen] = useState<readonly FirstSection[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const left = FIRST_SECTIONS.filter(({ key, asks }) => asks && !draft.answered.includes(key)).map(({ key }) => key);
  const unkept = open.filter((key) => !left.includes(key));
  const untouched = FIRST_SECTIONS.filter(({ key, asks }) => !asks && !draft.answered.includes(key));

  const door = (key: FirstSection, asks: boolean): RuleDoor => ({
    write: async (changes) => {
      const refused = keep(key, changes);
      return refused
        ? { ok: false, problem: refused }
        : { ok: true, said: "Kept. Nothing is stored until you save your rules at the end of the page." };
    },
    draft: {
      id: anchor(key),
      answered: !asks || draft.answered.includes(key),
      onOpen: (isOpen) => setOpen((keys) => [...keys.filter((k) => k !== key), ...(isOpen ? [key] : [])]),
    },
  });

  async function saveAll() {
    setProblem(null);
    setBusy(true);
    try {
      const outcome = await save(everySection(draft.rules));
      if (outcome.ok) {
        clear();
        toast("Your rules are saved.");
        requestAnimationFrame(moveToTitle);
      } else {
        setProblem(outcome.problem);
        // The page then shows those rules instead of this form, so the reason has to outlive it.
        if (stored()) toast("Your rules were already set somewhere else, perhaps in a chat with your AI.");
      }
    } catch {
      setProblem("Your rules could not be saved. Check that Shukatsu is still running, then try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="grid gap-3">
        <p className="max-w-[38em]">
          Answer the sections marked “To answer”, then save them all once at the end of the page. Or let your AI ask you
          in a chat. Say this to it:
        </p>
        <CopyField label="Say this to your AI" value="Set up my Shukatsu rules with me" />
      </div>
      {FIRST_SECTIONS.map(({ key, asks }) => {
        const Component = COMPONENTS[key];
        return <Component key={key} rules={draft.rules} door={door(key, asks)} />;
      })}
      <Section title="Save">
        <div role="status" className="grid gap-4">
          <Links label="Still to answer" keys={left} />
          <Links label="Still open, keep or cancel your changes" keys={unkept} />
          {left.length + unkept.length === 0 && <p>Every question is answered.</p>}
        </div>
        {untouched.length > 0 && (
          <div className="grid gap-1">
            <p>You changed nothing in these, so they are saved as the page shows them:</p>
            <List className="border-t-0">
              <Note className="py-2">{untouched.map(({ title }) => title).join(", ")}</Note>
            </List>
          </div>
        )}
        {problem && (
          <Alert tone="error" focusOnMount>
            {problem}
          </Alert>
        )}
        <div>
          <Button onClick={saveAll} busy={busy} busyLabel="Saving" disabled={left.length + unkept.length > 0}>
            Save my rules
          </Button>
        </div>
      </Section>
    </>
  );
}
