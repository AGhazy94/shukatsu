import { HttpUrlSchema, type Identity, IdentitySchema } from "@shukatsu/shared/domain";
import { EditSection } from "@/components/layouts/edit-section";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { ChipInput } from "@/components/ui/chip-input";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { asCountry, COUNTRIES, COUNTRY_NAMES, COUNTRY_PROBLEM, countryName } from "@/lib/countries";
import { calendarDay } from "@/lib/format";
import { type FactDraft, newRow, type Row, toDraft, toFact, toRows } from "../api/draft";
import type { Profile } from "../api/profile";
import { FactField, Facts, FactText, ReviewMark } from "./fields";
import { type Errors, type FormShape, useProfileForm } from "./form";

const codes = (text: string) => text.split(",").filter(Boolean);
const TOO_LONG = "This is too long.";

const CONTACT = {
  fullName: TOO_LONG,
  givenName: TOO_LONG,
  familyName: TOO_LONG,
  email: "Enter an email address like name@example.com.",
  phone: "Start with + and the country code, like +20 100 000 0001.",
  city: TOO_LONG,
  country: COUNTRY_PROBLEM,
  nationalities: "Add at most five.",
  linkedinUrl: "Enter the whole address, starting with https://.",
  headline: TOO_LONG,
  summary: "Keep it under 2,000 characters.",
} as const;
type ContactFact = keyof typeof CONTACT;
const CONTACT_FACTS = Object.keys(CONTACT) as ContactFact[];

const PARSE: Partial<Record<ContactFact, (text: string) => unknown>> = {
  phone: (text) => text.replace(/[\s().-]/g, ""),
  nationalities: codes,
};

type ContactForm = Record<ContactFact, FactDraft> & { links: Row<{ label: string; url: string }>[] };

/** Reads these facts from the form into `value`, or says what is wrong with each. */
function readFacts<K extends keyof Identity>(
  keys: readonly K[],
  form: Record<K, FactDraft>,
  value: Identity,
  problem: (key: K) => string,
  parse: Partial<Record<K, (text: string) => unknown>> = {},
): Errors {
  const errors: Errors = {};
  for (const key of keys) {
    const fact = toFact<Identity[K]>(IdentitySchema.shape[key] as never, form[key], parse[key]);
    if (fact === null) errors[key] = problem(key);
    else value[key] = fact;
  }
  return errors;
}

const contact: FormShape<"identity", ContactForm> = {
  toForm: (saved) => ({
    ...(Object.fromEntries(CONTACT_FACTS.map((key) => [key, toDraft<unknown>(saved[key])])) as Record<
      ContactFact,
      FactDraft
    >),
    links: toRows(saved.links, (link) => link.url),
  }),
  toValue: (form, saved) => {
    const value = { ...saved };
    const errors = readFacts(CONTACT_FACTS, form, value, (key) => CONTACT[key], PARSE);
    value.links = [];
    for (const { key, label, url } of form.links) {
      if (!label.trim() && !url.trim()) continue;
      const address = HttpUrlSchema.safeParse(url.trim());
      if (!label.trim()) errors[`links.${key}.label`] = "Name this link, like Portfolio.";
      if (address.success) value.links.push({ label: label.trim(), url: address.data });
      else errors[`links.${key}.url`] = "Enter the whole address, starting with https://.";
    }
    return Object.keys(errors).length ? { errors } : { value };
  },
};

