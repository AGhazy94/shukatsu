import {
  type Availability,
  AvailabilitySchema,
  type CountryCode,
  type FormHabits,
  type ProfileFacts,
  type WorkRights,
} from "@shukatsu/shared/domain";
import { useId } from "react";
import { EditSection } from "@/components/layouts/edit-section";
import { ChipInput } from "@/components/ui/chip-input";
import { Choice } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { asCountry, COUNTRY_NAMES, COUNTRY_PROBLEM, countryName } from "@/lib/countries";
import { calendarDay, plural } from "@/lib/format";
import { type FactDraft, toDraft, toFact } from "../api/draft";
import type { Profile } from "../api/profile";
import { Choices, FactField, Facts, FactText, ReviewMark } from "./fields";
import { type Errors, type FormShape, useProfileForm } from "./form";

const SPONSORSHIP: Record<WorkRights["sponsorshipAnswer"], string> = {
  yes_where_not_authorised: "Yes, where I have no right to work",
  always_no: "Always No",
  ask_each_time: "Ask me each time",
};
const RELOCATION: Record<WorkRights["relocation"], string> = {
  no: "No",
  yes_if_visa_handled: "Yes, if the visa is handled",
  yes_anywhere: "Yes, anywhere",
};

const asItIs = <S extends "workRights" | "formHabits">(): FormShape<S, ProfileFacts[S]> => ({
  toForm: (saved) => saved,
  toValue: (value) => ({ value }),
});

export function WorkRightsSection({ profile }: { profile: Profile }) {
  const { draft, change, section } = useProfileForm(profile, "workRights", asItIs<"workRights">());
  const { workRights } = profile.facts;
  return (
    <EditSection
      {...section}
      title="Work rights"
      mark={<ReviewMark review={profile.reviewed.workRights} />}
      view={
        <Facts
          rows={[
            [
              "No visa needed in",
              workRights.authorisedIn.length ? (
                workRights.authorisedIn.map(countryName).join(", ")
              ) : (
                <span key="v" className="text-muted-foreground">
                  No country named
                </span>
              ),
            ],
            ["Needs sponsorship", SPONSORSHIP[workRights.sponsorshipAnswer]],
            ["Would relocate", RELOCATION[workRights.relocation]],
          ]}
        />
      }
      edit={
        <>
          <ChipInput
            label="Countries where you can work without a visa"
            values={draft.authorisedIn}
            onChange={(values) => change({ authorisedIn: values as CountryCode[] })}
            max={60}
            maxLength={60}
            normalize={asCountry}
            display={countryName}
            suggestions={COUNTRY_NAMES}
            invalidMessage={COUNTRY_PROBLEM}
            placeholder="Egypt, then Enter"
          />
          <Choices
            legend="When a form asks if you need visa sponsorship"
            options={SPONSORSHIP}
            value={draft.sponsorshipAnswer}
            onChange={(sponsorshipAnswer) => change({ sponsorshipAnswer })}
          />
          <Choices
            legend="Would you move to another country for a job?"
            options={RELOCATION}
            value={draft.relocation}
            onChange={(relocation) => change({ relocation })}
          />
        </>
      }
    />
  );
}

const START = {
  immediately: "Right away",
  after_notice: "After a notice period",
  from_date: "From a date",
  unanswered: "Ask me when a form needs it",
  declined: "Never give this",
} as const;
type StartForm = { kind: keyof typeof START; days: string; date: string };
type AvailabilityForm = { start: StartForm; currentEmployer: FactDraft; currentTitle: FactDraft };

function startText(start: Extract<Availability["start"], { state: "answered" }>["value"]) {
  if (start.kind === "immediately") return START.immediately;
  if (start.kind === "after_notice") return `After ${plural(start.noticeDays, "day")} of notice`;
  return `From ${calendarDay(start.date)}`;
}

const availability: FormShape<"availability", AvailabilityForm> = {
  toForm: ({ start, currentEmployer, currentTitle }) => {
    const value = start.state === "answered" ? start.value : null;
    return {
      start: {
        kind: start.state === "answered" ? start.value.kind : start.state,
        days: value?.kind === "after_notice" ? String(value.noticeDays) : "",
        date: value?.kind === "from_date" ? value.date : "",
      },
      currentEmployer: toDraft(currentEmployer),
      currentTitle: toDraft(currentTitle),
    };
  },
  toValue: (form) => {
    const errors: Errors = {};
    const { kind, days, date } = form.start;
    const start = AvailabilitySchema.shape.start.safeParse(
      kind === "unanswered" || kind === "declined"
        ? { state: kind }
        : { state: "answered", value: { kind, noticeDays: days.trim() ? Number(days) : undefined, date } },
    );
    const currentEmployer = toFact(AvailabilitySchema.shape.currentEmployer, form.currentEmployer);
    const currentTitle = toFact(AvailabilitySchema.shape.currentTitle, form.currentTitle);
    if (!start.success)
      errors.start =
        kind === "after_notice" ? "Enter the notice in days, from 1 to 365." : "Choose the first day you can start.";
    if (!currentEmployer) errors.currentEmployer = "Type it, in under 200 characters.";
    if (!currentTitle) errors.currentTitle = "Type it, in under 200 characters.";
    if (!start.success || !currentEmployer || !currentTitle) return { errors };
    return { value: { start: start.data, currentEmployer, currentTitle } };
  },
};

