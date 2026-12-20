import { type HTMLAttributes, type ReactNode, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChipInput } from "@/components/ui/chip-input";
import { Choice } from "@/components/ui/choice";
import { CopyField } from "@/components/ui/copy-field";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { LoadingBlock } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { setTheme, type Theme, useTheme } from "@/lib/theme";

const colorRoles = [
  ["background", "bg-background"],
  ["foreground", "bg-foreground"],
  ["card", "bg-card"],
  ["muted", "bg-muted"],
  ["muted-foreground", "bg-muted-foreground"],
  ["border", "bg-border"],
  ["rule-strong", "bg-rule-strong"],
  ["primary", "bg-primary"],
  ["primary-hover", "bg-primary-hover"],
  ["seal", "bg-seal"],
  ["seal-hover", "bg-seal-hover"],
  ["success", "bg-success"],
  ["destructive", "bg-destructive"],
] as const;

const stages: BadgeTone[] = ["saved", "applied", "assessment", "interview", "offer", "rejected", "withdrawn"];

/** A raised panel for the samples; the app itself groups with hairlines, not boxes. */
function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-card border-border bg-card text-card-foreground border p-6 ${className ?? ""}`}
      {...props}
    />
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Dev-only living style guide: every token and component in both themes. Not routed in production builds. */
export default function DesignSystemRoute() {
  const theme = useTheme();
  const [chips, setChips] = useState(["TypeScript", "React"]);
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <main className="mx-auto grid max-w-4xl gap-10 px-4 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Design system</h1>
          <p className="text-muted-foreground text-sm">
            Tokens live in src/styles/tokens.css; rules in design-system/MASTER.md.
          </p>
        </div>
        <fieldset className="flex gap-2">
          <legend className="sr-only">Theme</legend>
          {(["system", "light", "dark"] as const satisfies Theme[]).map((option) => (
            <Button
              key={option}
              variant={theme === option ? "primary" : "secondary"}
              aria-pressed={theme === option}
              onClick={() => setTheme(option)}
            >
              {option}
            </Button>
          ))}
        </fieldset>
      </header>

      <Section title="Color roles">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {colorRoles.map(([name, swatch]) => (
            <div key={name} className="border-border rounded-control flex items-center gap-3 border p-2">
              <span className={`border-border rounded-control size-10 shrink-0 border ${swatch}`} />
              <code className="text-sm">{name}</code>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Typography">
        <Card className="grid gap-2">
          <p className="text-3xl font-semibold">Display 3xl / semibold</p>
          <p className="text-2xl font-semibold">Page title 2xl / semibold</p>
          <p className="text-lg font-semibold">Section title lg / semibold</p>
          <p className="text-base">Body base / regular: the quick brown fox applies to forty jobs.</p>
          <p className="text-muted-foreground text-sm">Supporting sm / muted foreground</p>
        </Card>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="text">Text</Button>
          <Button variant="seal">Seal</Button>
          <Button variant="seal-text">Seal text</Button>
          <Button busy busyLabel="Saving…">
            Save
          </Button>
          <Button disabled>Disabled</Button>
        </div>
      </Section>

      <Section title="Fields">
        <Card className="grid gap-4 sm:grid-cols-3">
          <Field label="Email" name="ds-email" type="email" placeholder="you@example.com" />
          <Field label="Password" name="ds-password" type="password" hint="At least 12 characters." />
          <Field label="Company" name="ds-company" defaultValue="Acme" error="Company is required" />
        </Card>
      </Section>

      <Section title="More form controls">
        <Card className="grid gap-4 sm:grid-cols-2">
          <Select label="Stage" options={stages.map((stage) => ({ value: stage, label: stage }))} />
          <Textarea label="Summary" name="ds-summary" hint="Up to 2,000 characters." />
          <ChipInput label="Skills you want to use" values={chips} onChange={setChips} />
          <div className="grid content-start gap-1">
            <Choice type="checkbox" label="Remote from anywhere" defaultChecked />
            <Choice name="ds-mode" label="Ask each time" defaultChecked />
            <Choice name="ds-mode" label="Always" />
          </div>
          <div className="sm:col-span-2">
            <CopyField label="Command" value="shukatsu open" />
          </div>
        </Card>
      </Section>

      <Section title="States and overlays">
        <Card className="grid gap-4">
          <LoadingBlock label="Loading example" rows={2} />
          <EmptyState title="No applications yet">
            <p>Empty states say what will appear and what to do next.</p>
          </EmptyState>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => setDialogOpen(true)}>
              Open dialog
            </Button>
          </div>
          <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} title="Dialog">
            <p>Native modal dialog: focus is trapped and Escape closes it.</p>
            <DialogActions>
              <Button variant="secondary" onClick={() => setDialogOpen(false)}>
                Close
              </Button>
            </DialogActions>
          </Dialog>
        </Card>
      </Section>

      <Section title="Alerts">
        <div className="grid gap-3">
          <Alert tone="info">Saved to your computer.</Alert>
          <Alert tone="success">Application saved.</Alert>
          <Alert tone="error">The export could not be read. Choose a file Shukatsu exported.</Alert>
        </div>
      </Section>

      <Section title="Stage badges">
        <div className="flex flex-wrap gap-2">
          {stages.map((stage) => (
            <Badge key={stage} tone={stage}>
              {stage}
            </Badge>
          ))}
        </div>
      </Section>
    </main>
  );
}
