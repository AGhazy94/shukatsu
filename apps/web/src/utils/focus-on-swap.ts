import { useEffect, useRef } from "react";

const CONTROL =
  "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])";

/** When `state` changes and focus fell to the page with a swapped-out control, focuses `[data-autofocus]` or the first control in the ref. */
export function useFocusOnSwap<T extends HTMLElement>(state: unknown) {
  const ref = useRef<T>(null);
  const last = useRef(state);
  useEffect(() => {
    if (Object.is(last.current, state)) return;
    last.current = state;
    const box = ref.current;
    const active = document.activeElement;
    if (!box || (active && active !== document.body && !box.contains(active))) return;
    (box.querySelector<HTMLElement>("[data-autofocus]") ?? box.querySelector<HTMLElement>(CONTROL))?.focus();
  }, [state]);
  return ref;
}
