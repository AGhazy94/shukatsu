import { describe, expect, it } from "vitest";
import { proposeIdentity, proposeSkills } from "./cv-proposal.js";

const oneColumn = [
  {
    heading: "contact",
    title: "",
    text: "Mona Ali\nFrontend Engineer · Cairo, Egypt · mona.ali@example.com · +20 100 000 0001",
  },
  { heading: "summary", title: "SUMMARY", text: "Frontend engineer with six years building accessible web apps." },
  { heading: "skills", title: "SKILLS", text: "React, TypeScript, Accessibility, GraphQL, Testing Library" },
  { heading: "languages", title: "LANGUAGES", text: "Arabic (native), English (fluent)" },
] as const;

const twoColumn = [
  {
    heading: "contact",
    title: "",
    text: "Karim Haddad\nkarim.haddad@example.com\n+971 50 000 0002\nDubai, UAE\nlinkedin.com/in/karim-h",
  },
  { heading: "skills", title: "Skills", text: "Node.js\nPostgreSQL\n• Kubernetes\nGo\nnode.js" },
  { heading: "languages", title: "Languages", text: "English (fluent)\nFrench (good)\nالعربية (اللغة الأم)" },
] as const;

describe("proposeIdentity", () => {
  it("reads the name, headline, place, email and phone from a one-line contact block", () => {
    expect(proposeIdentity(oneColumn)).toEqual({
      fullName: "Mona Ali",
      givenName: "Mona",
      familyName: "Ali",
      headline: "Frontend Engineer",
      city: "Cairo, Egypt",
      email: "mona.ali@example.com",
      phone: "+201000000001",
      linkedinUrl: "",
      summary: "Frontend engineer with six years building accessible web apps.",
    });
  });

  it("reads a contact block of one fact per line, and a LinkedIn link without its scheme", () => {
    expect(proposeIdentity(twoColumn)).toMatchObject({
      fullName: "Karim Haddad",
      email: "karim.haddad@example.com",
      phone: "+971500000002",
      city: "Dubai, UAE",
      linkedinUrl: "https://linkedin.com/in/karim-h",
      summary: "",
    });
  });

  it("leaves given and family name for the user when the name is not two words", () => {
    expect(proposeIdentity([{ heading: "contact", title: "", text: "Abdel Rahman Ali" }])).toMatchObject({
      fullName: "Abdel Rahman Ali",
      givenName: "",
      familyName: "",
    });
  });

  it("leaves a phone with no country code empty rather than guess one", () => {
    expect(proposeIdentity([{ heading: "contact", title: "", text: "Omar\n0100 000 0001" }]).phone).toBe("");
  });

  it("proposes nothing from a CV with no contact block", () => {
    expect(proposeIdentity([{ heading: "experience", title: "EXPERIENCE", text: "Engineer, Acme" }])).toEqual({
      fullName: "",
      givenName: "",
      familyName: "",
      headline: "",
      city: "",
      email: "",
      phone: "",
      linkedinUrl: "",
      summary: "",
    });
  });
});

describe("proposeSkills", () => {
  it("splits a comma list and reads language levels", () => {
    expect(proposeSkills(oneColumn)).toEqual({
      skills: ["React", "TypeScript", "Accessibility", "GraphQL", "Testing Library"],
      languages: [
        { language: "Arabic", level: "native" },
        { language: "English", level: "fluent" },
      ],
    });
  });

  it("splits one per line, drops bullets and repeats, and reads “good” as professional", () => {
    expect(proposeSkills(twoColumn)).toEqual({
      skills: ["Node.js", "PostgreSQL", "Kubernetes", "Go"],
      languages: [
        { language: "English", level: "fluent" },
        { language: "French", level: "professional" },
        { language: "العربية", level: "native" },
      ],
    });
  });
});
