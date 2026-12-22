import type { IsoDate, Rules, RulesVersionRecord } from "@shukatsu/shared/domain";
import { matchAvoidList } from "@shukatsu/shared/rules/avoid";
import { AVOID_LIST_LABELS, companyStatusText, describeRulesChange } from "@shukatsu/shared/rules/rules-history";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { List, PageHead, Section, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { LoadingBlock } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { clockTime, longDate } from "@/lib/format";
import { useRules } from "@/lib/queries";
import { scrollOnMount } from "@/utils/scroll-on-mount";
import { useRulesHistory } from "../api/rules";
import {
  ApplyModeSection,
  AvoidSection,
  EmploymentSection,
  LanguagesSection,
  OtherRoleSection,
  PaySection,
  PlacesSection,
  StackSection,
  TitlesSection,
  WritingSection,
  YearsSection,
} from "./rule-sections";

const PLACE_TEXT = {
  title: "the title",
  company: "the company name",
  posting: "the posting text",
  form_questions: "a form question",
} as const;

/** Runs the shared avoid-list matcher on a pasted posting, exactly as a round screens one. */
function AvoidPreview({ rules }: { rules: Rules }) {
  const [job, setJob] = useState({ title: "", company: "", text: "" });
  const empty = !job.title.trim() && !job.company.trim() && !job.text.trim();
  const match = matchAvoidList(
    rules.avoid,
    {
      title: job.title,
      employer: job.company.trim()
        ? { kind: "named", name: job.company.trim() }
        : { kind: "hidden", shownAs: "Not given" },
      postingText: job.text,
      formQuestions: [],
    },
    new Date().toLocaleDateString("en-CA") as IsoDate,
  );
  const blockedBy = [...new Set(match.clear.map((hit) => hit.entry))];
  const listed = match.company.kind === "listed" ? match.company.name : null;

  return (
    <Section title="Check a posting" hint="Paste a posting to see what your avoid list does with it. Nothing is saved.">
      <div className="grid max-w-[42em] gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Job title"
            name="check-title"
            dir="auto"
            value={job.title}
            onChange={(e) => setJob({ ...job, title: e.target.value })}
          />
          <Field
            label="Company"
            name="check-company"
            dir="auto"
            value={job.company}
            onChange={(e) => setJob({ ...job, company: e.target.value })}
          />
        </div>
        <Textarea
          label="Posting text"
          name="check-text"
          dir="auto"
          rows={5}
          value={job.text}
          onChange={(e) => setJob({ ...job, text: e.target.value })}
        />
        <div role="status" aria-live="polite" className="grid gap-2">
          {empty ? null : blockedBy.length || listed ? (
            <div className="border-destructive grid gap-1 border-l-2 pl-4">
              <p className="font-semibold">
                This posting would be blocked by: {[...(listed ? [listed] : []), ...blockedBy].join(", ")}
              </p>
              <ul className="text-muted-foreground text-sm">
                {match.company.kind === "listed" && (
                  <li>
                    <Bdi>{match.company.name}</Bdi> is on your avoided companies:{" "}
                    {companyStatusText(match.company.status)}.
                  </li>
                )}
                {match.clear.map((hit) => (
                  <li key={`${hit.list}-${hit.entry}-${hit.foundIn}`}>
                    “<Bdi>{hit.entry}</Bdi>” from avoided {AVOID_LIST_LABELS[hit.list]}, found in{" "}
                    {PLACE_TEXT[hit.foundIn]}.
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p>Nothing on your avoid list blocks this posting.</p>
          )}
          {!empty && match.unclear.length > 0 && (
            <p className="text-muted-foreground text-sm">
              Your AI would ask you about: {[...new Set(match.unclear.map((hit) => `“${hit.entry}”`))].join(", ")},
              found only inside a longer word.
            </p>
          )}
        </div>
      </div>
    </Section>
  );
}

const SHOWN = 5;

function History({ versions, focused }: { versions: RulesVersionRecord[]; focused: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? versions : versions.slice(0, SHOWN);
  return (
    <Section ref={focused ? scrollOnMount : undefined} title="History of changes" count={versions.length}>
      <List className="border-t-0">
        {shown.map((v) => {
          const before = versions.find((o) => o.version === v.version - 1)?.rules ?? null;
          return (
            <div key={v.version} className="grid gap-x-8 gap-y-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <p className="text-muted-foreground font-mono text-sm">
                <time dateTime={v.createdAt}>
                  {longDate(v.createdAt)}
                  <br />
                  {clockTime(v.createdAt)}
                </time>{" "}
                · v{v.version}
              </p>
              <div className="grid gap-1">
                <ul>
                  {describeRulesChange(v.changeKind === "first" ? null : before, v.rules).map((line) => (
                    <li key={line}>
                      <Bdi>{line}</Bdi>
                    </li>
                  ))}
                </ul>
                <p className="text-muted-foreground text-sm">
                  {v.source === "app" ? (
                    "Changed by you in the app"
                  ) : (
                    <>
                      By your AI, after you said: “<Bdi>{v.note}</Bdi>”
                    </>
                  )}
                  {v.changeKind === "loosens" && " · loosens the rules"}
                </p>
              </div>
            </div>
          );
        })}
      </List>
      {versions.length > SHOWN && !all && (
        <div>
          <Button variant="text" onClick={() => setAll(true)}>
            Show {versions.length - SHOWN} earlier changes
          </Button>
        </div>
      )}
    </Section>
  );
}

export function RulesPage() {
  const rules = useRules();
  const history = useRulesHistory();
  const [params] = useSearchParams();
  const set = rules.data?.state === "set" ? rules.data : null;
  return (
    <>
      <PageHead title="Rules">
        {set ? (
          <p>
            Your AI only applies inside these. Rules are at <b className="font-semibold">version {set.version}</b>
            {"; "}every application records the version it was screened under.
          </p>
        ) : (
          <p>
            Your AI only applies inside these: the titles you want, places and work modes, pay floors, an avoid list and
            how it may apply.
          </p>
        )}
      </PageHead>
      <Sheet>
        {rules.isPending ? (
          <LoadingBlock label="Loading your rules" rows={4} />
        ) : rules.isError ? (
          <Alert tone="error">Your rules could not be loaded. Reload the page to try again.</Alert>
        ) : !set ? (
          <EmptyState title="No rules yet">
            <p>
              Your AI sets them with you during setup, and they appear here. Every change is kept as a new version, so
              each application records the rules it was screened under.
            </p>
          </EmptyState>
        ) : (
          <>
            <TitlesSection rules={set.rules} version={set.version} />
            <EmploymentSection rules={set.rules} version={set.version} />
            <YearsSection rules={set.rules} version={set.version} />
            <OtherRoleSection rules={set.rules} version={set.version} />
            <StackSection rules={set.rules} version={set.version} />
            <LanguagesSection rules={set.rules} version={set.version} />
            <PlacesSection rules={set.rules} version={set.version} />
            <PaySection rules={set.rules} version={set.version} />
            <AvoidSection rules={set.rules} version={set.version} />
            <AvoidPreview rules={set.rules} />
            <ApplyModeSection rules={set.rules} version={set.version} />
            <WritingSection rules={set.rules} version={set.version} />
            {history.isError ? (
              <Alert tone="error">The history of changes could not be loaded. Reload the page to try again.</Alert>
            ) : history.data ? (
              <History versions={history.data} focused={params.get("show") === "history"} />
            ) : (
              <LoadingBlock label="Loading the history of changes" rows={2} />
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
