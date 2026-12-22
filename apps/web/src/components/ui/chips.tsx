import { Bdi } from "./bdi";

/** Square outlined chips, read-only; right-to-left values keep their own direction. */
export function Chips({ values, label, empty }: { values: readonly string[]; label: string; empty: string }) {
  if (!values.length) return <p className="text-muted-foreground">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={label}>
      {values.map((value) => (
        <li
          key={value}
          className="rounded-control border-rule-strong max-w-full border px-2.5 py-1.5 text-sm wrap-anywhere"
        >
          <Bdi>{value}</Bdi>
        </li>
      ))}
    </ul>
  );
}
