import { describe, expect, it } from "vitest";
import { linksThatPick, resumeForTitle } from "./resume";

const cv = (id: string, titles: string[], isDefault = false) => ({ id, titles, isDefault });
const front = cv("front", ["Frontend", "React", "UI Engineer"], true);
const full = cv("full", ["Full Stack", "Software Engineer"]);
const ai = cv("ai", ["AI", "LLM"]);
const fde = cv("fde", ["Forward Deployed"]);
const all = [front, full, ai, fde];
const pick = (title: string, cvs = all) => {
  const r = resumeForTitle(title, cvs);
  return r && [r.cv.id, r.because];
};

describe("the résumé for a job title", () => {
  it.each([
    ["AI Engineer", "ai", "AI"],
    ["AI Automation Specialist, Riyadh", "ai", "AI"],
    ["Lead GenAI Engineer", "ai", "AI"],
    ["Senior Front-End Developer (React/Node)", "front", "Frontend"],
    ["Senior Software Engineer", "full", "Software Engineer"],
  ])("%s goes with the file linked to it", (title, id, word) => {
    expect(pick(title)).toEqual([id, { kind: "title", words: word }]);
  });

  it("takes the longest link in the title, then the first", () => {
    expect(pick("Full Stack AI Engineer")?.[0]).toBe("full");
    expect(pick("AI Forward Deployed Engineer")?.[0]).toBe("fde");
    expect(pick("React / AI Engineer")?.[0]).toBe("front");
  });

  it("counts Full Stack as more than a one-word link, however the title spells it", () => {
    for (const title of ["AI Full Stack Engineer", "AI Full-Stack Developer", "Senior AI/Fullstack Engineer"])
      expect(pick(title)?.[0], title).toBe("full");
    const product = cv("product", ["Product Engineer"]);
    expect(pick("Full Stack Product Engineer", [...all, product])?.[0]).toBe("product");
  });

  it("lets the specialty after a plain Software Engineer decide", () => {
    expect(pick("Staff Software Engineer - Frontend")?.[0]).toBe("front");
    expect(pick("Senior Software Engineer – AI & Cloud Applications")?.[0]).toBe("ai");
    expect(pick("Senior Software Engineer - Cairo")?.[0]).toBe("full");
    expect(pick("Full Stack Engineer - AI team")?.[0]).toBe("full");
  });

  it("matches a link by all its words, a dash or brackets in it included", () => {
    const odd = [front, cv("ai", ["Software Engineer - AI", "Engineer (LLM)"])];
    expect(pick("Mechanical Engineer", odd)).toEqual(["front", { kind: "default" }]);
    expect(pick("Software Engineer", odd)).toEqual(["front", { kind: "default" }]);
    expect(pick("Software Engineer - AI", odd)?.[0]).toBe("ai");
  });

  it("takes the CV later in the list when two hold the same words", () => {
    expect(pick("AI Engineer", [cv("old", ["AI"]), cv("new", ["AI"])])?.[0]).toBe("new");
  });

  it("reads the brackets only when nothing outside them is linked", () => {
    expect(pick("Senior Engineer - Front End")).toEqual(["front", { kind: "title", words: "Frontend" }]);
    expect(pick("Specialist (LLM)")).toEqual(["ai", { kind: "title", words: "LLM" }]);
    expect(pick("Frontend Engineer (AI team)")?.[0]).toBe("front");
  });

  it("matches whole words only", () => {
    expect(pick("Maintenance Engineer", [ai, front])).toEqual(["front", { kind: "default" }]);
  });

  it("falls back to the default, and to nothing when there is none", () => {
    expect(pick("Data Analyst")).toEqual(["front", { kind: "default" }]);
    expect(pick("Data Analyst", [ai])).toBeNull();
    expect(pick("AI Engineer", [])).toBeNull();
  });

  it("does not depend on the order of the files when the links differ", () => {
    for (const title of ["Full Stack AI Engineer", "AI Forward Deployed Engineer", "Frontend Engineer (AI)"])
      expect(pick(title, [...all].reverse())).toEqual(pick(title));
  });
});

describe("the words that send a file", () => {
  it("are all of its links when no other file has them", () => {
    expect(linksThatPick(ai, all)).toEqual({ picks: ["AI", "LLM"], taken: [] });
    expect(linksThatPick(cv("bare", []), all)).toEqual({ picks: [], taken: [] });
  });

  it("leave out a link another file wins, spelled the same way or not", () => {
    const late = cv("late", ["Front-End", "Vue"]);
    const files = [...all, late];
    expect(linksThatPick(front, files)).toEqual({
      picks: ["React", "UI Engineer"],
      taken: [{ words: "Frontend", by: late }],
    });
    expect(linksThatPick(late, files).taken).toEqual([]);
    expect(pick("Front-End Developer", files)?.[0]).toBe("late");
  });
});
