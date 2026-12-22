import { apiRoutes } from "@shukatsu/shared";
import { api, markDisconnected, NotConnected, savedKey, saveKey } from "./api-client";

/** Long enough for an open tab to answer, short enough not to hold up a tab that has none. */
const HANDOFF_MS = 300;

/** Where `to=` in the launch link points. `today` goes through `/`, so a first run lands on onboarding. */
function pathFor(to: string | null) {
  if (to === "onboarding") return "/onboarding";
  if (to === "profile" || to === "rules" || to === "sites" || to === "cvs") return `/${to}`;
  if (to === "rules_history") return "/rules?show=history";
  if (to?.startsWith("application:")) return `/tracker/${encodeURIComponent(to.slice("application:".length))}`;
  if (to?.startsWith("cv:")) return `/cvs?cv=${encodeURIComponent(to.slice("cv:".length))}`;
  if (to?.startsWith("site_guide:")) return `/sites?site=${encodeURIComponent(to.slice("site_guide:".length))}`;
  if (to?.startsWith("round:")) return `/today?round=${encodeURIComponent(to.slice("round:".length))}`;
  return "/";
}

const handed = (data: unknown) =>
  typeof data === "object" && data !== null && "key" in data && typeof data.key === "string" ? data.key : null;

/** A new tab has an empty sessionStorage; an open tab of the same origin (port included) hands it the key. */
function askOpenTabs(channel: BroadcastChannel): Promise<string | null> {
  return new Promise((resolve) => {
    const done = (key: string | null) => {
      clearTimeout(timer);
      channel.removeEventListener("message", onMessage);
      resolve(key);
    };
    const onMessage = (event: MessageEvent) => {
      const key = handed(event.data);
      if (key) done(key);
    };
    const timer = setTimeout(() => done(null), HANDOFF_MS);
    channel.addEventListener("message", onMessage);
    channel.postMessage("key?");
  });
}

/**
 * Checks the launch key in `#k=<key>&to=<view>` once, before the app renders, and keeps it in this
 * tab's sessionStorage. The fragment is dropped from the address bar first, so the key is never rendered or logged.
 */
export async function startSession() {
  const channel = new BroadcastChannel("shukatsu-session");
  channel.addEventListener("message", (event) => {
    const key = savedKey();
    if (event.data === "key?" && key) channel.postMessage({ key });
  });
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const key = fragment.get("k");
  if (!key) {
    if (!savedKey()) {
      const fromTab = await askOpenTabs(channel);
      if (fromTab) saveKey(fromTab);
    }
    return;
  }
  window.history.replaceState(null, "", pathFor(fragment.get("to")));
  try {
    const res = await api(apiRoutes.session, { body: { key } });
    if (res.status === 204) saveKey(key);
    else markDisconnected();
  } catch (error) {
    if (!(error instanceof NotConnected)) markDisconnected();
  }
}
