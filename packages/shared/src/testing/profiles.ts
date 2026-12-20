// Synthetic profiles for CV tests: every name, company and number is made up.
import type { CvSelection, FactId, ProfileFacts } from "../domain.js";
import { emptyProfileFacts } from "../rules/profile.js";

const yes = <T>(value: T) => ({ state: "answered" as const, value });
const id = (s: string) => `fact_${s.padStart(8, "0")}` as FactId;
const ym = (s: string) => s as never;

type JobInput = {
  key: string;
  title: string;
  company: string;
  location: string;
  start: string;
  end: string | "present";
  bullets: string[];
};

const job = (j: JobInput): ProfileFacts["workHistory"]["jobs"][number] => ({
  id: id(j.key),
  company: j.company,
  title: j.title,
  employmentType: "full_time",
  location: j.location,
  start: ym(j.start),
  end: j.end === "present" ? { kind: "present" } : { kind: "ended", month: ym(j.end) },
  summary: "",
  achievements: j.bullets.map((text, i) => ({ id: id(`${j.key}${i}`), text, skills: [] })),
  skills: [],
});

export type SyntheticProfile = {
  name: string;
  facts: ProfileFacts;
  targetTitle: string;
  language: "en" | "ar";
  /** Every fact the CV prints, in order. */
  selection: CvSelection;
};

function profile(p: {
  fullName: string;
  given: string;
  family: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  linkedin: string;
  headline: string;
  summary: string;
  jobs: JobInput[];
  degree: { key: string; school: string; degree: string; field: string; start: string; end: string };
  skills: string[];
  languages: ProfileFacts["skills"]["languages"];
  project?: { key: string; name: string; url: string; description: string };
  certificate?: { key: string; title: string; issuer: string; date: string };
}): ProfileFacts {
  const facts = emptyProfileFacts();
  facts.identity = {
    ...facts.identity,
    fullName: yes(p.fullName),
    givenName: yes(p.given),
    familyName: yes(p.family),
    email: yes(p.email),
    phone: yes(p.phone),
    city: yes(p.city),
    country: yes(p.country as never),
    linkedinUrl: yes(p.linkedin as never),
    headline: yes(p.headline),
    summary: yes(p.summary),
  };
  facts.workHistory = {
    jobs: p.jobs.map(job),
    projects: p.project
      ? [
          {
            id: id(p.project.key),
            name: p.project.name,
            role: "",
            link: { kind: "url", url: p.project.url as never },
            description: p.project.description,
            achievements: [],
            skills: [],
          },
        ]
      : [],
    education: [
      {
        id: id(p.degree.key),
        school: p.degree.school,
        degree: p.degree.degree,
        field: p.degree.field,
        start: yes(ym(p.degree.start)),
        end: { kind: "graduated", month: ym(p.degree.end) },
        details: "",
      },
    ],
    achievements: p.certificate
      ? [
          {
            id: id(p.certificate.key),
            title: p.certificate.title,
            issuer: p.certificate.issuer,
            date: yes(ym(p.certificate.date)),
            detail: "",
          },
        ]
      : [],
  };
  facts.skills = {
    ...facts.skills,
    items: p.skills.map((name) => ({ name, standing: "core" as const, years: { state: "unanswered" as const } })),
    languages: p.languages,
  };
  return facts;
}

/** Every fact in print order: each job with its bullets, the project, the degree, the certificate. */
export function selectAll(facts: ProfileFacts): CvSelection {
  const asSaved = { kind: "as_saved" } as const;
  const h = facts.workHistory;
  return {
    headline: asSaved,
    summary: asSaved,
    facts: [
      ...h.jobs.flatMap((j) => j.achievements.map((a) => ({ factId: a.id, wording: asSaved }))),
      ...h.projects.map((p) => ({ factId: p.id, wording: asSaved })),
      ...h.education.map((e) => ({ factId: e.id, wording: asSaved })),
      ...h.achievements.map((a) => ({ factId: a.id, wording: asSaved })),
    ],
    skills: facts.skills.items.map((s) => s.name),
  };
}

const mona = profile({
  fullName: "Mona Ali",
  given: "Mona",
  family: "Ali",
  email: "mona.ali@example.com",
  phone: "+201000000001",
  city: "Cairo",
  country: "EG",
  linkedin: "https://www.linkedin.com/in/mona-ali-example",
  headline: "Backend Engineer",
  summary: "Backend engineer who builds payment services in Node.js and PostgreSQL.",
  jobs: [
    {
      key: "nile",
      title: "Senior Backend Engineer",
      company: "Nilewave Labs",
      location: "Cairo",
      start: "2022-01",
      end: "present",
      bullets: ["Moved checkout to a queue; failed orders fell from 2% to 0.3%.", "Led a team of four engineers."],
    },
    {
      key: "delta",
      title: "Backend Engineer",
      company: "Delta Commerce",
      location: "Alexandria",
      start: "2019-03",
      end: "2021-12",
      bullets: ["Built the billing service in Node.js and PostgreSQL."],
    },
  ],
  degree: {
    key: "cu",
    school: "Cairo University",
    degree: "BSc",
    field: "Computer Science",
    start: "2014-09",
    end: "2018-06",
  },
  skills: ["Node.js", "PostgreSQL", "TypeScript", "Redis"],
  languages: [
    { language: "Arabic", level: "native" },
    { language: "English", level: "fluent" },
  ],
  project: {
    key: "queue",
    name: "Open-source job queue",
    url: "https://github.com/example/queue",
    description: "A Postgres-backed job queue used by three companies.",
  },
  certificate: { key: "aws", title: "AWS Certified Developer", issuer: "Amazon Web Services", date: "2023-05" },
});

