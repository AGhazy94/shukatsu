import { useEffect, useSyncExternalStore } from "react";

type Message = { id: number; text: string };
let current: Message | null = null;
const listeners = new Set<() => void>();

function set(next: Message | null) {
  current = next;
  for (const listener of listeners) listener();
}

/** Shows one short status line at the foot of the page; a newer one replaces it. */
export function toast(text: string) {
  set({ id: Date.now(), text });
}

export function Toaster() {
  const message = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => set(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);

  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-5 z-20 flex justify-center px-4">
      {message && (
        <p
          key={message.id}
          className="rounded-control bg-foreground text-background animate-fade-in max-w-full px-4 py-2.5 text-sm"
        >
          {message.text}
        </p>
      )}
    </div>
  );
}
