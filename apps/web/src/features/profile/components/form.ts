import type { ProfileFacts, ProfileSection } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { useState } from "react";
import { useSectionEditor } from "@/components/layouts/edit-section";
import { rebase, same } from "../api/draft";
import type { Profile } from "../api/profile";
import { useSaveSection } from "../api/profile";

/** Problems by field: `email`, or `items.<row key>.years` inside a list. */
export type Errors = Record<string, string>;

/** How one form edits a profile section. `toValue` gets the whole saved section, so what the form does not show stays. */
export type FormShape<S extends ProfileSection, D> = {
  toForm: (saved: ProfileFacts[S]) => D;
  toValue: (form: D, saved: ProfileFacts[S]) => { value: ProfileFacts[S] } | { errors: Errors };
};

type SectionWrite = ToolInput<"save_profile">["sections"][number];

/** One form on one profile section. When the saved section changes underneath, untouched fields follow it. */
export function useProfileForm<S extends ProfileSection, D extends object>(
  profile: Profile,
  section: S,
  { toForm, toValue }: FormShape<S, D>,
) {
  const save = useSaveSection(section, profile.revision);
  const editor = useSectionEditor(save);
  const value = (profile.facts as ProfileFacts)[section];
  const saved = toForm(value);
  const [form, setForm] = useState({ seed: saved, draft: saved });
  const [errors, setErrors] = useState<Errors>({});
  if (!same(form.seed, saved)) setForm({ seed: saved, draft: rebase(form.seed, form.draft, saved) });

  return {
    draft: form.draft,
    errors,
    change(patch: Partial<D>) {
      setForm((now) => ({ ...now, draft: { ...now.draft, ...patch } }));
      const fields = Object.keys(patch);
      setErrors((now) =>
        Object.fromEntries(Object.entries(now).filter(([at]) => !fields.includes(at.split(".")[0] ?? at))),
      );
    },
    /** What EditSection needs to run this form. */
    section: {
      editor,
      onStart() {
        setForm({ seed: saved, draft: saved });
        setErrors({});
      },
      onSave() {
        const out = toValue(form.draft, value);
        if ("errors" in out) return setErrors(out.errors);
        editor.commit({ section, value: out.value } as SectionWrite);
      },
    },
  };
}