const karim = profile({
  fullName: "Karim Haddad",
  given: "Karim",
  family: "Haddad",
  email: "karim.haddad@example.com",
  phone: "+971500000002",
  city: "Dubai",
  country: "AE",
  linkedin: "https://www.linkedin.com/in/karim-haddad-example",
  headline: "Staff Engineer",
  summary: "Engineer who keeps payment systems up through peak sales.",
  jobs: [
    {
      key: "falcon",
      title: "Staff Backend Engineer",
      company: "Falcon Pay",
      location: "Dubai",
      start: "2021-02",
      end: "present",
      bullets: ["Split the ledger into four services with no downtime.", "Cut p99 latency from 900 ms to 120 ms."],
    },
    {
      key: "souq",
      title: "Senior Engineer",
      company: "Souqline",
      location: "Riyadh",
      start: "2017-06",
      end: "2021-01",
      bullets: ["Ran the order pipeline at 4,000 orders a minute."],
    },
    {
      key: "gulf",
      title: "Software Engineer",
      company: "Gulf Data Systems",
      location: "Doha",
      start: "2014-01",
      end: "2017-05",
      bullets: ["Wrote the reporting API in Go."],
    },
  ],
  degree: {
    key: "aub",
    school: "American University of Beirut",
    degree: "BE",
    field: "Computer Engineering",
    start: "2009-09",
    end: "2013-06",
  },
  skills: ["Go", "Kubernetes", "PostgreSQL", "Kafka"],
  languages: [
    { language: "English", level: "fluent" },
    { language: "French", level: "professional" },
  ],
});

// An English CV for someone whose name is written in Arabic.
const layla = profile({
  fullName: "ليلى حسن",
  given: "ليلى",
  family: "حسن",
  email: "layla.hassan@example.com",
  phone: "+966500000003",
  city: "Riyadh",
  country: "SA",
  linkedin: "https://www.linkedin.com/in/layla-hassan-example",
  headline: "Data Engineer",
  summary: "Data engineer who builds sales forecasts for retail chains.",
  jobs: [
    {
      key: "tamr",
      title: "Data Engineer",
      company: "Tamr Retail",
      location: "Riyadh",
      start: "2020-04",
      end: "present",
      bullets: ["Rewrote the weekly forecast in dbt; it runs in ten minutes instead of two hours."],
    },
  ],
  degree: {
    key: "ksu",
    school: "King Saud University",
    degree: "BSc",
    field: "Statistics",
    start: "2015-09",
    end: "2019-06",
  },
  skills: ["SQL", "dbt", "Python"],
  languages: [
    { language: "Arabic", level: "native" },
    { language: "English", level: "professional" },
  ],
});

// A CV written in Arabic.
const omar = profile({
  fullName: "عمر خالد",
  given: "عمر",
  family: "خالد",
  email: "omar.khaled@example.com",
  phone: "+201000000004",
  city: "الإسكندرية",
  country: "EG",
  linkedin: "https://www.linkedin.com/in/omar-khaled-example",
  headline: "مهندس برمجيات",
  summary: "مهندس برمجيات يبني أنظمة الفواتير منذ ست سنوات.",
  jobs: [
    {
      key: "fawry",
      title: "مهندس برمجيات أول",
      company: "شركة النيل للمدفوعات",
      location: "القاهرة",
      start: "2021-07",
      end: "present",
      bullets: ["نقلت نظام الفواتير إلى خوادم جديدة دون توقف."],
    },
  ],
  degree: {
    key: "alex",
    school: "جامعة الإسكندرية",
    degree: "بكالوريوس",
    field: "هندسة الحاسبات",
    start: "2012-09",
    end: "2016-06",
  },
  skills: ["Java", "PostgreSQL"],
  languages: [
    { language: "العربية", level: "native" },
    { language: "الإنجليزية", level: "fluent" },
  ],
});

export const SYNTHETIC_PROFILES: readonly SyntheticProfile[] = [
  { name: "mona", facts: mona, targetTitle: "Backend Engineer", language: "en", selection: selectAll(mona) },
  { name: "karim", facts: karim, targetTitle: "Staff Engineer", language: "en", selection: selectAll(karim) },
  { name: "layla", facts: layla, targetTitle: "Data Engineer", language: "en", selection: selectAll(layla) },
  { name: "omar", facts: omar, targetTitle: "مهندس برمجيات", language: "ar", selection: selectAll(omar) },
];
