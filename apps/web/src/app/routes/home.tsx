import { Navigate } from "react-router";
import { PageHead, Sheet } from "@/components/layouts/page";
import { Alert } from "@/components/ui/alert";
import { LoadingBlock } from "@/components/ui/skeleton";
import { paths } from "@/config/paths";
import { useStatus } from "@/lib/queries";

/** Only `/` redirects: to onboarding until a profile or rules are saved, otherwise to Today. Applications alone do not end the first run. */
export default function HomeRoute() {
  const status = useStatus();
  if (status.data) return <Navigate to={status.data.firstRun ? paths.onboarding.path : paths.today.path} replace />;
  return (
    <>
      <PageHead title="Shukatsu" />
      <Sheet>
        {status.isError ? (
          <Alert tone="error">Shukatsu could not be reached. Reload the page to try again.</Alert>
        ) : (
          <LoadingBlock label="Opening Shukatsu" rows={2} />
        )}
      </Sheet>
    </>
  );
}
