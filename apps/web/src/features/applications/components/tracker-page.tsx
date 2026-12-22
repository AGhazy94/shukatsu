import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import type { ApplicationRow } from "@shukatsu/shared";
import { STAGES, type Stage, StageSchema } from "@shukatsu/shared/domain";
import { useEffect, useId, useState } from "react";
import { Link as RouterLink, useSearchParams } from "react-router";
import { Item, List, Mono, PageHead, Section, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { controlClass } from "@/components/ui/control";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingBlock } from "@/components/ui/skeleton";
import { paths } from "@/config/paths";
import { appliedDate, dayTime, longDate } from "@/lib/format";
import { useApplications } from "@/lib/queries";
import { cn } from "@/utils/cn";
import { type RowAction, RowActionDialog, RowActions } from "./row-actions";
import { STAGE_LABELS, StageTag } from "./stage";

const linkClass = "font-semibold underline decoration-1 underline-offset-[0.2em] hover:decoration-2";
const rowHover =
  "duration-fast ease-standard transition-colors [@media(hover:hover)]:hover:bg-muted [@media(hover:hover)]:hover:shadow-[-0.75rem_0_0_var(--muted),0.75rem_0_0_var(--muted)]";

function Deadline({ row }: { row: ApplicationRow }) {
  if (row.deadline.kind === "none") return <span className="text-muted-foreground">None</span>;
  return <Mono>{dayTime(row.deadline.at)}</Mono>;
}

/** Says which date it is: the day applied, or the last change of a job not applied to yet. */
function RowDate({ row, dateClass }: { row: ApplicationRow; dateClass?: string }) {
  return (
    <span className="text-muted-foreground">
      {row.appliedAt ? "Applied" : "Updated"}{" "}
      <Mono className={dateClass}>{row.appliedAt ? appliedDate(row.appliedAt) : longDate(row.updatedAt)}</Mono>
    </span>
  );
}

/** Search and stage filter, kept in the URL; typing waits a beat before it rewrites the URL. */
function Filters() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const searchId = useId();
  const stageId = useId();

  useEffect(() => {
    if ((params.get("q") ?? "") === q.trim()) return;
    const timer = setTimeout(() => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (q.trim()) next.set("q", q.trim());
          else next.delete("q");
          return next;
        },
        { replace: true },
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [q, params, setParams]);

  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
      <div className="grid gap-1">
        <label htmlFor={searchId} className="text-label text-muted-foreground uppercase">
          Search company or title
        </label>
        <div className="relative">
          <MagnifyingGlassIcon
            aria-hidden
            className="text-muted-foreground pointer-events-none absolute top-3.5 left-3 size-4.5"
          />
          <input
            id={searchId}
            type="search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            className={cn(controlClass, "h-control pl-10")}
          />
        </div>
      </div>
      <div className="grid gap-1">
        <label htmlFor={stageId} className="text-label text-muted-foreground uppercase">
          Stage
        </label>
        <select
          id={stageId}
          value={params.get("stage") ?? ""}
          onChange={(event) =>
            setParams(
              (prev) => {
                const next = new URLSearchParams(prev);
                if (event.target.value) next.set("stage", event.target.value);
                else next.delete("stage");
                return next;
              },
              { replace: true },
            )
          }
          className={cn(controlClass, "h-control cursor-pointer")}
        >
          <option value="">Every stage</option>
          {STAGES.map((stage) => (
            <option key={stage} value={stage}>
              {STAGE_LABELS[stage]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

type Act = (action: RowAction) => void;

function Table({ rows, onAct }: { rows: ApplicationRow[]; onAct: Act }) {
  return (
    <table className="hidden w-full border-collapse md:table">
      <thead>
        <tr className="text-label text-muted-foreground text-left uppercase">
          <th className="border-foreground border-b pr-4 pb-1 font-semibold">Company and title</th>
          <th className="border-foreground border-b pr-4 pb-1 font-semibold">Stage</th>
          <th className="border-foreground border-b pr-4 pb-1 font-semibold">Deadline</th>
          <th className="border-foreground border-b pr-4 pb-1 text-right font-semibold">Date</th>
          <th className="border-foreground border-b pb-1">
            <span className="sr-only">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className={cn("group", rowHover)}>
            <td className="border-border border-b py-2 pr-4 align-top">
              <RouterLink to={paths.application.getHref(row.id)} className={linkClass}>
                <Bdi>{row.title}</Bdi>
              </RouterLink>
              <div className="text-muted-foreground text-sm">
                <Bdi>{row.company}</Bdi>
              </div>
            </td>
            <td className="border-border border-b py-2 pr-4 align-top">
              <StageTag stage={row.stage} />
            </td>
            <td className="border-border border-b py-2 pr-4 align-top text-sm">
              <Deadline row={row} />
            </td>
            <td className="border-border border-b py-2 pr-4 text-right align-top text-sm whitespace-nowrap">
              <RowDate row={row} dateClass="block" />
            </td>
            <td className="border-border w-0 border-b py-0 align-middle whitespace-nowrap">
              <RowActions row={row} onAct={onAct} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Stacked({ rows, onAct }: { rows: ApplicationRow[]; onAct: Act }) {
  return (
    <List className="md:hidden">
      {rows.map((row) => (
        <Item key={row.id} className="group">
          <RouterLink to={paths.application.getHref(row.id)} className={cn(linkClass, "justify-self-start")}>
            <Bdi>{row.title}</Bdi>
          </RouterLink>
          <div className="text-muted-foreground text-sm">
            <Bdi>{row.company}</Bdi>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <StageTag stage={row.stage} />
            <RowDate row={row} />
            {row.deadline.kind === "due" && (
              <span className="text-muted-foreground">
                Deadline <Mono>{dayTime(row.deadline.at)}</Mono>
              </span>
            )}
          </div>
          <div className="-ml-2">
            <RowActions row={row} onAct={onAct} />
          </div>
        </Item>
      ))}
    </List>
  );
}

export function TrackerPage() {
  const [params] = useSearchParams();
  const parsedStage = StageSchema.safeParse(params.get("stage"));
  const stage: Stage | undefined = parsedStage.success ? parsedStage.data : undefined;
  const q = params.get("q")?.trim() || undefined;
  const applications = useApplications({ stage, q });
  const filtered = Boolean(stage || q);
  const [action, setAction] = useState<RowAction | null>(null);

  return (
    <>
      <PageHead title="Tracker">
        <p>Every application, its stage and its saved posting.</p>
      </PageHead>
      <Sheet>
        <Filters />
        <Section title="Applications" count={applications.data?.length}>
          {applications.isPending ? (
            <LoadingBlock label="Loading applications" rows={4} />
          ) : applications.isError ? (
            <Alert tone="error">The applications could not be loaded. Reload the page to try again.</Alert>
          ) : applications.data.length === 0 ? (
            filtered ? (
              <EmptyState title="Nothing matches">
                <p>Try fewer words, or every stage.</p>
              </EmptyState>
            ) : (
              <EmptyState title="No applications yet">
                <p>
                  When your AI saves a job or applies to one, it appears here with its stage and a copy of the posting.
                </p>
              </EmptyState>
            )
          ) : (
            <div>
              <Table rows={applications.data} onAct={setAction} />
              <Stacked rows={applications.data} onAct={setAction} />
            </div>
          )}
        </Section>
      </Sheet>
      <RowActionDialog action={action} onClose={() => setAction(null)} />
    </>
  );
}
