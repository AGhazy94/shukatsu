import type { Identity, ProfileSection, RulesSection, Skills } from "@shukatsu/shared/domain";
import { type ProposedIdentity, proposeIdentity, proposeSkills } from "@shukatsu/shared/rules/cv-proposal";
import { type FormEvent, type ReactNode, useState } from "react";
import { List, Note, Section } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { ChipInput } from "@/components/ui/chip-input";
import { Field } from "@/components/ui/field";
import { LoadingBlock } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import type { CvRead } from "@/lib/cv-upload";
import { useConfirmSection, useOnboardingProfile } from "../api/cv";

const TEXT_SECTIONS = ["experience", "projects", "education", "achievements", "other"] as const;

const GAP_LABELS: Record<ProfileSection | RulesSection, string> = {
  identity: "Your contact details",
  workHistory: "Each job, project and degree, with its dates",
  skills: "Years of experience per skill",
  workRights: "Countries where you can work without a visa",
  availability: "Notice period and start date",
  references: "References, if you want to give any",
  formHabits: "How to answer routine form questions",
  targets: "The job titles you want",
  avoid: "Companies and fields you never want to apply to",
  places: "Places and work modes",
  pay: "Pay floor for each currency you would accept",
  stack: "Stacks you want, and stacks you never want to lead",
  languages: "Languages you can work in",
  writing: "Whether your AI may write cover letters",
  applyMode: "Whether your AI submits when every rule matches, or asks first",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+[1-9]\d{6,14}$/;

type Profile = NonNullable<ReturnType<typeof useOnboardingProfile>["data"]>;

/** Arabic and other right-to-left text read from the CV keeps its own direction inside English sentences. */
function ReadText({ text }: { text: string }) {
  return (
    <p className="max-w-[42em] whitespace-pre-line">
      <Bdi>{text}</Bdi>
    </p>
  );
}

function Row({
  title,
  status,
  open,
  children,
}: {
  title: string;
  status: ReactNode;
  open: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="grid gap-4 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className={open ? "font-semibold" : "text-muted-foreground"}>{title}</h3>
        <span className="text-muted-foreground text-sm">{status}</span>
      </div>
      {open && children}
    </div>
  );
}

const answered = <T,>(value: T) => ({ state: "answered" as const, value });

function IdentityForm({ profile, proposed }: { profile: Profile; proposed: ProposedIdentity }) {
  const confirm = useConfirmSection();
  const [draft, setDraft] = useState(proposed);
  const [errors, setErrors] = useState<Partial<Record<keyof ProposedIdentity, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const set = (field: keyof ProposedIdentity) => (event: { target: { value: string } }) => {
    setDraft({ ...draft, [field]: event.target.value });
    setErrors({ ...errors, [field]: undefined });
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const phone = draft.phone.replace(/[\s().-]/g, "");
    const next: typeof errors = {};
    if (!draft.fullName.trim()) next.fullName = "Enter your name as it should appear on forms.";
    if (draft.email && !EMAIL.test(draft.email.trim())) next.email = "Enter an email address like name@example.com.";
    if (phone && !PHONE.test(phone)) next.phone = "Start with + and the country code, like +20 100 000 0001.";
    if (draft.linkedinUrl && !/^https?:\/\/\S+$/.test(draft.linkedinUrl.trim()))
      next.linkedinUrl = "Enter the whole link, starting with https://.";
    setErrors(next);
    if (Object.keys(next).length) return;
    const value: Identity = structuredClone(profile.identity.value);
    const keep = <K extends keyof Identity>(key: K, text: string, wrap: (t: string) => Identity[K]) => {
      if (text.trim()) value[key] = wrap(text.trim());
    };
    keep("fullName", draft.fullName, answered);
    keep("givenName", draft.givenName, answered);
    keep("familyName", draft.familyName, answered);
    keep("headline", draft.headline, answered);
    keep("city", draft.city, answered);
    keep("email", draft.email, answered);
    keep("phone", phone, answered);
    keep("linkedinUrl", draft.linkedinUrl, (t) => answered(t as never));
    keep("summary", draft.summary, answered);
    setProblem(null);
    try {
      await confirm.mutateAsync({ baseRevision: profile.revision, write: { section: "identity", value } });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Your details could not be saved. Try again.");
    }
  }

  return (
    <form noValidate onSubmit={submit} className="grid max-w-[36em] gap-4">
      <Field
        label="Full name"
        name="fullName"
        value={draft.fullName}
        onChange={set("fullName")}
        error={errors.fullName}
        autoComplete="name"
        dir="auto"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="First name"
          name="givenName"
          value={draft.givenName}
          onChange={set("givenName")}
          autoComplete="given-name"
          dir="auto"
        />
        <Field
          label="Last name"
          name="familyName"
          value={draft.familyName}
          onChange={set("familyName")}
          autoComplete="family-name"
          dir="auto"
        />
      </div>
      <Field label="Headline" name="headline" value={draft.headline} onChange={set("headline")} dir="auto" />
      <Field label="City" name="city" value={draft.city} onChange={set("city")} dir="auto" />
      <Field
        label="Email"
        name="email"
        type="email"
        value={draft.email}
        onChange={set("email")}
        error={errors.email}
        autoComplete="email"
      />
      <Field
        label="Phone"
        name="phone"
        type="tel"
        value={draft.phone}
        onChange={set("phone")}
        error={errors.phone}
        hint="With the country code, like +20 100 000 0001."
        autoComplete="tel"
      />
      <Field
        label="LinkedIn"
        name="linkedinUrl"
        type="url"
        value={draft.linkedinUrl}
        onChange={set("linkedinUrl")}
        error={errors.linkedinUrl}
      />
      <Textarea label="Summary" name="summary" value={draft.summary} onChange={set("summary")} rows={4} dir="auto" />
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
      <div>
        <Button type="submit" busy={confirm.isPending} busyLabel="Saving">
          Confirm
        </Button>
      </div>
    </form>
  );
}

function SkillsForm({ profile, proposed }: { profile: Profile; proposed: ReturnType<typeof proposeSkills> }) {
  const confirm = useConfirmSection();
  const [skills, setSkills] = useState(proposed.skills);
  const [problem, setProblem] = useState<string | null>(null);
  const current = profile.skills.value;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const known = new Map(current.items.map((item) => [item.name.toLowerCase(), item]));
    const value: Skills = {
      ...current,
      items: skills.map(
        (name) => known.get(name.toLowerCase()) ?? { name, standing: "core", years: { state: "unanswered" } },
      ),
      languages: current.languages.length ? current.languages : proposed.languages,
    };
    setProblem(null);
    try {
      await confirm.mutateAsync({ baseRevision: profile.revision, write: { section: "skills", value } });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Your skills could not be saved. Try again.");
    }
  }

  return (
    <form noValidate onSubmit={submit} className="grid max-w-[36em] gap-4">
      <ChipInput
        label="Skills on your CV"
        values={skills}
        onChange={setSkills}
        max={150}
        maxLength={60}
        placeholder="Type a skill, then Enter"
        hint="Your AI asks how many years you have with each when a form needs it."
      />
      {proposed.languages.length > 0 && (
        <div className="grid gap-1">
          <span className="text-sm font-medium">Languages</span>
          <p>
            {proposed.languages.map((l, i) => (
              <span key={l.language}>
                {i > 0 && ", "}
                <Bdi>{l.language}</Bdi> <span className="text-muted-foreground">({l.level})</span>
              </span>
            ))}
          </p>
        </div>
      )}
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
      <div>
        <Button type="submit" busy={confirm.isPending} busyLabel="Saving" disabled={!skills.length}>
          Confirm
        </Button>
      </div>
    </form>
  );
}

