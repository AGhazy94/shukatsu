import { type Reference, ReferenceContactSchema } from "@shukatsu/shared/domain";
import { EditSection } from "@/components/layouts/edit-section";
import { List } from "@/components/layouts/page";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { newRow, type Row, toRows } from "../api/draft";
import type { Profile } from "../api/profile";
import { ReviewMark } from "./fields";
import { type Errors, type FormShape, useProfileForm } from "./form";

type Contact = Reference["contacts"][number];
type Kind = Contact["kind"];

const CONTACTS: Record<Kind, { label: string; type: string; problem: string }> = {
  email: { label: "Email", type: "email", problem: "Enter an email address like name@example.com." },
  phone: { label: "Phone", type: "tel", problem: "Start with + and the country code, like +20 100 000 0001." },
  linkedin: { label: "LinkedIn", type: "url", problem: "Enter the whole address, starting with https://." },
};
const KINDS = (Object.keys(CONTACTS) as Kind[]).map((value) => ({ value, label: CONTACTS[value].label }));

const contactText = (contact: Contact): string =>
  contact.kind === "email" ? contact.email : contact.kind === "phone" ? contact.phone : contact.url;

function readContact(kind: Kind, text: string): Contact | null {
  const typed = text.trim();
  const read = ReferenceContactSchema.safeParse({
    kind,
    email: typed,
    phone: typed.replace(/[\s().-]/g, ""),
    url: typed,
  });
  return read.success ? read.data : null;
}

const DETAILS = {
  name: "Name",
  title: "Job title",
  company: "Company",
  relation: "How you know them",
  workedTogether: "When you worked together",
} as const;
const DETAIL_NAMES = Object.keys(DETAILS) as (keyof typeof DETAILS)[];

type ReferenceRow = Row<Record<keyof typeof DETAILS, string> & { contacts: Row<{ kind: Kind; text: string }>[] }>;

const newContact = () => newRow({ kind: "email" as Kind, text: "" });
const newReference = (): ReferenceRow =>
  newRow({ name: "", title: "", company: "", relation: "", workedTogether: "", contacts: [newContact()] });

const isBlank = (row: ReferenceRow) =>
  DETAIL_NAMES.every((name) => !row[name].trim()) && row.contacts.every((contact) => !contact.text.trim());

const referencesForm: FormShape<"references", { people: ReferenceRow[] }> = {
  toForm: (saved) => ({
    people: toRows(
      saved.map((reference) => ({
        ...reference,
        contacts: toRows(
          reference.contacts.map((contact) => ({ kind: contact.kind, text: contactText(contact) })),
          (contact) => contact.text,
        ),
      })),
      (reference) => reference.name,
    ),
  }),
  toValue: ({ people }) => {
    const errors: Errors = {};
    const value: Reference[] = [];
    for (const row of people.filter((person) => !isBlank(person))) {
      const contacts: Contact[] = [];
      for (const { key, kind, text } of row.contacts) {
        const contact = readContact(kind, text);
        if (contact) contacts.push(contact);
        else errors[`people.${row.key}.${key}`] = CONTACTS[kind].problem;
      }
      if (!row.name.trim()) errors[`people.${row.key}.name`] = "Enter their name.";
      const [name, title, company, relation, workedTogether] = DETAIL_NAMES.map((detail) => row[detail].trim());
      value.push({ name, title, company, relation, workedTogether, contacts } as Reference);
    }
    return Object.keys(errors).length ? { errors } : { value };
  },
};

export function ReferencesSection({ profile }: { profile: Profile }) {
  const { draft, errors, change, section } = useProfileForm(profile, "references", referencesForm);
  const { people } = draft;
  const { references } = profile.facts;
  const setPerson = (key: string, patch: Partial<ReferenceRow>) =>
    change({ people: people.map((person) => (person.key === key ? { ...person, ...patch } : person)) });

  return (
    <EditSection
      {...section}
      title="References"
      hint="Only people who agreed to be named. If you give none, save this section empty."
      mark={<ReviewMark review={profile.reviewed.references} />}
      view={
        references.length ? (
          <List className="border-t-0">
            {references.map((person) => (
              <div key={person.name} className="grid gap-0.5 py-3">
                <p className="font-semibold">
                  <Bdi>{person.name}</Bdi>
                </p>
                {[
                  [person.title, person.company].filter(Boolean).join(", "),
                  [person.relation, person.workedTogether].filter(Boolean).join(", "),
                  person.contacts.map(contactText).join(", "),
                ]
                  .filter(Boolean)
                  .map((line) => (
                    <p key={line} className="wrap-anywhere">
                      <Bdi>{line}</Bdi>
                    </p>
                  ))}
              </div>
            ))}
          </List>
        ) : (
          <p className="text-muted-foreground">None.</p>
        )
      }
      edit={
        <>
          {people.map((person, i) => (
            <fieldset key={person.key} className="border-border grid grid-cols-1 gap-4 border-b pb-6">
              <legend className="mb-1 font-semibold">Reference {i + 1}</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                {DETAIL_NAMES.map((detail) => (
                  <Field
                    key={detail}
                    label={DETAILS[detail]}
                    name={`reference-${detail}`}
                    dir="auto"
                    maxLength={120}
                    value={person[detail]}
                    error={errors[`people.${person.key}.${detail}`]}
                    onChange={(event) => setPerson(person.key, { [detail]: event.target.value })}
                  />
                ))}
              </div>
              {person.contacts.map((contact) => {
                const setContact = (patch: Partial<typeof contact>) =>
                  setPerson(person.key, {
                    contacts: person.contacts.map((c) => (c.key === contact.key ? { ...c, ...patch } : c)),
                  });
                return (
                  <div
                    key={contact.key}
                    className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[9rem_minmax(0,1fr)_auto]"
                  >
                    <Select
                      label="Reach them by"
                      value={contact.kind}
                      options={KINDS}
                      onChange={(event) => setContact({ kind: event.target.value as Kind })}
                    />
                    <Field
                      label={CONTACTS[contact.kind].label}
                      name="reference-contact"
                      type={CONTACTS[contact.kind].type}
                      value={contact.text}
                      error={errors[`people.${person.key}.${contact.key}`]}
                      onChange={(event) => setContact({ text: event.target.value })}
                    />
                    {person.contacts.length > 1 && (
                      <Button
                        variant="seal-text"
                        className="justify-self-start max-sm:-ml-2 sm:mt-6.5"
                        onClick={() =>
                          setPerson(person.key, { contacts: person.contacts.filter((c) => c.key !== contact.key) })
                        }
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                );
              })}
              <div className="flex flex-wrap gap-3">
                {person.contacts.length < 3 && (
                  <Button
                    variant="secondary"
                    onClick={() => setPerson(person.key, { contacts: [...person.contacts, newContact()] })}
                  >
                    Add another way
                  </Button>
                )}
                <Button
                  variant="seal-text"
                  className="max-sm:-ml-2"
                  aria-label={`Remove reference ${i + 1}`}
                  onClick={() => change({ people: people.filter((other) => other.key !== person.key) })}
                >
                  Remove this reference
                </Button>
              </div>
            </fieldset>
          ))}
          {people.length < 5 && (
            <Button
              variant="secondary"
              className="justify-self-start"
              onClick={() => change({ people: [...people, newReference()] })}
            >
              Add a reference
            </Button>
          )}
        </>
      }
    />
  );
}
