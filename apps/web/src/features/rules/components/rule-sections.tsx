import {
  APPLY_MODES,
  type AvoidCompany,
  type AvoidEntry,
  type CompanyStatus,
  type CountryCode,
  type CurrencyCode,
  DEFAULT_APPLY_MODE,
  EMPLOYMENT_TYPES,
  type EmploymentType,
  type IsoDate,
  type LanguageCode,
  OTHER_ROLE_RULES,
  type OtherRoleRule,
  type Pay,
  type PayFloor,
  type PayPeriod,
  type Places,
  type PostingLanguages,
  type Rules,
  type Stack,
  type Targets,
  WRITING_PERMISSIONS,
} from "@shukatsu/shared/domain";
import {
  APPLY_MODE_LABELS,
  AVOID_LIST_LABELS,
  avoidEdits,
  companyStatusText,
  WRITING_LABELS,
} from "@shukatsu/shared/rules/rules-history";
import { useState } from "react";
import { Label, List, Note } from "@/components/layouts/page";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { ChipInput } from "@/components/ui/chip-input";
import { Chips } from "@/components/ui/chips";
import { Choice } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { Link } from "@/components/ui/link";
import { Select } from "@/components/ui/select";
import { paths } from "@/config/paths";
import { asCountry, COUNTRY_NAMES, COUNTRY_PROBLEM, countryLabel } from "@/lib/countries";
import type { RuleDoor } from "../api/rules";
import { isUnanswered, RuleSection, useRuleEditor } from "./rule-section";

type Props = { rules: Rules; door: RuleDoor };

const today = () => new Date().toLocaleDateString("en-CA") as IsoDate;
const asCurrency = (value: string) => (/^[a-z]{3}$/i.test(value.trim()) ? value.trim().toUpperCase() : "");
const formatNumber = (n: number) => n.toLocaleString("en-US");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function TitlesSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const titles = rules.targets.titles;
  const [names, setNames] = useState<string[]>([]);
  return (
    <RuleSection
      title="Titles"
      door={door}
      editor={editor}
      onStart={() => setNames(titles.map((t) => t.name))}
      view={<Chips label="Titles" values={titles.map((t) => t.name)} empty="No titles yet." />}
      edit={
        <ChipInput
          label="Job titles you want"
          values={names}
          onChange={setNames}
          max={20}
          placeholder="Type a title, then Enter"
          hint="Your AI also searches the other wordings it saved for each title."
        />
      }
      onSave={() => {
        const kept = new Map(titles.map((t) => [t.name.toLowerCase(), t]));
        if (!names.length) return editor.refuse("Add at least one job title.");
        const next = names.map((name) => kept.get(name.toLowerCase()) ?? { name, wordings: [], searchAlone: true });
        editor.commit(same(next, titles) ? [] : [{ change: "set_targets", value: { ...rules.targets, titles: next } }]);
      }}
    />
  );
}

const MODE_TEXT = { hybrid: "hybrid", onsite: "on-site" } as const;
const modesText = (place: Places["inPerson"][number]) =>
  `${countryLabel(place.country)}: ${place.modes.map((m) => MODE_TEXT[m]).join(" and ")}`;

/** Null where the user has not chosen yet. */
type PlacesDraft = Omit<Places, "remote" | "residencyLocked"> & {
  remote: Places["remote"] | null;
  residencyLocked: Places["residencyLocked"] | null;
};

const NO_PLACE = { country: "", hybrid: true, onsite: false, error: "" };

