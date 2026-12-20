import assert from "node:assert/strict";
import { before, test } from "node:test";
import { checkForms, parseForm } from "./form-coverage.mjs";

let rows;
before(async () => {
  rows = await checkForms();
});

const list = (rs) => rs.map((r) => `${r.site} "${r.question}": ${r.answer}`).join("\n");

test("every board site with an apply form is read", () => {
  assert.deepEqual([...new Set(rows.map((r) => r.site))].sort(), ["bayt", "greenhouse", "linkedin", "naukrigulf"]);
});

test("the seed leaves no question a round must fill without its profile fact, résumé file or permission", () => {
  const seedGaps = rows.filter((r) => r.fails && !/^find_answer: /.test(r.answer));
  assert.equal(seedGaps.length, 0, list(seedGaps));
});

test("every question a round must fill has an answer or is the user's", () => {
  const failing = rows.filter((r) => r.fails);
  assert.equal(failing.length, 0, list(failing));
});

test("a form control the reader cannot place fails the check instead of being skipped", () => {
  assert.throws(
    () => parseForm('<form><label>Name <input type="text" name="name"></label><input id="extra" type="text"></form>'),
    /cannot place the control <input id="extra"/,
  );
});
