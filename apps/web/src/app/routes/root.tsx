import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { PageHead } from "@/components/layouts/page";
import { Shell } from "@/components/layouts/shell";
import { paths } from "@/config/paths";
import { useDisconnected } from "@/lib/api-client";

export default function Root() {
  const disconnected = useDisconnected();
  const { pathname } = useLocation();

  if (disconnected)
    return (
      <Shell kind="logo-only">
        <PageHead title="This window is not connected">
          <p>
            Open Shukatsu again from your AI, or run <code className="font-mono text-[0.875em]">shukatsu open</code>.
          </p>
        </PageHead>
      </Shell>
    );
  return (
    <>
      <Shell kind={pathname === paths.onboarding.path ? "first-run" : "app"}>
        <Outlet />
      </Shell>
      <ScrollRestoration />
    </>
  );
}

export function ErrorBoundary() {
  return (
    <Shell kind="logo-only">
      <PageHead title="Something went wrong">
        <p>Reload the page to try again. Your data is safe in its folder.</p>
      </PageHead>
    </Shell>
  );
}
