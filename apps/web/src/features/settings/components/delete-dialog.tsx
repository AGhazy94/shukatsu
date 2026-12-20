import { type DataFolderInfo, DELETE_EVERYTHING_PHRASE } from "@shukatsu/shared";
import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { Mono, Note } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { controlClass } from "@/components/ui/control";
import { Dialog, DialogActions } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { paths } from "@/config/paths";
import { cn } from "@/utils/cn";
import { useDeleteEverything } from "../api/data";

export function DeleteEverythingDialog({
  open,
  onClose,
  folder,
}: {
  open: boolean;
  onClose: () => void;
  folder: DataFolderInfo | undefined;
}) {
  const [typed, setTyped] = useState("");
  const remove = useDeleteEverything();
  const navigate = useNavigate();
  const inputId = useId();
  const hintId = useId();
  const matches = typed.trim().toLowerCase() === DELETE_EVERYTHING_PHRASE;

  function close() {
    setTyped("");
    remove.reset();
    onClose();
  }

  async function confirm() {
    try {
      await remove.mutateAsync();
      close();
      toast("Everything was deleted");
      navigate(paths.onboarding.path);
    } catch {
      // The alert below says so; the dialog stays open to try again.
    }
  }

  return (
    <Dialog open={open} onClose={close} title="Delete everything?">
      <p>
        This removes your profile, rules, answers,{" "}
        {folder ? (
          <>
            <Mono>{folder.applications}</Mono> applications
          </>
        ) : (
          "every application"
        )}
        , CVs and saved postings from this computer. There is no copy anywhere else and it cannot be undone.
      </p>
      <div className="grid gap-1">
        <label htmlFor={inputId}>
          Type <b className="font-semibold">{DELETE_EVERYTHING_PHRASE}</b> to confirm
        </label>
        <input
          id={inputId}
          value={typed}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={hintId}
          onChange={(event) => setTyped(event.target.value)}
          className={cn(controlClass, "h-control")}
        />
        <Note>
          <span id={hintId}>The delete button stays off until the words match.</span>
        </Note>
      </div>
      {remove.isError && <Alert tone="error">Nothing was deleted: the request failed. Try again.</Alert>}
      <DialogActions>
        <Button variant="secondary" onClick={close}>
          Cancel
        </Button>
        <Button variant="seal" disabled={!matches} busy={remove.isPending} busyLabel="Deleting…" onClick={confirm}>
          Delete everything
        </Button>
      </DialogActions>
    </Dialog>
  );
}