export function PlacesSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const places = rules.places;
  const [draft, setDraft] = useState<PlacesDraft>(
    isUnanswered(door) ? { ...places, remote: null, residencyLocked: null } : places,
  );
  const [remoteCountries, setRemoteCountries] = useState<string[]>([]);
  const [adding, setAdding] = useState(NO_PLACE);

  /** The places with the one being typed added; null when it cannot be read, and its field says why. */
  function withTyped(): Places["inPerson"] | null {
    const country = asCountry(adding.country);
    const modes = [...(adding.hybrid ? ["hybrid" as const] : []), ...(adding.onsite ? ["onsite" as const] : [])];
    const error = !country ? COUNTRY_PROBLEM : modes.length ? "" : "Choose hybrid, on-site or both.";
    if (error || !country) {
      setAdding({ ...adding, error });
      return null;
    }
    const inPerson = [...draft.inPerson.filter((p) => p.country !== country), { country, modes, cities: [] }];
    setDraft({ ...draft, inPerson });
    setAdding(NO_PLACE);
    return inPerson;
  }

  function save() {
    const inPerson = adding.country.trim() ? withTyped() : draft.inPerson;
    if (!inPerson) return;
    const { remote, residencyLocked } = draft;
    if (!remote) return editor.refuse("Choose whether you want remote jobs.");
    if (remote.kind === "open_to" && !remote.countries.length)
      return editor.refuse("Add at least one country a remote job must be open to.");
    if (remote.kind === "not_wanted" && !inPerson.length)
      return editor.refuse("Add a country for hybrid or on-site work, or choose remote.");
    if (!residencyLocked) return editor.refuse("Choose what to do with postings for residents or nationals only.");
    const next: Places = { ...draft, inPerson, remote, residencyLocked };
    editor.commit(same(next, places) ? [] : [{ change: "set_places", value: next }]);
  }

  return (
    <RuleSection
      title="Places and work modes"
      door={door}
      editor={editor}
      onStart={() => {
        setDraft(places);
        setAdding(NO_PLACE);
        setRemoteCountries(places.remote.kind === "open_to" ? [...places.remote.countries] : []);
      }}
      view={
        <div className="grid gap-4">
          <div className="grid gap-1">
            <Label>Remote</Label>
            <p>
              {places.remote.kind === "open_to"
                ? `Open to ${places.remote.countries.map(countryLabel).join(", ")}`
                : { anywhere: "Anywhere", not_wanted: "Not wanted" }[places.remote.kind]}
            </p>
          </div>
          {places.remote.kind !== "not_wanted" && (
            <div className="grid gap-1">
              <Label>Where to look for remote jobs</Label>
              <Chips values={places.remoteSearchIn} label="Where to look for remote jobs" empty="Your own countries." />
            </div>
          )}
          <div className="grid gap-1">
            <Label>Hybrid and on-site</Label>
            {places.inPerson.length ? (
              <ul className="grid gap-1">
                {places.inPerson.map((p) => (
                  <li key={p.country}>
                    {modesText(p)}
                    {p.cities.length > 0 && <span className="text-muted-foreground"> in {p.cities.join(", ")}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nowhere. Remote only.</p>
            )}
          </div>
          <p className="text-muted-foreground">
            Postings for residents or nationals only: {places.residencyLocked === "block" ? "skipped" : "asked about"}.
          </p>
        </div>
      }
      edit={
        <>
          <fieldset className="grid gap-1">
            <legend className="mb-1 font-semibold">Remote</legend>
            {(["not_wanted", "anywhere", "open_to"] as const).map((kind) => (
              <Choice
                key={kind}
                name="remote"
                checked={draft.remote?.kind === kind}
                onChange={() =>
                  setDraft({
                    ...draft,
                    remote: kind === "open_to" ? { kind, countries: remoteCountries as CountryCode[] } : { kind },
                  })
                }
                label={
                  { not_wanted: "Not wanted", anywhere: "From anywhere", open_to: "Only when open to these countries" }[
                    kind
                  ]
                }
              />
            ))}
          </fieldset>
          {draft.remote?.kind === "open_to" && (
            <ChipInput
              label="Countries a remote job must be open to"
              values={remoteCountries}
              onChange={(values) => {
                setRemoteCountries(values);
                setDraft({ ...draft, remote: { kind: "open_to", countries: values as CountryCode[] } });
              }}
              normalize={asCountry}
              display={countryLabel}
              suggestions={COUNTRY_NAMES}
              invalidMessage={COUNTRY_PROBLEM}
              placeholder="Egypt, then Enter"
              maxLength={60}
            />
          )}
          {draft.remote && draft.remote.kind !== "not_wanted" && (
            <ChipInput
              label="Where to look for remote jobs"
              values={draft.remoteSearchIn}
              onChange={(remoteSearchIn) => setDraft({ ...draft, remoteSearchIn })}
              placeholder="Europe, Brazil, United States"
              maxLength={60}
            />
          )}
          <div className="grid gap-3">
            <span className="font-semibold">Hybrid and on-site</span>
            <List>
              {draft.inPerson.map((p) => (
                <div key={p.country} className="flex items-center justify-between gap-3 py-2">
                  <span>{modesText(p)}</span>
                  <Button
                    variant="seal-text"
                    aria-label={`Remove ${countryLabel(p.country)}`}
                    onClick={() =>
                      setDraft({ ...draft, inPerson: draft.inPerson.filter((x) => x.country !== p.country) })
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </List>
            <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
              <Field
                label="Country"
                name="place-country"
                value={adding.country}
                maxLength={60}
                list="place-countries"
                placeholder="Germany"
                error={adding.error || undefined}
                onChange={(e) => setAdding({ ...adding, country: e.target.value, error: "" })}
              />
              <Choice
                type="checkbox"
                label="Hybrid"
                checked={adding.hybrid}
                onChange={(e) => setAdding({ ...adding, hybrid: e.target.checked })}
              />
              <Choice
                type="checkbox"
                label="On-site"
                checked={adding.onsite}
                onChange={(e) => setAdding({ ...adding, onsite: e.target.checked })}
              />
              <Button variant="secondary" onClick={withTyped}>
                Add place
              </Button>
            </div>
            <datalist id="place-countries">
              {COUNTRY_NAMES.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <fieldset className="grid gap-1">
            <legend className="mb-1 font-semibold">Postings for residents or nationals only</legend>
            <Choice
              name="residency"
              checked={draft.residencyLocked === "block"}
              onChange={() => setDraft({ ...draft, residencyLocked: "block" })}
              label="Skip them"
            />
            <Choice
              name="residency"
              checked={draft.residencyLocked === "ask"}
              onChange={() => setDraft({ ...draft, residencyLocked: "ask" })}
              label="Ask me"
            />
          </fieldset>
        </>
      }
      onSave={save}
    />
  );
}

const PERIODS: { value: PayPeriod; label: string }[] = [
  { value: "month", label: "A month" },
  { value: "year", label: "A year" },
  { value: "hour", label: "An hour" },
];

const scopeText = (scope: PayFloor["scope"]) =>
  scope.kind === "any" ? "Any job" : scope.kind === "mode" ? `${scope.mode} jobs` : `${scope.mode} in ${scope.country}`;

const NO_FLOOR = { currency: "", period: "month" as PayPeriod, floor: "", error: "" };
const BELOW_FLOOR = { skip: "Skip it", ask: "Ask me", apply: "Apply anyway" } as const;
const PAY_FIELDS = { leave_blank: "Leave it blank", fill: "Fill in the figure to ask" } as const;

export function PaySection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const pay = rules.pay;
  const [floors, setFloors] = useState<PayFloor[]>([]);
  const [belowFloor, setBelowFloor] = useState<Pay["belowFloor"] | null>(null);
  const [payFields, setPayFields] = useState<Pay["optionalSalaryFields"] | null>(null);
  const [adding, setAdding] = useState(NO_FLOOR);

  /** The floors with the one being typed added; null when it cannot be read, and its field says why. */
  function withTyped(): PayFloor[] | null {
    const currency = asCurrency(adding.currency);
    const floor = Number(adding.floor);
    const error = !currency
      ? "Enter a three-letter currency code, like USD or EUR."
      : !adding.floor.trim() || !Number.isInteger(floor) || floor < 0
        ? "Enter the floor as a whole number."
        : "";
    if (error) {
      setAdding({ ...adding, error });
      return null;
    }
    const next: PayFloor[] = [
      ...floors.filter((f) => !(f.currency === currency && f.period === adding.period && f.scope.kind === "any")),
      { currency: currency as CurrencyCode, period: adding.period, scope: { kind: "any" }, floor, ask: floor },
    ];
    setFloors(next);
    setAdding(NO_FLOOR);
    return next;
  }

  function save() {
    const kept = adding.currency.trim() || adding.floor.trim() ? withTyped() : floors;
    if (!kept) return;
    if (kept.length && !belowFloor) return editor.refuse("Choose what to do with a posting below the floor.");
    if (kept.length && !payFields) return editor.refuse("Choose what to do with an optional pay field.");
    const next: Pay = {
      ...pay,
      floors: kept,
      belowFloor: belowFloor ?? pay.belowFloor,
      optionalSalaryFields: payFields ?? pay.optionalSalaryFields,
    };
    editor.commit(same(next, pay) ? [] : [{ change: "set_pay", value: next }]);
  }

  const setFigure = (index: number, field: "floor" | "ask", value: string) =>
    setFloors(floors.map((f, i) => (i === index ? { ...f, [field]: Math.max(0, Math.trunc(Number(value) || 0)) } : f)));

  return (
    <RuleSection
      title="Pay floors"
      hint="Before tax. A posting in a currency with no floor is asked about, never converted."
      door={door}
      editor={editor}
      onStart={() => {
        setFloors(pay.floors);
        setAdding(NO_FLOOR);
        setBelowFloor(pay.belowFloor);
        setPayFields(pay.optionalSalaryFields);
      }}
      view={
        <div className="grid gap-4">
          {pay.floors.length ? (
            <table className="w-full max-w-xl text-left">
              <thead className="text-label text-muted-foreground uppercase">
                <tr className="border-foreground border-b">
                  <th className="py-2 font-semibold">Currency</th>
                  <th className="py-2 font-semibold">For</th>
                  <th className="py-2 text-right font-semibold">Floor</th>
                  <th className="py-2 text-right font-semibold">Ask</th>
                </tr>
              </thead>
              <tbody>
                {pay.floors.map((f) => (
                  <tr key={JSON.stringify([f.currency, f.period, f.scope])} className="border-border border-b">
                    <td className="py-2.5 font-mono text-sm">{f.currency}</td>
                    <td className="py-2.5 first-letter:uppercase">
                      {scopeText(f.scope)}, a {f.period}
                    </td>
                    <td className="py-2.5 text-right font-mono text-sm">{formatNumber(f.floor)}</td>
                    <td className="py-2.5 text-right font-mono text-sm">{formatNumber(f.ask)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-muted-foreground">No pay floors, so pay never stops a job.</p>
          )}
          <p className="text-muted-foreground">
            {pay.floors.length > 0 &&
              `A posting below the floor: ${{ apply: "apply anyway", skip: "skipped", ask: "asked about" }[pay.belowFloor]}. `}
            An optional pay field on a form: {pay.optionalSalaryFields === "fill" ? "filled in" : "left blank"}.
          </p>
        </div>
      }
      edit={
        <>
          <List>
            {floors.map((f, index) => (
              <div
                key={JSON.stringify([f.currency, f.period, f.scope])}
                className="grid items-end gap-3 py-3 sm:grid-cols-[1fr_8rem_8rem_auto]"
              >
                <p className="pb-2.5">
                  <span className="font-mono">{f.currency}</span>{" "}
                  <span className="first-letter:uppercase">{scopeText(f.scope)}</span>, a {f.period}
                </p>
                <Field
                  label={`Floor ${f.currency}`}
                  name={`floor-${index}`}
                  inputMode="numeric"
                  value={String(f.floor)}
                  onChange={(e) => setFigure(index, "floor", e.target.value)}
                />
                <Field
                  label={`Ask ${f.currency}`}
                  name={`ask-${index}`}
                  inputMode="numeric"
                  value={String(f.ask)}
                  onChange={(e) => setFigure(index, "ask", e.target.value)}
                />
                <Button
                  variant="seal-text"
                  aria-label={`Remove the ${f.currency} floor`}
                  onClick={() => setFloors(floors.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </div>
            ))}
          </List>
          <div className="grid items-end gap-3 sm:grid-cols-[8rem_10rem_8rem_auto]">
            <Field
              label="Currency"
              name="pay-currency"
              value={adding.currency}
              maxLength={3}
              placeholder="USD"
              error={adding.error || undefined}
              onChange={(e) => setAdding({ ...adding, currency: e.target.value, error: "" })}
            />
            <Select
              label="Period"
              value={adding.period}
              options={PERIODS}
              onChange={(e) => setAdding({ ...adding, period: e.target.value as PayPeriod })}
            />
            <Field
              label="Floor"
              name="pay-floor"
              inputMode="numeric"
              value={adding.floor}
              onChange={(e) => setAdding({ ...adding, floor: e.target.value, error: "" })}
            />
            <Button variant="secondary" onClick={withTyped}>
              Add floor
            </Button>
          </div>
          {floors.length === 0 ? (
            <Note>With no floor, pay never stops a job and an optional pay field is left blank.</Note>
          ) : (
            <>
              <fieldset className="grid gap-1">
                <legend className="mb-1 font-semibold">A posting below the floor</legend>
                {(["skip", "ask", "apply"] as const).map((value) => (
                  <Choice
                    key={value}
                    name="below-floor"
                    checked={belowFloor === value}
                    onChange={() => setBelowFloor(value)}
                    label={BELOW_FLOOR[value]}
                  />
                ))}
              </fieldset>
              <fieldset className="grid gap-1">
                <legend className="mb-1 font-semibold">A pay field the form does not require</legend>
                {(["leave_blank", "fill"] as const).map((value) => (
                  <Choice
                    key={value}
                    name="pay-fields"
                    checked={payFields === value}
                    onChange={() => setPayFields(value)}
                    label={PAY_FIELDS[value]}
                  />
                ))}
              </fieldset>
            </>
          )}
        </>
      }
      onSave={save}
    />
  );
}

const STATUS_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "cooldown", label: "Cooldown until" },
  { value: "former_employer", label: "Former employer" },
] as const;

const entryTexts = (entries: readonly AvoidEntry[]) => entries.map((e) => e.text);
const toEntries = (texts: string[], before: readonly AvoidEntry[]): AvoidEntry[] =>
  texts.map((text) => before.find((e) => e.text === text) ?? { text, note: "", addedOn: today() });

const NO_COMPANY = { name: "", status: "never" as CompanyStatus["kind"], until: "", error: "" };

export function AvoidSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const avoid = rules.avoid;
  const [lists, setLists] = useState({ titles: [] as string[], fields: [] as string[], keywords: [] as string[] });
  const [companies, setCompanies] = useState<AvoidCompany[]>([]);
  const [adding, setAdding] = useState(NO_COMPANY);

  /** The companies with the one being typed added; null when it cannot be read, and its field says why. */
  function withTyped(): AvoidCompany[] | null {
    const name = adding.name.trim();
    const error = !name
      ? "Enter the company's name."
      : adding.status === "cooldown" && !/^\d{4}-\d{2}-\d{2}$/.test(adding.until)
        ? "Choose the last day of the cooldown."
        : "";
    if (error) {
      setAdding({ ...adding, error });
      return null;
    }
    const status: CompanyStatus =
      adding.status === "cooldown" ? { kind: "cooldown", until: adding.until as IsoDate } : { kind: adding.status };
    const others = companies.filter((c) => c.name.toLowerCase() !== name.toLowerCase());
    const next = [...others, { name, status, note: "", addedOn: today() }];
    setCompanies(next);
    setAdding(NO_COMPANY);
    return next;
  }

  return (
    <RuleSection
      title="Avoid list"
      hint="Clear matches are blocked before any form opens. Your AI screens the rest and asks you when a posting is unclear."
      door={door}
      editor={editor}
      onStart={() => {
        setLists({
          titles: entryTexts(avoid.titles),
          fields: entryTexts(avoid.fields),
          keywords: entryTexts(avoid.keywords),
        });
        setCompanies(avoid.companies);
        setAdding(NO_COMPANY);
      }}
      view={
        <div className="grid gap-6">
          {(["titles", "fields", "keywords"] as const).map((list) => (
            <div key={list} className="grid gap-2">
              <Label>{AVOID_LIST_LABELS[list]}</Label>
              <Chips label={`Avoided ${AVOID_LIST_LABELS[list]}`} values={entryTexts(avoid[list])} empty="None." />
            </div>
          ))}
          <div className="grid gap-2">
            <Label>Companies</Label>
            {avoid.companies.length ? (
              <table className="w-full text-left">
                <thead className="text-label text-muted-foreground uppercase">
                  <tr className="border-foreground border-b">
                    <th className="py-2 font-semibold">Company</th>
                    <th className="py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {avoid.companies.map((c) => (
                    <tr key={c.name} className="border-border border-b">
                      <td className="py-2.5">
                        <Bdi>{c.name}</Bdi>
                      </td>
                      <td className="py-2.5 first-letter:uppercase">{companyStatusText(c.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-muted-foreground">None.</p>
            )}
          </div>
        </div>
      }
      edit={
        <>
          {(["titles", "fields", "keywords"] as const).map((list) => (
            <ChipInput
              key={list}
              label={`Avoided ${AVOID_LIST_LABELS[list]}`}
              values={lists[list]}
              onChange={(values) => setLists({ ...lists, [list]: values })}
              maxLength={120}
              placeholder="Type, then Enter"
            />
          ))}
          <div className="grid gap-3">
            <span className="text-sm font-medium">Avoided companies</span>
            <List>
              {companies.map((c) => (
                <div key={c.name} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <Bdi>{c.name}</Bdi> <span className="text-muted-foreground">({companyStatusText(c.status)})</span>
                  </span>
                  <Button
                    variant="seal-text"
                    aria-label={`Remove ${c.name}`}
                    onClick={() => setCompanies(companies.filter((x) => x !== c))}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </List>
            <div className="grid items-end gap-3 sm:grid-cols-[1fr_11rem_auto]">
              <Field
                label="Company"
                name="avoid-company"
                value={adding.name}
                dir="auto"
                error={adding.error || undefined}
                onChange={(e) => setAdding({ ...adding, name: e.target.value, error: "" })}
              />
              <Select
                label="Status"
                value={adding.status}
                options={STATUS_OPTIONS}
                onChange={(e) => setAdding({ ...adding, status: e.target.value as CompanyStatus["kind"], error: "" })}
              />
              <Button variant="secondary" onClick={withTyped}>
                Add company
              </Button>
            </div>
            {adding.status === "cooldown" && (
              <Field
                label="Blocked through"
                name="avoid-until"
                type="date"
                value={adding.until}
                className="max-w-[14rem]"
                onChange={(e) => setAdding({ ...adding, until: e.target.value, error: "" })}
              />
            )}
          </div>
        </>
      }
      onSave={() => {
        const kept = adding.name.trim() ? withTyped() : companies;
        if (!kept) return;
        editor.commit(
          avoidEdits(avoid, {
            titles: toEntries(lists.titles, avoid.titles),
            fields: toEntries(lists.fields, avoid.fields),
            keywords: toEntries(lists.keywords, avoid.keywords),
            companies: kept,
          }),
        );
      }}
    />
  );
}

const MODE_HINTS = {
  shortlist_only: "Your AI finds and saves matching jobs. You apply yourself.",
  ask_before_each_submit: "Your AI fills the form, shows you the answers and waits for your yes.",
  submit_when_rules_match:
    "Your AI submits without asking. It asks only when a rule is unclear or a form question has no saved answer.",
} as const;

/** One choice is one version, so these save as soon as they are picked. */
export function ApplyModeSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  // The pick shows at once; the rules in force take over when the save settles.
  const [picked, setPicked] = useState<Rules["applyMode"] | null>(null);
  const shown = editor.busy || isUnanswered(door) ? picked : rules.applyMode;
  return (
    <RuleSection
      title="Apply mode"
      door={door}
      editor={editor}
      view={
        <fieldset className="grid" disabled={editor.busy && !door.draft}>
          <legend className="sr-only">Apply mode</legend>
          <List className="border-t-0">
            {APPLY_MODES.map((mode) => (
              <div key={mode} className="py-2">
                <Choice
                  name="apply-mode"
                  checked={shown === mode}
                  onChange={() => {
                    setPicked(mode);
                    editor.commit([{ change: "set_apply_mode", value: mode }]);
                  }}
                  label={
                    <>
                      {APPLY_MODE_LABELS[mode]}
                      {mode === DEFAULT_APPLY_MODE && (
                        <span className="text-muted-foreground font-normal"> (recommended)</span>
                      )}
                    </>
                  }
                />
                <p className="text-muted-foreground pl-7.5 text-sm">{MODE_HINTS[mode]}</p>
              </div>
            ))}
          </List>
        </fieldset>
      }
    />
  );
}

export function WritingSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const [picked, setPicked] = useState<Partial<Rules["writing"]>>({});
  const unanswered = isUnanswered(door);
  const writing = editor.busy || unanswered ? picked : rules.writing;
  return (
    <RuleSection
      title="Writing"
      hint="Forms that ban AI-written answers are always left to you, whatever you choose here."
      door={door}
      editor={editor}
      view={
        <div className="grid gap-4">
          {(
            [
              ["coverLetters", "Cover letters"],
              ["essayAnswers", "Essay answers"],
            ] as const
          ).map(([field, legend]) => (
            <fieldset key={field} className="grid gap-1" disabled={editor.busy && !door.draft}>
              <legend className="mb-1 font-semibold">{legend}</legend>
              <div className="flex flex-wrap gap-x-7">
                {WRITING_PERMISSIONS.map((permission) => (
                  <Choice
                    key={permission}
                    name={field}
                    checked={writing[field] === permission}
                    onChange={() => {
                      const next = { ...(unanswered ? picked : rules.writing), [field]: permission };
                      setPicked(next);
                      const { coverLetters, essayAnswers } = next;
                      if (coverLetters && essayAnswers)
                        editor.commit([
                          { change: "set_writing", value: { ...rules.writing, coverLetters, essayAnswers } },
                        ]);
                    }}
                    label={WRITING_LABELS[permission]}
                  />
                ))}
              </div>
            </fieldset>
          ))}
          <Note>
            Every cover letter stays under 100 words. You can set a lower limit in{" "}
            <Link to={paths.settings.path}>Settings</Link>.
          </Note>
        </div>
      }
    />
  );
}

export function StackSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const stack = rules.stack;
  const [draft, setDraft] = useState<Stack>(stack);
  return (
    <RuleSection
      title="Stack"
      hint="A refused stack in the title blocks the job; one only in the posting is asked about, unless a wanted stack is named beside it. A wanted stack beside a refused one in the title turns the block into a question."
      door={door}
      editor={editor}
      onStart={() => setDraft(stack)}
      view={
        <div className="grid gap-6">
          <div className="grid gap-2">
            <Label>Wanted</Label>
            <Chips label="Wanted stacks" values={stack.wanted} empty="None." />
          </div>
          <div className="grid gap-2">
            <Label>Refused</Label>
            <Chips label="Refused stacks" values={stack.refused} empty="None." />
          </div>
        </div>
      }
      edit={
        <>
          <ChipInput
            label="Wanted stacks"
            values={draft.wanted}
            onChange={(wanted) => setDraft({ ...draft, wanted })}
            max={60}
            maxLength={60}
            placeholder="React, then Enter"
          />
          <ChipInput
            label="Refused stacks"
            tone="excluded"
            values={draft.refused}
            onChange={(refused) => setDraft({ ...draft, refused })}
            max={60}
            maxLength={60}
            placeholder="PHP, then Enter"
            hint="Matched as whole words, symbols kept: C# and C++ are different stacks."
          />
        </>
      }
      onSave={() => editor.commit(same(draft, stack) ? [] : [{ change: "set_stack", value: draft }])}
    />
  );
}

const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
/** "English (en)"; a code the browser does not know stays as it is. */
const languageName = (code: string) => {
  const name = languageNames.of(code);
  return name && name !== code ? `${name} (${code})` : code;
};
const LETTERS = [..."abcdefghijklmnopqrstuvwxyz"];
const CODE_BY_NAME = new Map(
  LETTERS.flatMap((a) => LETTERS.map((b) => a + b)).map((code) => [languageNames.of(code)?.toLowerCase(), code]),
);
/** A two-letter code, or the code for an English language name ("Arabic" is "ar"); "" when neither. */
const asLanguage = (value: string) => {
  const text = value.trim().toLowerCase();
  return /^[a-z]{2}$/.test(text) ? text : (CODE_BY_NAME.get(text) ?? "");
};

export function LanguagesSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const languages = rules.languages;
  const [kind, setKind] = useState<PostingLanguages["kind"]>(languages.kind);
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  return (
    <RuleSection
      title="Posting language"
      hint="The languages you can work in. A posting that requires another is skipped; one written in or mentioning another is asked about."
      door={door}
      editor={editor}
      onStart={() => {
        setKind(languages.kind);
        setCodes(languages.kind === "only" ? [...languages.languages] : []);
        setError(null);
      }}
      view={
        languages.kind === "any" ? (
          <p>Any language.</p>
        ) : (
          <div className="grid gap-2">
            <p>Only these:</p>
            <Chips label="Posting languages" values={languages.languages.map(languageName)} empty="None." />
          </div>
        )
      }
      edit={
        <>
          <fieldset className="grid gap-1">
            <legend className="mb-1 font-semibold">Postings in</legend>
            <Choice name="languages" checked={kind === "any"} onChange={() => setKind("any")} label="Any language" />
            <Choice
              name="languages"
              checked={kind === "only"}
              onChange={() => setKind("only")}
              label="Only these languages"
            />
          </fieldset>
          {kind === "only" && (
            <div className="grid gap-1">
              <ChipInput
                label="Languages you work in"
                values={codes}
                onChange={(values) => {
                  setCodes(values);
                  setError(null);
                }}
                max={20}
                maxLength={40}
                normalize={asLanguage}
                display={languageName}
                invalidMessage="Enter a language name, like Arabic, or its two-letter code, like ar."
                placeholder="English, then Enter"
              />
              {error && <p className="text-destructive text-sm">{error}</p>}
            </div>
          )}
        </>
      }
      onSave={() => {
        if (kind === "only" && !codes.length) return setError("Add at least one language, or choose any language.");
        const next: PostingLanguages = kind === "any" ? { kind } : { kind, languages: codes as LanguageCode[] };
        editor.commit(same(next, languages) ? [] : [{ change: "set_languages", value: next }]);
      }}
    />
  );
}

const OTHER_ROLE_TEXT: Record<OtherRoleRule, string> = {
  ask: "Ask me once per company in a round",
  apply: "Apply without asking",
};

export function YearsSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const yearsAsk = rules.targets.yearsAsk;
  const [kind, setKind] = useState<Targets["yearsAsk"]["kind"]>(yearsAsk.kind);
  const [years, setYears] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <RuleSection
      title="Years asked"
      hint="What to do when a posting asks for more years of experience than you have."
      door={door}
      editor={editor}
      onStart={() => {
        setKind(yearsAsk.kind);
        setYears(yearsAsk.kind === "skip_above" ? String(yearsAsk.years) : "");
        setError(null);
      }}
      view={
        <p>
          {yearsAsk.kind === "apply_anyway" ? (
            "Apply anyway, whatever the posting asks."
          ) : (
            <>
              Skip a posting that asks for over <span className="font-mono">{yearsAsk.years}</span> years.
            </>
          )}
        </p>
      }
      edit={
        <fieldset className="grid gap-1">
          <legend className="mb-1 font-semibold">A posting asking for more years</legend>
          <Choice
            name="years"
            checked={kind === "apply_anyway"}
            onChange={() => setKind("apply_anyway")}
            label="Apply anyway"
          />
          <Choice
            name="years"
            checked={kind === "skip_above"}
            onChange={() => setKind("skip_above")}
            label="Skip it when it asks for over a number of years"
          />
          {kind === "skip_above" && (
            <Field
              label="Most years a posting may ask for"
              name="years-limit"
              inputMode="numeric"
              className="max-w-[8rem]"
              value={years}
              error={error ?? undefined}
              onChange={(event) => {
                setYears(event.target.value);
                setError(null);
              }}
            />
          )}
        </fieldset>
      }
      onSave={() => {
        const limit = Number(years);
        if (kind === "skip_above" && !(Number.isInteger(limit) && limit >= 1 && limit <= 40))
          return setError("Enter a whole number of years from 1 to 40.");
        const next: Targets["yearsAsk"] = kind === "apply_anyway" ? { kind } : { kind, years: limit };
        editor.commit(
          same(next, yearsAsk) ? [] : [{ change: "set_targets", value: { ...rules.targets, yearsAsk: next } }],
        );
      }}
    />
  );
}

export function OtherRoleSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const rule = rules.targets.otherRoleAtCompany;
  const [draft, setDraft] = useState<OtherRoleRule>(rule);
  return (
    <RuleSection
      title="Repeat companies"
      hint="What to do with another role at a company you already applied to. A job with the same title there still asks you."
      door={door}
      editor={editor}
      onStart={() => setDraft(rule)}
      view={<p>{OTHER_ROLE_TEXT[rule]}.</p>}
      edit={
        <fieldset className="grid gap-1">
          <legend className="mb-1 font-semibold">Another role at the same company</legend>
          {OTHER_ROLE_RULES.map((value) => (
            <Choice
              key={value}
              name="other-role"
              checked={draft === value}
              onChange={() => setDraft(value)}
              label={OTHER_ROLE_TEXT[value]}
            />
          ))}
        </fieldset>
      }
      onSave={() =>
        editor.commit(
          draft === rule ? [] : [{ change: "set_targets", value: { ...rules.targets, otherRoleAtCompany: draft } }],
        )
      }
    />
  );
}

const TYPE_LABELS: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  freelance: "Freelance",
  temporary: "Temporary",
  internship: "Internship",
};

export function EmploymentSection({ rules, door }: Props) {
  const editor = useRuleEditor(door);
  const types = rules.targets.employmentTypes;
  const [draft, setDraft] = useState<EmploymentType[]>([]);
  return (
    <RuleSection
      title="Job types"
      hint="Your AI asks you about a posting that is only of other types."
      door={door}
      editor={editor}
      onStart={() => setDraft([...types])}
      view={<Chips values={types.map((type) => TYPE_LABELS[type])} label="Job types" empty="None." />}
      edit={
        <fieldset className="grid gap-1">
          <legend className="mb-1 font-semibold">Types you want</legend>
          {EMPLOYMENT_TYPES.map((type) => (
            <Choice
              key={type}
              type="checkbox"
              label={TYPE_LABELS[type]}
              checked={draft.includes(type)}
              onChange={(event) =>
                setDraft(EMPLOYMENT_TYPES.filter((t) => (t === type ? event.target.checked : draft.includes(t))))
              }
            />
          ))}
        </fieldset>
      }
      onSave={() =>
        draft.length
          ? editor.commit(
              same(draft, types)
                ? []
                : [{ change: "set_targets", value: { ...rules.targets, employmentTypes: draft } }],
            )
          : editor.refuse("Choose at least one job type.")
      }
    />
  );
}
