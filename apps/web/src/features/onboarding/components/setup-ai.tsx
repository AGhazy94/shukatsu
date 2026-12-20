import { ArrowSquareOutIcon } from "@phosphor-icons/react";
import { Link as RouterLink } from "react-router";
import { Note, Section } from "@/components/layouts/page";
import { buttonClass } from "@/components/ui/button";
import { CopyField } from "@/components/ui/copy-field";
import { REPOSITORY, releasesUrl } from "@/config/app";
import { paths } from "@/config/paths";
import { useDataFolder } from "@/lib/queries";

// The same install steps as the README, per client.
const CLIENTS = [
  {
    name: "Claude Code",
    steps: [
      { label: "Add the marketplace", command: `claude plugin marketplace add ${REPOSITORY}` },
      { label: "Install the plugin", command: "claude plugin install shukatsu@shukatsu" },
    ],
  },
  {
    name: "Codex",
    steps: [
      { label: "Add the marketplace", command: `codex plugin marketplace add ${REPOSITORY}` },
      { label: "Install the plugin", command: "codex plugin add shukatsu@shukatsu" },
    ],
  },
] as const;

/** Step three: connect an AI client and give it the first thing to say. */
export function SetupAi() {
  const folder = useDataFolder().data?.path ?? "~/Shukatsu";
  return (
    <>
      <Section title="Connect" hint="Run the commands for the app you use in a terminal, then start a new chat in it.">
        {CLIENTS.map((client) => (
          <div key={client.name} className="grid gap-2">
            <h3 className="font-semibold">{client.name}</h3>
            {client.steps.map((step) => (
              <CopyField key={step.label} label={`${client.name}: ${step.label}`} value={step.command} />
            ))}
            {client.name === "Claude Code" && (
              <>
                <Note>
                  To upload your CV to job forms, the session must be allowed to read your data folder. Start it with:
                </Note>
                <CopyField
                  label="Claude Code: Allow reading the data folder"
                  value={`claude --add-dir ${folder} --allowedTools "Read(${folder}/**)"`}
                />
              </>
            )}
          </div>
        ))}
        <div className="grid gap-2">
          <h3 className="font-semibold">Claude desktop app</h3>
          <p>
            Download <span className="font-mono text-[0.875em]">shukatsu-&lt;version&gt;.mcpb</span> from the{" "}
            <a
              href={releasesUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 underline decoration-1 underline-offset-[0.2em] hover:decoration-2"
            >
              Releases page
              <ArrowSquareOutIcon aria-hidden className="size-4" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            , then double-click it.
          </p>
        </div>
      </Section>
      <Section
        title="Your first chat"
        hint="Say this. Your AI reads what you confirmed here and asks only about the rest."
      >
        <CopyField label="First message" value="Set up Shukatsu with me" />
        <Note>Signing in, CAPTCHAs and approving sites stay with you. Your AI never types a password.</Note>
      </Section>
      <div>
        <RouterLink to={paths.today.path} className={buttonClass("primary")}>
          Go to Today
        </RouterLink>
      </div>
    </>
  );
}
