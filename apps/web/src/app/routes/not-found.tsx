import { Link as RouterLink } from "react-router";
import { PageHead, Sheet } from "@/components/layouts/page";
import { buttonClass } from "@/components/ui/button";
import { paths } from "@/config/paths";

export default function NotFoundRoute() {
  return (
    <>
      <PageHead title="Page not found">
        <p>There is no page at this address.</p>
      </PageHead>
      <Sheet>
        <RouterLink to={paths.today.path} className={buttonClass("text", "-ml-2 justify-self-start")}>
          Go to Today
        </RouterLink>
      </Sheet>
    </>
  );
}
