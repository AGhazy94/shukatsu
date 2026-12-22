import { describe, expect, it } from "vitest";
import { warningSigns } from "./warning-signs";

const kinds = (text: string) => warningSigns(text).map((s) => s.kind);

describe("signs that a listing may not be a job", () => {
  it("quotes the sentences that say it", () => {
    const text =
      "Contract project, 10+ hours per week.\nThis project helps build and test AI models by having experts solve the same kinds of tasks.\nComplete a voice interview with the AI interviewer about your work.";
    expect(warningSigns(text)).toEqual([
      { kind: "ai_interview", quote: "Complete a voice interview with the AI interviewer about your work" },
      {
        kind: "ai_training_work",
        quote: "This project helps build and test AI models by having experts solve the same kinds of tasks",
      },
    ]);
  });

  it.each([
    ["You will take an AI-led interview of 20 minutes.", "ai_interview"],
    ["Step 2: interview with our AI recruiter, on video.", "ai_interview"],
    ["Rate AI responses and rank them. Paid per task.", "ai_training_work"],
    ["Help us train AI models. Contributors work flexible hours.", "ai_training_work"],
    ["Data annotation for coding prompts, paid hourly.", "ai_training_work"],
  ])("finds %j", (text, kind) => {
    expect(kinds(text)).toEqual([kind]);
  });

  it.each([
    "Design, train and evaluate LLM models for our platform. You will work with domain teams.",
    "Integrate AI tools, including LLMs and generative AI, into business processes.",
    "Build AI agents that interview customers about their needs.",
    "Experience with RAG and evaluating model quality in production.",
    "You will interview candidates and mentor engineers.",
    "Flexible hours, remote, and a panel interview with the team.",
  ])("leaves an ordinary job alone: %j", (text) => {
    expect(kinds(text)).toEqual([]);
  });
});
