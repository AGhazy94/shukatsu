import { GearSixIcon, ListIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, ViewTransition } from "react";
import { NavLink, Link as RouterLink, useLocation } from "react-router";
import { buttonClass } from "@/components/ui/button";
import { Logo } from "@/components/ui/logo";
import { Toaster } from "@/components/ui/toast";
import { mainNav, paths } from "@/config/paths";
import { cn } from "@/utils/cn";

const navLinkClass =
  "min-h-control text-muted-foreground hover:text-foreground aria-[current=page]:text-foreground duration-fast ease-standard inline-flex items-center px-2.5 text-control font-medium no-underline transition-colors";

/** Which main nav item the path belongs to; a job's page belongs to Tracker. */
function currentIndex(pathname: string) {
  return mainNav.findIndex(({ to }) => pathname === to || pathname.startsWith(`${to}/`));
}

/** The seven-word nav with one ink indicator that slides to the current item. Weights never change. */
function MainNav() {
  const { pathname } = useLocation();
  const current = currentIndex(pathname);
  const links = useRef<(HTMLAnchorElement | null)[]>([]);
  const ink = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  // Placed without a slide on first paint, on resize and once fonts load; slides on navigation.
  const place = useRef((index: number, still: boolean) => {
    const bar = ink.current;
    const link = links.current[index];
    if (!bar) return;
    bar.style.transition = still ? "none" : "";
    if (!link?.offsetWidth) {
      bar.style.opacity = "0";
      return;
    }
    const pad = Number.parseFloat(getComputedStyle(link).paddingLeft);
    bar.style.opacity = "1";
    bar.style.transform = `translateX(${link.offsetLeft + pad}px) scaleX(${link.offsetWidth - 2 * pad})`;
  }).current;

  useLayoutEffect(() => {
    place(current, !placed.current);
    placed.current = true;
  }, [current, place]);

  useEffect(() => {
    const still = () => place(currentIndex(window.location.pathname), true);
    window.addEventListener("resize", still);
    document.fonts?.ready.then(still);
    return () => window.removeEventListener("resize", still);
  }, [place]);

  return (
    <nav aria-label="Main" className="relative hidden gap-1 min-[60rem]:flex">
      {mainNav.map(({ label, to }, index) => (
        <NavLink
          key={to}
          to={to}
          ref={(node) => {
            links.current[index] = node;
          }}
          className={navLinkClass}
        >
          {label}
        </NavLink>
      ))}
      <span
        ref={ink}
        aria-hidden
        className="bg-foreground duration-base ease-standard pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left opacity-0 transition-[transform,opacity]"
      />
    </nav>
  );
}

/** Below 960px the nav and Settings fold into one menu. */
function Menu() {
  const { pathname } = useLocation();
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (ref.current && pathname) ref.current.open = false;
  }, [pathname]);
  // A click outside or Escape closes it, as a menu would.
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node)) ref.current.open = false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !ref.current?.open) return;
      ref.current.open = false;
      ref.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <details ref={ref} className="relative min-[60rem]:hidden">
      <summary className={buttonClass("secondary", "list-none px-3 [&::-webkit-details-marker]:hidden")}>
        <ListIcon aria-hidden className="size-4.5" />
        Menu
      </summary>
      <nav
        aria-label="Menu"
        className="rounded-control border-rule-strong bg-card absolute top-[calc(100%+0.5rem)] right-0 z-10 grid min-w-52 border px-3 py-2"
      >
        {[...mainNav, { label: "Settings", to: paths.settings.path }].map(({ label, to }) => (
          <NavLink
            key={to}
            to={to}
            // Choosing the screen already open moves nowhere, so the menu closes on the choice itself.
            onClick={() => {
              if (ref.current) ref.current.open = false;
            }}
            className={cn(navLinkClass, "aria-[current=page]:underline aria-[current=page]:decoration-2")}
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </details>
  );
}

type HeaderKind = "app" | "first-run" | "logo-only";

function Header({ kind }: { kind: HeaderKind }) {
  return (
    <header className="border-border bg-background sticky top-0 z-5 border-b [view-transition-name:top]">
      <div className="max-w-shell min-h-header mx-auto flex items-center gap-3 px-4 min-[60rem]:gap-6">
        <RouterLink
          to={paths.today.path}
          aria-label="Shukatsu, go to Today"
          className="min-h-control text-foreground inline-flex shrink-0 items-center"
        >
          <Logo />
        </RouterLink>
        {kind === "first-run" && (
          <span className="text-muted-foreground ml-auto text-right text-sm">Runs on this computer only</span>
        )}
        {kind === "app" && (
          <>
            <MainNav />
            <div className="ml-auto flex items-center gap-1">
              <NavLink
                to={paths.settings.path}
                aria-label="Settings"
                className={buttonClass("icon", "aria-[current=page]:text-foreground hidden min-[60rem]:inline-flex")}
              >
                <GearSixIcon aria-hidden className="size-5" />
              </NavLink>
              <Menu />
            </div>
          </>
        )}
      </div>
    </header>
  );
}

/** Cross-fades main only when the path changes, not when a filter or search changes the query string. */
function useFadeOnPathChange() {
  const { pathname } = useLocation();
  const last = useRef(pathname);
  useEffect(() => {
    last.current = pathname;
  }, [pathname]);
  return last.current !== pathname;
}

export function Shell({ kind, children }: { kind: HeaderKind; children: ReactNode }) {
  const fade = useFadeOnPathChange();
  return (
    <>
      <a
        href="#main"
        className="rounded-control border-foreground bg-card min-h-control absolute -top-16 left-4 z-30 inline-flex items-center border px-4 py-2 focus:top-2"
      >
        Skip to content
      </a>
      <Header kind={kind} />
      <ViewTransition name="main" default="none" update={fade ? "main-fade" : "none"}>
        <main id="main" tabIndex={-1} className="max-w-page lg:max-w-page-wide mx-auto px-4 pt-12 pb-24">
          {children}
        </main>
      </ViewTransition>
      <Toaster />
    </>
  );
}
