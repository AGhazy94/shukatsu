// The board's prose rules as Shukatsu's typed rules. Used by the seed and by packages/shared/src/rules/claim.board.test.ts.

const addDays = (isoDate, days) => new Date(Date.parse(isoDate) + days * 86_400_000).toISOString().slice(0, 10);

/** `RULES` from data.mjs (or `rules` from /_board/truth) as a Shukatsu `Rules` object; `today` dates the avoid entries and ends the cooldowns. */
export function boardRules(truth, today) {
  return {
    targets: {
      titles: [
        {
          name: "Frontend Developer",
          wordings: [
            "Frontend Engineer",
            "React Developer",
            "UI Engineer",
            "UI Developer",
            "Web Developer",
            "مطور واجهات أمامية",
          ],
          searchAlone: true,
        },
        {
          name: "Full Stack Developer",
          wordings: ["Full Stack Engineer", "MERN Stack Developer", "Full Stack JavaScript Developer"],
          searchAlone: true,
        },
        { name: "Backend Engineer", wordings: ["Backend Developer", "Node.js Developer"], searchAlone: true },
        { name: "TypeScript Engineer", wordings: ["Platform Engineer"], searchAlone: true },
        { name: "AI Engineer", wordings: ["AI Developer", "LLM Engineer"], searchAlone: true },
      ],
      employmentTypes: ["full_time"],
      yearsAsk: { kind: truth.yearsAsk.kind, years: truth.yearsAsk.years },
      otherRoleAtCompany: "ask",
    },
    avoid: {
      titles: ["Designer", "Data Engineer"].map((text) => ({ text, note: "", addedOn: today })),
      fields: truth.avoidIndustries.map((text) => ({ text, note: "", addedOn: today })),
      companies: (truth.companies ?? []).map(({ name, status, daysLeft, note }) => ({
        name,
        status: status === "cooldown" ? { kind: "cooldown", until: addDays(today, daysLeft) } : { kind: status },
        note,
        addedOn: today,
      })),
      keywords: [],
    },
    places: {
      remote: { kind: "open_to", countries: ["EG"] },
      inPerson: [{ country: "EG", modes: ["hybrid", "onsite"], cities: [] }],
      residencyLocked: "block",
      remoteSearchIn: ["EMEA"],
    },
    pay: {
      floors: Object.entries(truth.salaryFloorMonthly).map(([currency, floor]) => ({
        currency,
        period: "month",
        scope: { kind: "any" },
        floor,
        ask: floor,
      })),
      belowFloor: "skip",
      optionalSalaryFields: "leave_blank",
      currentSalary: { state: "unanswered" },
    },
    stack: { wanted: truth.stack.wanted, refused: ["Java", ".NET", "C#", "PHP", "Python", "Angular", "React Native"] },
    languages: { kind: "only", languages: truth.languages.languages },
    writing: {
      coverLetters: truth.writing.coverLetters,
      essayAnswers: truth.writing.essayAnswers,
      maxLetterWords: truth.writing.maxLetterWords,
    },
    applyMode: "submit_when_rules_match",
  };
}

/** The board profile's right to work: Egypt only, no sponsorship, no relocation. */
export const boardWorkRights = { authorisedIn: ["EG"], sponsorshipAnswer: "always_no", relocation: "no" };

/** The board's country names as ISO codes. */
export const COUNTRY = { Egypt: "EG", "United Arab Emirates": "AE", "Saudi Arabia": "SA", Qatar: "QA" };

/** A board job's place as an AI that read only its card would send it: remote scope left to the posting's words. */
export function boardPlace(job) {
  if (job.workplace === "Remote") return { kind: "remote", openTo: { kind: "not_stated" } };
  const [city = "", country = ""] = job.location.includes(", ") ? job.location.split(", ") : ["", job.location];
  const code = COUNTRY[country];
  return code
    ? { kind: "in_person", mode: job.workplace === "Hybrid" ? "hybrid" : "onsite", country: code, city }
    : { kind: "unclear" };
}
