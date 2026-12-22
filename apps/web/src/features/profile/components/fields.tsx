import type { Known, SectionReview } from "@shukatsu/shared/domain";
import { type HTMLInputTypeAttribute, type ReactNode, useId, useState } from "react";
import { Bdi } from "@/components/ui/bdi";
import { Choice } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { SealMark } from "@/components/ui/seal-mark";
import type { FactDraft } from "../api/draft";

const ASK = "Ask me when a form needs it";
const NEVER = "Never give this";

/** One question with a fixed set of answers. */
export function Choices<V extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: Record<V, string>;
  value: V;
  onChange: (value: V) => void;
}) {
  const name = useId();
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 font-semibold">{legend}</legend>
      {(Object.keys(options) as V[]).map((option) => (
        <Choice
          key={option}
          name={name}
          checked={value === option}
          onChange={() => onChange(option)}
          label={options[option]}
        />
      ))}
    </fieldset>
  );
}

type FactFieldProps = {
  label: string;
  name: string;
  fact: FactDraft;
  onChange: (fact: FactDraft) => void;
  error?: string;
  hint?: string;
  type?: HTMLInputTypeAttribute;
  inputMode?: "numeric" | "decimal";
  autoComplete?: string;
  className?: string;
  /** Always offer the three answers; otherwise only a fact already refused does, so the refusal can be taken back. */
  offerAll?: boolean;
  /** Another control for the answer, in place of a text field. */
  control?: (props: { text: string; setText: (text: string) => void; error?: string }) => ReactNode;
};

/** A fact the user gives, leaves for their AI to ask, or refuses for good. */
export function FactField({ label, fact, onChange, offerAll, control, ...field }: FactFieldProps) {
  const [refused] = useState(fact.state === "declined");
  const group = useId();
  const choosing = offerAll || refused;
  const setText = (text: string) => onChange({ state: choosing || text.trim() ? "answered" : "unanswered", text });
  const input = control ? (
    control({ text: fact.text, setText, error: field.error })
  ) : (
    <Field
      {...field}
      label={label}
      labelClassName={choosing ? "sr-only" : undefined}
      dir={field.type ? undefined : "auto"}
      value={fact.text}
      onChange={(event) => setText(event.target.value)}
    />
  );
  if (!choosing) return input;
  const choice = (state: FactDraft["state"], text: string) => (
    <Choice name={group} checked={fact.state === state} onChange={() => onChange({ ...fact, state })} label={text} />
  );
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-x-7">
        {choice("answered", "Give this answer")}
        {choice("unanswered", ASK)}
        {choice("declined", NEVER)}
      </div>
      {fact.state === "answered" && input}
    </fieldset>
  );
}

/** A saved fact in words, whichever of its three states it is in. */
export function FactText<T>({ fact, show = String }: { fact: Known<T>; show?: (value: T) => string }) {
  if (fact.state === "answered")
    return (
      <span className="whitespace-pre-line">
        <Bdi>{show(fact.value)}</Bdi>
      </span>
    );
  return (
    <span className="text-muted-foreground">
      {fact.state === "declined" ? "Never given" : "Asked when a form needs it"}
    </span>
  );
}

/** Names on the left, values on the right, split by hairlines; stacked on a phone. */
export function Facts({ rows }: { rows: readonly (readonly [term: string, value: ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-[12rem_minmax(0,1fr)]">
      {rows.map(([term, value]) => (
        <div key={term} className="group/row contents">
          <dt className="text-label text-muted-foreground border-border border-t pt-3 uppercase group-first/row:border-t-0 group-first/row:pt-0 sm:pb-3">
            {term}
          </dt>
          <dd className="border-border pb-3 wrap-anywhere sm:border-t sm:pt-2.5 sm:group-first/row:-mt-0.5 sm:group-first/row:border-t-0 sm:group-first/row:pt-0">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ReviewMark({ review }: { review: SectionReview }) {
  if (review.state === "confirmed") return <span className="text-muted-foreground text-sm">Confirmed</span>;
  return (
    <span className="text-seal text-sm font-semibold">
      <SealMark />
      Not confirmed yet
    </span>
  );
}
