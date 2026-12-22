function withQuery(path: string, query: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) search.set(key, value);
  }
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}

export const paths = {
  home: { path: "/", getHref: () => "/" },
  onboarding: { path: "/onboarding", getHref: () => "/onboarding" },
  today: { path: "/today", getHref: () => "/today" },
  tracker: {
    path: "/tracker",
    getHref: (query: { stage?: string; q?: string } = {}) => withQuery("/tracker", query),
  },
  application: { path: "/tracker/:id", getHref: (id: string) => `/tracker/${encodeURIComponent(id)}` },
  profile: { path: "/profile", getHref: () => "/profile" },
  rules: { path: "/rules", getHref: () => "/rules" },
  answers: { path: "/answers", getHref: () => "/answers" },
  cvs: { path: "/cvs", getHref: () => "/cvs" },
  sites: { path: "/sites", getHref: () => "/sites" },
  settings: { path: "/settings", getHref: () => "/settings" },
  dev: {
    designSystem: { path: "/dev/design-system", getHref: () => "/dev/design-system" },
  },
} as const;

/** The seven-word main nav, in order. */
export const mainNav = [
  { label: "Today", to: paths.today.path },
  { label: "Tracker", to: paths.tracker.path },
  { label: "Profile", to: paths.profile.path },
  { label: "Rules", to: paths.rules.path },
  { label: "Answers", to: paths.answers.path },
  { label: "CVs", to: paths.cvs.path },
  { label: "Sites", to: paths.sites.path },
] as const;