export function AvailabilitySection({ profile }: { profile: Profile }) {
  const { draft, errors, change, section } = useProfileForm(profile, "availability", availability);
  const { start, currentEmployer, currentTitle } = profile.facts.availability;
  const group = useId();
  const setStart = (patch: Partial<StartForm>) => change({ start: { ...draft.start, ...patch } });
  return (
    <EditSection
      {...section}
      title="Availability"
      mark={<ReviewMark review={profile.reviewed.availability} />}
      view={
        <Facts
          rows={[
            ["Can start", <FactText key="v" fact={start} show={startText} />],
            ["Current employer", <FactText key="v" fact={currentEmployer} />],
            ["Current title", <FactText key="v" fact={currentTitle} />],
          ]}
        />
      }
      edit={
        <>
          <fieldset className="grid gap-1">
            <legend className="mb-1 font-semibold">When can you start?</legend>
            {(Object.keys(START) as (keyof typeof START)[]).map((kind) => (
              <div key={kind} className="grid">
                <Choice
                  name={group}
                  checked={draft.start.kind === kind}
                  onChange={() => setStart({ kind })}
                  label={START[kind]}
                />
                {kind === "after_notice" && draft.start.kind === kind && (
                  <div className="pb-2 pl-7.5">
                    <Field
                      label="Notice, in days"
                      name="notice-days"
                      inputMode="numeric"
                      className="max-w-[8rem]"
                      value={draft.start.days}
                      error={errors.start}
                      onChange={(event) => setStart({ days: event.target.value })}
                    />
                  </div>
                )}
                {kind === "from_date" && draft.start.kind === kind && (
                  <div className="pb-2 pl-7.5">
                    <Field
                      label="First day"
                      name="start-date"
                      type="date"
                      className="max-w-[14rem]"
                      value={draft.start.date}
                      error={errors.start}
                      onChange={(event) => setStart({ date: event.target.value })}
                    />
                  </div>
                )}
              </div>
            ))}
          </fieldset>
          <FactField
            label="Current employer"
            name="current-employer"
            hint="Leave it empty and your AI asks when a form needs it."
            fact={draft.currentEmployer}
            error={errors.currentEmployer}
            onChange={(next) => change({ currentEmployer: next })}
          />
          <FactField
            label="Current job title"
            name="current-title"
            fact={draft.currentTitle}
            error={errors.currentTitle}
            onChange={(next) => change({ currentTitle: next })}
          />
        </>
      }
    />
  );
}

const HABITS = {
  complianceQuestions: {
    term: "Compliance questions",
    legend: "Relatives at the company, a criminal record, a non-compete",
    options: { all_no: "Answer No to all of them", ask_each_time: "Ask me each time" },
  },
  acceptTerms: {
    term: "Terms",
    legend: "Terms and privacy notices a form asks you to accept",
    options: { ask_each_time: "Ask me each time", allowed: "Accept them for me" },
  },
  marketingBoxes: {
    term: "Marketing boxes",
    legend: "Boxes to follow the company or get marketing and texts",
    options: { untick: "Untick them", leave: "Leave them as they are" },
  },
} as const satisfies {
  [K in keyof FormHabits]: { term: string; legend: string; options: Record<FormHabits[K], string> };
};
const HABIT_NAMES = Object.keys(HABITS) as (keyof FormHabits)[];

export function FormHabitsSection({ profile }: { profile: Profile }) {
  const { draft, change, section } = useProfileForm(profile, "formHabits", asItIs<"formHabits">());
  const label = (habits: FormHabits, name: keyof FormHabits) =>
    (HABITS[name].options as Record<string, string>)[habits[name]];
  return (
    <EditSection
      {...section}
      title="Form habits"
      hint="What your AI does with the questions most forms repeat."
      mark={<ReviewMark review={profile.reviewed.formHabits} />}
      view={
        <Facts rows={HABIT_NAMES.map((name) => [HABITS[name].term, label(profile.facts.formHabits, name)] as const)} />
      }
      edit={HABIT_NAMES.map((name) => (
        <Choices<string>
          key={name}
          legend={HABITS[name].legend}
          options={HABITS[name].options}
          value={draft[name]}
          onChange={(value) => change({ [name]: value })}
        />
      ))}
    />
  );
}
