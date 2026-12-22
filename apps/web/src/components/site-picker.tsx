import type { SiteId } from "@shukatsu/shared/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { List, Note } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Bdi } from "@/components/ui/bdi";
import { Button } from "@/components/ui/button";
import { Choice } from "@/components/ui/choice";
import { CopyField } from "@/components/ui/copy-field";
import { LoadingBlock } from "@/components/ui/skeleton";
import { callTool } from "@/lib/api-client";
import { hostOf } from "@/lib/format";
import { queryKeys, ToolFailure, useSites } from "@/lib/queries";

/** Turns on exactly these sites for rounds, and every other one off. */
function useSaveSites() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (siteIds: SiteId[]) => {
      const outcome = await callTool("save_sites", { siteIds });
      if ("error" in outcome) throw new ToolFailure(outcome.error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.sites }),
  });
}

/** Every site as one checkbox, ticked only where the user already chose it, saved together. */
export function SitePicker({
  saveLabel,
  onSaved,
  children,
}: {
  saveLabel: string;
  onSaved?: () => void;
  /** Another way on, beside Save. */
  children?: ReactNode;
}) {
  const sites = useSites();
  const save = useSaveSites();
  const [changed, setChanged] = useState<ReadonlyMap<SiteId, boolean>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);

  if (sites.isPending) return <LoadingBlock label="Loading the job sites" rows={4} />;
  if (sites.isError)
    return <Alert tone="error">The job sites could not be loaded. Reload the page to try again.</Alert>;

  const isOn = (id: SiteId, enabled: boolean) => changed.get(id) ?? enabled;
  async function run() {
    const chosen = (sites.data ?? []).filter(({ site }) => isOn(site.id, site.enabled)).map(({ site }) => site.id);
    if (!chosen.length) return setProblem("Tick at least one site, or leave this for later.");
    setProblem(null);
    try {
      await save.mutateAsync(chosen);
      onSaved?.();
    } catch (error) {
      setProblem(
        error instanceof ToolFailure
          ? error.message
          : "Your sites could not be saved. Check that Shukatsu is still running, then try again.",
      );
    }
  }

  return (
    <form
      noValidate
      className="grid grid-cols-1 gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      <fieldset>
        <legend className="sr-only">Job sites</legend>
        <List className="border-t-0">
          {[...sites.data]
            .sort((a, b) => a.site.name.localeCompare(b.site.name))
            .map(({ site, guide }) => (
              <div key={site.id} className="flex flex-wrap items-center justify-between gap-x-4 py-1">
                <Choice
                  type="checkbox"
                  checked={isOn(site.id, site.enabled)}
                  onChange={(event) => {
                    setProblem(null);
                    setChanged(new Map(changed).set(site.id, event.target.checked));
                  }}
                  label={<Bdi>{site.name}</Bdi>}
                />
                <span className="text-muted-foreground text-sm">
                  {guide?.review.state === "approved" ? hostOf(site.homeUrl) : "Its guide needs your review on Sites"}
                </span>
              </div>
            ))}
        </List>
      </fieldset>
      {problem && (
        <Alert tone="error" focusOnMount>
          {problem}
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" busy={save.isPending} busyLabel="Saving">
          {saveLabel}
        </Button>
        {children}
      </div>
    </form>
  );
}

/** How to get a site that is not on the list. */
export function MissingSite() {
  return (
    <>
      <p>
        Your AI reads the site's help pages and forum posts, tests one search, and writes a guide. You review the guide
        on the Sites page before its first round.
      </p>
      <div className="grid gap-2">
        <Note>Say this to your AI, with the site's address:</Note>
        <CopyField value="Add this job site to Shukatsu: https://" label="Say this to your AI, with the address" />
      </div>
    </>
  );
}
