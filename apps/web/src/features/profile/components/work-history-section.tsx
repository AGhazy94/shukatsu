import type { Known, WorkHistory, YearMonth } from "@shukatsu/shared/domain";
import type { ReactNode } from "react";
import { EditSection, useSectionEditor } from "@/components/layouts/edit-section";
import { Label, List, Mono } from "@/components/layouts/page";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { CopyField } from "@/components/ui/copy-field";
import { type Profile, useSaveSection } from "../api/profile";
import { ReviewMark } from "./fields";

/** "Mar 2021" */
const month = (value: YearMonth) =>
  new Date(`${value}-15T12:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
const known = (value: Known<YearMonth>) => (value.state === "answered" ? month(value.value) : "");

function Entry({
  title,
  detail,
  dates,
  children,
}: {
  title: string;
  detail: string;
  dates: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-1 py-4">
      <h3 className="font-semibold">
        <Bdi>{title}</Bdi>
      </h3>
      {detail && (
        <p>
          <Bdi>{detail}</Bdi>
        </p>
      )}
      {dates && (
        <p className="text-muted-foreground">
          <Mono>{dates}</Mono>
        </p>
      )}
      {children}
    </div>
  );
}

function Lines({ lines }: { lines: readonly { id: string; text: string }[] }) {
  if (!lines.length) return null;
  return (
    <ul className="mt-1 grid list-disc gap-1 pl-5">
      {lines.map((line) => (
        <li key={line.id}>
          <Bdi>{line.text}</Bdi>
        </li>
      ))}
    </ul>
  );
}

function Group({ label, entries }: { label: string; entries: ReactNode[] }) {
  if (!entries.length) return null;
  return (
    <div className="grid grid-cols-1 gap-2">
      <Label>{label}</Label>
      <List>{entries}</List>
    </div>
  );
}

const joined = (...parts: string[]) => parts.filter(Boolean).join(", ");

function History({ history }: { history: WorkHistory }) {
  return (
    <>
      <Group
        label="Jobs"
        entries={history.jobs.map((job) => (
          <Entry
            key={job.id}
            title={job.title}
            detail={joined(job.company, job.location)}
            dates={`${month(job.start)} to ${job.end.kind === "present" ? "now" : month(job.end.month)}`}
          >
            {job.summary && (
              <p>
                <Bdi>{job.summary}</Bdi>
              </p>
            )}
            <Lines lines={job.achievements} />
          </Entry>
        ))}
      />
      <Group
        label="Projects"
        entries={history.projects.map((project) => (
          <Entry key={project.id} title={project.name} detail={joined(project.role, project.description)} dates="">
            <Lines lines={project.achievements} />
          </Entry>
        ))}
      />
      <Group
        label="Education"
        entries={history.education.map((entry) => (
          <Entry
            key={entry.id}
            title={joined(entry.degree, entry.field)}
            detail={entry.school}
            dates={[
              known(entry.start),
              { graduated: "", in_progress: "now", unknown: "" }[entry.end.kind] ||
                (entry.end.kind === "graduated" ? month(entry.end.month) : ""),
            ]
              .filter(Boolean)
              .join(" to ")}
          />
        ))}
      />
      <Group
        label="Awards and certificates"
        entries={history.achievements.map((entry) => (
          <Entry
            key={entry.id}
            title={entry.title}
            detail={joined(entry.issuer, entry.detail)}
            dates={known(entry.date)}
          />
        ))}
      />
    </>
  );
}

/** Read-only: the entries are long and CVs print them by id, so the user's AI edits them. */
export function WorkHistorySection({ profile }: { profile: Profile }) {
  const editor = useSectionEditor(useSaveSection("workHistory", profile.revision));
  const history = profile.facts.workHistory;
  const review = profile.reviewed.workHistory;
  const empty = Object.values(history).every((entries) => entries.length === 0);
  return (
    <EditSection
      title="Work history"
      editor={editor}
      mark={<ReviewMark review={review} />}
      view={
        <div className="grid grid-cols-1 gap-6">
          {empty ? (
            <p>Nothing here yet. Your AI turns your CV into dated jobs, projects and degrees.</p>
          ) : (
            <History history={history} />
          )}
          <div className="grid gap-2">
            <p>
              {empty ? "Say this to your AI:" : "Your AI edits this part for you. Say this to it, then what to change:"}
            </p>
            <CopyField label="Say this to your AI" value="Update my work history in Shukatsu" />
          </div>
          {!empty && review.state !== "confirmed" && (
            <div>
              <Button variant="secondary" onClick={() => editor.commit(null)} busy={editor.busy} busyLabel="Saving">
                This is right
              </Button>
            </div>
          )}
        </div>
      }
    />
  );
}
