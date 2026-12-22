import type { ComponentType } from "react";
import { createBrowserRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { paths } from "@/config/paths";
import Root, { ErrorBoundary } from "./routes/root";

// Each screen loads on first visit, so the first page doesn't ship every other page's code.
const lazyRoute = (load: () => Promise<{ default: ComponentType }>) => async () => ({
  Component: (await load()).default,
});

const router = createBrowserRouter([
  {
    path: paths.home.path,
    Component: Root,
    ErrorBoundary,
    children: [
      { index: true, lazy: lazyRoute(() => import("./routes/home")) },
      { path: paths.onboarding.path, lazy: lazyRoute(() => import("./routes/onboarding")) },
      { path: paths.today.path, lazy: lazyRoute(() => import("./routes/today")) },
      { path: paths.tracker.path, lazy: lazyRoute(() => import("./routes/tracker")) },
      { path: paths.application.path, lazy: lazyRoute(() => import("./routes/application")) },
      { path: paths.profile.path, lazy: lazyRoute(() => import("./routes/profile")) },
      { path: paths.rules.path, lazy: lazyRoute(() => import("./routes/rules")) },
      { path: paths.answers.path, lazy: lazyRoute(() => import("./routes/answers")) },
      { path: paths.cvs.path, lazy: lazyRoute(() => import("./routes/cvs")) },
      { path: paths.sites.path, lazy: lazyRoute(() => import("./routes/sites")) },
      { path: paths.settings.path, lazy: lazyRoute(() => import("./routes/settings")) },
      { path: "*", lazy: lazyRoute(() => import("./routes/not-found")) },
    ],
  },
  // Vite drops this branch from production builds, so the style guide never ships.
  ...(import.meta.env.DEV
    ? [{ path: paths.dev.designSystem.path, lazy: lazyRoute(() => import("./routes/dev/design-system")) }]
    : []),
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
