import { type Skill, SkillSchema, type Skills, SkillsSchema } from "@shukatsu/shared/domain";
import { EditSection } from "@/components/layouts/edit-section";
import { Label, List, Note } from "@/components/layouts/page";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { cn } from "@/utils/cn";
import { type FactDraft, newRow, type Row, toDraft, toFact, toRows } from "../api/draft";
import type { Profile } from "../api/profile";
import { FactField, FactText, ReviewMark } from "./fields";
import { type Errors, type FormShape, useProfileForm } from "./form";

const STANDING: Record<Skill["standing"], string> = {
  core: "A reason to apply",
  plus: "Can do",
  none: "Do not have",
};
const LEVEL: Record<Skills["languages"][number]["level"], string> = {
  native: "Native",
  fluent: "Fluent",
  professional: "Professional",
  basic: "Basic",
};
const options = <V extends string>(labels: Record<V, string>) =>
  (Object.keys(labels) as V[]).map((value) => ({ value, label: labels[value] }));

const MAX_SKILLS = 150;
const YEARS = "Enter the years as a number from 0 to 60.";
const number = (text: string) => (text ? Number(text.replace(",", ".")) : Number.NaN);

const SKILL_ROW = "grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 sm:grid-cols-[minmax(0,1fr)_6rem_11rem_auto]";

type SkillRow = Row<{ name: string; standing: Skill["standing"]; years: FactDraft }>;
type SkillsForm = {
  totalYears: FactDraft;
  items: SkillRow[];
  languages: Row<Skills["languages"][number]>[];
  /** The skill being typed; it counts on Save even when Add was not pressed. */
  adding: string;
};

function withTyped({ items, adding }: Pick<SkillsForm, "items" | "adding">): SkillRow[] {
  const name = adding.trim();
  if (!name || items.length >= MAX_SKILLS || items.some((item) => item.name.toLowerCase() === name.toLowerCase()))
    return items;
  return [...items, newRow({ name, standing: "core" as const, years: { state: "unanswered" as const, text: "" } })];
}

const skillsForm: FormShape<"skills", SkillsForm> = {
  toForm: (saved) => ({
    totalYears: toDraft(saved.totalYears),
    items: toRows(
      saved.items.map((item) => ({ ...item, years: toDraft(item.years) })),
      (item) => item.name.toLowerCase(),
    ),
    languages: toRows(saved.languages, (item) => item.language.toLowerCase()),
    adding: "",
  }),
  toValue: (form, saved) => {
    const errors: Errors = {};
    const totalYears = toFact(SkillsSchema.shape.totalYears, form.totalYears, number);
    if (!totalYears) errors.totalYears = YEARS;
    const items: Skill[] = [];
    for (const { key, name, standing, years: typed } of withTyped(form)) {
      const years = toFact(SkillSchema.shape.years, typed, number);
      if (years) items.push({ name, standing, years });
      else errors[`items.${key}.years`] = YEARS;
    }
    const languages = form.languages
      .filter(({ language }) => language.trim())
      .map(({ language, level }) => ({ language: language.trim(), level }));
    if (!totalYears || Object.keys(errors).length) return { errors };
    return { value: { ...saved, totalYears, items, languages } };
  },
};

