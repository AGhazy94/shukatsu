import type { IsoDate, ProfileFacts, Rules } from "@shukatsu/shared/domain";
import { type Profile, ProfileSchema } from "@/modules/leads/feed-types";

/** The facts and rules in the shape the feed ranking reads; companies still in force on `today` are excluded. */
export function rankingProfile(
  facts: ProfileFacts,
  rules: Rules,
  sent: { company: string; title: string }[],
  today: IsoDate,
): Profile {
  const remote = rules.places.remote;
  const inPerson = rules.places.inPerson.map((p) => ({ country: p.country, modes: [...p.modes] }));
  const remoteCountries =
    remote.kind === "open_to" ? remote.countries.map((country) => ({ country, modes: ["remote" as const] })) : [];
  const active = rules.avoid.companies.filter((c) => c.status.kind !== "cooldown" || c.status.until >= today);
  return ProfileSchema.parse({
    homeCountry: facts.identity.country.state === "answered" ? facts.identity.country.value : undefined,
    targets: {
      titles: rules.targets.titles.map((t) => ({ name: t.name, wordings: t.wordings, searchAlone: t.searchAlone })),
    },
    skills: {
      inside: facts.skills.items
        .filter((s) => s.standing !== "none")
        .map((s) => s.name)
        .slice(0, 100),
      outside: facts.skills.items
        .filter((s) => s.standing === "none")
        .map((s) => s.name)
        .slice(0, 100),
    },
    locations: [...inPerson, ...remoteCountries].slice(0, 60),
    remoteWorldwide: remote.kind === "anywhere",
    workAuthorization: facts.workRights.authorisedIn,
    salary: {
      floors: rules.pay.floors.slice(0, 20).map((f) => ({
        region: f.scope.kind === "country" ? f.scope.country : "default",
        modes: f.scope.kind === "any" ? ["remote", "hybrid", "onsite"] : [f.scope.mode],
        currency: f.currency,
        min: f.floor,
        period: f.period,
      })),
    },
    exclusions: {
      keywords: [...rules.avoid.keywords, ...rules.avoid.fields].map((e) => e.text.slice(0, 80)).slice(0, 100),
      companies: active
        .filter((c) => c.status.kind !== "former_employer")
        .map((c) => c.name.slice(0, 120))
        .slice(0, 200),
      residencyLocked: rules.places.residencyLocked === "block",
    },
    // The old schema caps these lists; ranking only needs the most recent.
    doNotReapply: sent.slice(-2000).map((j) => ({ company: j.company, title: j.title })),
  });
}
