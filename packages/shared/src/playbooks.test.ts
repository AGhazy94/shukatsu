import { expect, it } from "vitest";
import { DEFAULT_APPLY_MODE } from "./domain";
import { playbooks } from "./playbooks.generated";

it("setup recommends the apply mode the Rules screen marks as the default", () => {
  expect(playbooks.setup).toContain(`For apply mode recommend \`${DEFAULT_APPLY_MODE}\``);
});