function Claims({ label, claims }: { label: string; claims: readonly string[] }) {
  if (!claims.length) return null;
  return (
    <div className="grid gap-1">
      <Label>{label}</Label>
      <ul className="grid list-disc gap-1 pl-5">
        {claims.map((claim) => (
          <li key={claim}>
            <Bdi>{claim}</Bdi>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SkillsView({ skills }: { skills: Skills }) {
  const claims = skills.claimsBacked.length + skills.claimsAlwaysNo.length > 0;
  return (
    <div className="grid grid-cols-1 gap-6">
      <div className="grid gap-1">
        <Label>Total years of experience</Label>
        <p>
          <FactText fact={skills.totalYears} />
        </p>
      </div>
      {skills.items.length ? (
        <table className="w-full text-left">
          <thead className="text-label text-muted-foreground uppercase">
            <tr className="border-foreground border-b">
              <th className="py-2 pr-4 font-semibold">Skill</th>
              <th className="py-2 pr-4 font-semibold">Years</th>
              <th className="py-2 font-semibold">For your AI</th>
            </tr>
          </thead>
          <tbody>
            {skills.items.map((item) => (
              <tr key={item.name} className="border-border border-b align-top">
                <td className="py-2 pr-4 wrap-anywhere">
                  <Bdi>{item.name}</Bdi>
                </td>
                <td className="py-2 pr-4">
                  {item.years.state === "answered" ? (
                    <span className="font-mono text-sm">{item.years.value}</span>
                  ) : (
                    <span className="text-muted-foreground text-sm">
                      {item.years.state === "declined" ? "Never given" : "Asked"}
                    </span>
                  )}
                </td>
                <td className="py-2 text-sm">{STANDING[item.standing]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-muted-foreground">No skills yet.</p>
      )}
      <div className="grid gap-1">
        <Label>Languages you speak</Label>
        <p className={skills.languages.length ? undefined : "text-muted-foreground"}>
          {skills.languages.length
            ? skills.languages.map(({ language, level }, i) => (
                <span key={language}>
                  {i > 0 && ", "}
                  <Bdi>{language}</Bdi> ({LEVEL[level].toLowerCase()})
                </span>
              ))
            : "None yet."}
        </p>
      </div>
      <Claims label="Questions answered Yes" claims={skills.claimsBacked} />
      <Claims label="Questions answered No" claims={skills.claimsAlwaysNo} />
      {claims && <Note>To change the questions answered Yes or No, tell your AI.</Note>}
    </div>
  );
}

export function SkillsSection({ profile }: { profile: Profile }) {
  const { draft, errors, change, section } = useProfileForm(profile, "skills", skillsForm);
  const setItem = (key: string, patch: Partial<SkillRow>) =>
    change({ items: draft.items.map((item) => (item.key === key ? { ...item, ...patch } : item)) });
  const setLanguage = (key: string, patch: Partial<SkillsForm["languages"][number]>) =>
    change({ languages: draft.languages.map((item) => (item.key === key ? { ...item, ...patch } : item)) });
  const add = () => change({ items: withTyped(draft), adding: "" });

  return (
    <EditSection
      {...section}
      title="Skills"
      mark={<ReviewMark review={profile.reviewed.skills} />}
      view={<SkillsView skills={profile.facts.skills} />}
      edit={
        <>
          <FactField
            label="Total years of experience"
            name="total-years"
            inputMode="decimal"
            className="max-w-[8rem]"
            fact={draft.totalYears}
            error={errors.totalYears}
            onChange={(totalYears) => change({ totalYears })}
          />
          <fieldset className="grid grid-cols-1 gap-3">
            <legend className="mb-1 font-semibold">Skills</legend>
            <Note>
              Years are typed into forms as you give them. Leave them empty and your AI asks. A skill you do not have is
              answered 0 or No.
            </Note>
            {draft.items.length > 0 && (
              <List>
                <div
                  aria-hidden
                  className={cn(SKILL_ROW, "text-label text-muted-foreground py-2 uppercase max-sm:hidden")}
                >
                  <span>Skill</span>
                  <span>Years</span>
                  <span>For your AI</span>
                  <span className="w-19" />
                </div>
                {draft.items.map(({ key, name, standing, years }) => (
                  <div key={key} className={cn(SKILL_ROW, "items-end gap-y-2 py-3 sm:items-start")}>
                    <p className="col-span-full font-semibold wrap-anywhere sm:col-span-1 sm:pt-2.5">
                      <Bdi>{name}</Bdi>
                    </p>
                    <Field
                      label={`Years of ${name}`}
                      labelClassName="wrap-anywhere sm:sr-only"
                      name={`years-${key}`}
                      inputMode="decimal"
                      value={years.text}
                      error={errors[`items.${key}.years`]}
                      onChange={(event) =>
                        setItem(key, {
                          years: {
                            state: event.target.value.trim() ? "answered" : "unanswered",
                            text: event.target.value,
                          },
                        })
                      }
                    />
                    <Select
                      label={`How your AI uses ${name}`}
                      labelClassName="wrap-anywhere sm:sr-only"
                      value={standing}
                      options={options(STANDING)}
                      onChange={(event) => setItem(key, { standing: event.target.value as Skill["standing"] })}
                    />
                    <Button
                      variant="seal-text"
                      className="col-span-full justify-self-start max-sm:-ml-2 sm:col-span-1"
                      aria-label={`Remove ${name}`}
                      onClick={() => change({ items: draft.items.filter((item) => item.key !== key) })}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </List>
            )}
            {draft.items.length < MAX_SKILLS && (
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                <Field
                  label="Add a skill"
                  name="add-skill"
                  dir="auto"
                  maxLength={60}
                  value={draft.adding}
                  onChange={(event) => change({ adding: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    add();
                  }}
                />
                <Button variant="secondary" onClick={add} disabled={!draft.adding.trim()}>
                  Add skill
                </Button>
              </div>
            )}
          </fieldset>
          <fieldset className="grid grid-cols-1 gap-3">
            <legend className="mb-1 font-semibold">Languages you speak</legend>
            {draft.languages.map(({ key, language, level }) => (
              <div
                key={key}
                className="grid grid-cols-[minmax(0,1fr)_9rem] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto]"
              >
                <Field
                  label="Language"
                  name="language"
                  dir="auto"
                  maxLength={40}
                  value={language}
                  onChange={(event) => setLanguage(key, { language: event.target.value })}
                />
                <Select
                  label="Level"
                  value={level}
                  options={options(LEVEL)}
                  onChange={(event) => setLanguage(key, { level: event.target.value as typeof level })}
                />
                <Button
                  variant="seal-text"
                  className="justify-self-start max-sm:-ml-2"
                  aria-label={`Remove ${language || "this language"}`}
                  onClick={() => change({ languages: draft.languages.filter((item) => item.key !== key) })}
                >
                  Remove
                </Button>
              </div>
            ))}
            {draft.languages.length < 10 && (
              <Button
                variant="secondary"
                className="justify-self-start"
                onClick={() =>
                  change({ languages: [...draft.languages, newRow({ language: "", level: "fluent" as const })] })
                }
              >
                Add a language
              </Button>
            )}
          </fieldset>
        </>
      }
    />
  );
}