export function ContactSection({ profile }: { profile: Profile }) {
  const { draft, errors, change, section } = useProfileForm(profile, "identity", contact);
  const { identity } = profile.facts;
  const fact = (name: ContactFact, label: string) => ({
    name,
    label,
    fact: draft[name],
    error: errors[name],
    onChange: (next: FactDraft) => change({ [name]: next }),
  });
  const setLink = (key: string, patch: Partial<{ label: string; url: string }>) =>
    change({ links: draft.links.map((link) => (link.key === key ? { ...link, ...patch } : link)) });

  return (
    <EditSection
      {...section}
      title="Contact"
      mark={<ReviewMark review={profile.reviewed.identity} />}
      view={
        <Facts
          rows={[
            ["Full name", <FactText key="v" fact={identity.fullName} />],
            ["First name", <FactText key="v" fact={identity.givenName} />],
            ["Last name", <FactText key="v" fact={identity.familyName} />],
            ["Email", <FactText key="v" fact={identity.email} />],
            ["Phone", <FactText key="v" fact={identity.phone} />],
            ["City", <FactText key="v" fact={identity.city} />],
            ["Country", <FactText key="v" fact={identity.country} show={countryName} />],
            [
              "Nationalities",
              <FactText key="v" fact={identity.nationalities} show={(list) => list.map(countryName).join(", ")} />,
            ],
            ["LinkedIn", <FactText key="v" fact={identity.linkedinUrl} />],
            [
              "Other links",
              identity.links.length ? (
                <ul key="v">
                  {identity.links.map((link) => (
                    <li key={link.url}>
                      <Bdi>{link.label}</Bdi>: {link.url}
                    </li>
                  ))}
                </ul>
              ) : (
                <span key="v" className="text-muted-foreground">
                  None
                </span>
              ),
            ],
            ["Headline", <FactText key="v" fact={identity.headline} />],
            ["Summary", <FactText key="v" fact={identity.summary} />],
          ]}
        />
      }
      edit={
        <div className="grid grid-cols-1 gap-4">
          <p className="text-muted-foreground">Leave a field empty and your AI asks you when a form needs it.</p>
          <FactField {...fact("fullName", "Full name")} autoComplete="name" />
          <div className="grid gap-4 sm:grid-cols-2">
            <FactField {...fact("givenName", "First name")} autoComplete="given-name" />
            <FactField {...fact("familyName", "Last name")} autoComplete="family-name" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FactField {...fact("email", "Email")} type="email" autoComplete="email" />
            <FactField
              {...fact("phone", "Phone")}
              type="tel"
              autoComplete="tel"
              hint="With the country code, like +20 100 000 0001."
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FactField {...fact("city", "City")} />
            <FactField
              {...fact("country", "Country")}
              control={({ text, setText }) => (
                <Select
                  label="Country"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  options={[
                    { value: "", label: "Not chosen" },
                    ...COUNTRIES.map(({ code, name }) => ({ value: code, label: name })),
                  ]}
                />
              )}
            />
          </div>
          <FactField
            {...fact("nationalities", "Nationalities")}
            control={({ text, setText }) => (
              <ChipInput
                label="Nationalities"
                values={codes(text)}
                onChange={(values) => setText(values.join(","))}
                max={5}
                maxLength={60}
                normalize={asCountry}
                display={countryName}
                suggestions={COUNTRY_NAMES}
                invalidMessage={COUNTRY_PROBLEM}
                placeholder="Egypt, then Enter"
              />
            )}
          />
          <FactField {...fact("linkedinUrl", "LinkedIn")} type="url" />
          <fieldset className="grid gap-3">
            <legend className="mb-1 font-semibold">Other links</legend>
            {draft.links.map(({ key, label, url }) => (
              <div key={key} className="grid items-start gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
                <Field
                  label="Link name"
                  name="link-name"
                  maxLength={40}
                  value={label}
                  error={errors[`links.${key}.label`]}
                  onChange={(event) => setLink(key, { label: event.target.value })}
                />
                <Field
                  label="Address"
                  name="link-address"
                  type="url"
                  value={url}
                  error={errors[`links.${key}.url`]}
                  onChange={(event) => setLink(key, { url: event.target.value })}
                />
                <Button
                  variant="seal-text"
                  className="justify-self-start max-sm:-ml-2 sm:mt-6.5"
                  aria-label={`Remove the link ${label}`}
                  onClick={() => change({ links: draft.links.filter((link) => link.key !== key) })}
                >
                  Remove
                </Button>
              </div>
            ))}
            {draft.links.length < 10 && (
              <Button
                variant="secondary"
                className="justify-self-start"
                onClick={() => change({ links: [...draft.links, newRow({ label: "", url: "" })] })}
              >
                Add a link
              </Button>
            )}
          </fieldset>
          <FactField
            {...fact("headline", "Headline")}
            hint="One line about your work, like Senior Frontend Engineer."
          />
          <FactField
            {...fact("summary", "Summary")}
            control={({ text, setText, error }) => (
              <Textarea
                label="Summary"
                name="summary"
                rows={5}
                dir="auto"
                value={text}
                error={error}
                onChange={(event) => setText(event.target.value)}
              />
            )}
          />
        </div>
      }
    />
  );
}

const PERSONAL = {
  dateOfBirth: "Date of birth",
  gender: "Gender",
  maritalStatus: "Marital status",
  militaryStatus: "Military status",
} as const;
type PersonalFact = keyof typeof PERSONAL;
const PERSONAL_FACTS = Object.keys(PERSONAL) as PersonalFact[];

const personal: FormShape<"identity", Record<PersonalFact, FactDraft>> = {
  toForm: (saved) =>
    Object.fromEntries(PERSONAL_FACTS.map((key) => [key, toDraft<string>(saved[key])])) as Record<
      PersonalFact,
      FactDraft
    >,
  toValue: (form, saved) => {
    const value = { ...saved };
    const errors = readFacts(PERSONAL_FACTS, form, value, (key) =>
      form[key].text.trim() ? "This is too long, or not a real date." : "Type it, or choose another answer.",
    );
    return Object.keys(errors).length ? { errors } : { value };
  },
};

export function PersonalSection({ profile }: { profile: Profile }) {
  const { draft, errors, change, section } = useProfileForm(profile, "identity", personal);
  const { identity } = profile.facts;
  return (
    <EditSection
      {...section}
      title="Personal details"
      hint="Some forms ask for these. Whether to give each one is your choice."
      mark={<ReviewMark review={profile.reviewed.identity} />}
      view={
        <Facts
          rows={PERSONAL_FACTS.map(
            (key) =>
              [
                PERSONAL[key],
                <FactText key="v" fact={identity[key]} show={key === "dateOfBirth" ? calendarDay : undefined} />,
              ] as const,
          )}
        />
      }
      edit={PERSONAL_FACTS.map((key) => (
        <FactField
          key={key}
          name={key}
          label={PERSONAL[key]}
          fact={draft[key]}
          error={errors[key]}
          onChange={(next) => change({ [key]: next })}
          type={key === "dateOfBirth" ? "date" : undefined}
          className="max-w-[20rem]"
          offerAll
        />
      ))}
    />
  );
}