/** Step two: the app proposes identity and skills from the CV; the user corrects and confirms each. */
export function ConfirmSections({ read, onNext }: { read: CvRead; onNext: () => void }) {
  const profile = useOnboardingProfile();
  const [identity] = useState(() => proposeIdentity(read.sections));
  const [skills] = useState(() => proposeSkills(read.sections));
  const texts = read.sections.filter((s) => (TEXT_SECTIONS as readonly string[]).includes(s.heading) && s.text);

  if (profile.isPending) return <LoadingBlock label="Loading your profile" rows={3} />;
  if (profile.isError)
    return <Alert tone="error">Your profile could not be loaded. Reload the page to try again.</Alert>;

  const confirmed = (section: "identity" | "skills") => profile.data[section].review.state === "confirmed";
  const done = Number(confirmed("identity")) + Number(confirmed("skills"));
  const next = confirmed("identity") ? (confirmed("skills") ? null : "skills") : "identity";
  // The sites have their own step next.
  const gaps = [...new Set(profile.data.gaps.map((g) => g.section))]
    .filter((s) => s !== "sites")
    .filter((s) => s !== "identity" && s !== "skills");

  return (
    <>
      {read.warnings.includes("two_columns_split") && (
        <Alert tone="info">This CV has two columns. They were read one after the other; check the order below.</Alert>
      )}
      <Section title="From your CV" count={`${done} of 2`}>
        <List className="border-t-0">
          <Row
            title="Identity and contact"
            open={next === "identity"}
            status={confirmed("identity") ? "Confirmed" : "1 of 2"}
          >
            <IdentityForm profile={profile.data} proposed={identity} />
          </Row>
          <Row
            title="Skills"
            open={next === "skills"}
            status={confirmed("skills") ? "Confirmed" : next === "skills" ? "2 of 2" : "Waiting"}
          >
            <SkillsForm profile={profile.data} proposed={skills} />
          </Row>
        </List>
      </Section>
      {texts.length > 0 && (
        <Section
          title="Work history"
          hint="Kept with your CV in your data folder. In your first chat your AI turns it into dated jobs and degrees, and asks you to confirm each."
        >
          <List>
            {texts.map((s) => (
              <div key={`${s.heading}-${s.title}`} className="grid gap-2 py-4">
                <h3 className="font-semibold capitalize">{s.title ? s.title.toLowerCase() : s.heading}</h3>
                <ReadText text={s.text} />
              </div>
            ))}
          </List>
        </Section>
      )}
      {gaps.length > 0 && (
        <Section
          title="Still to answer"
          hint="The CV does not say. Your AI asks you about these in your first chat, or you fill them in on the Profile and Rules pages."
        >
          <ul className="grid gap-3">
            {gaps.map((section) => (
              <li key={section}>{GAP_LABELS[section]}</li>
            ))}
          </ul>
        </Section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Note>
          <span className="font-mono">{done}</span> of <span className="font-mono">2</span> confirmed
        </Note>
        <Button variant={next ? "secondary" : "primary"} onClick={onNext}>
          Next: other CVs
        </Button>
      </div>
    </>
  );
}
