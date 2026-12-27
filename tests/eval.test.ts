import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compare, parseCsv, pearson, readHuman, type Result } from "../eval/lib";
import { tooShortScore } from "../lib/checks";
import { LIMITS, OpeningSchema } from "../lib/types";

test("CSV handles quotes, commas, line breaks, CRLF and a BOM", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n\r\n'), [{ a: 'x, "y"\nz', b: "2" }]);
});

test("correlation is right, and n/a when it cannot be computed", () => {
  assert.ok(
    Math.abs(
      pearson([
        [1, 2],
        [2, 4],
        [3, 6],
      ])! - 1,
    ) < 1e-9,
  );
  assert.ok(
    Math.abs(
      pearson([
        [1, 3],
        [2, 2],
        [3, 1],
      ])! + 1,
    ) < 1e-9,
  );
  assert.equal(
    pearson([
      [1, 1],
      [2, 2],
    ]),
    null,
  );
  assert.equal(
    pearson([
      [2, 1],
      [2, 2],
      [2, 3],
    ]),
    null,
  );
});

test("blank human scores are skipped and bad ones are refused", () => {
  assert.deepEqual(readHuman({ human_score_logic: "3", human_score_impact: "" }), { logic: 3 });
  assert.throws(() => readHuman({ rebuttal_id: "S1", human_score_logic: "7" }), /0 to 4/);
});

test("differences are AI minus human, and discarded scores are left out", () => {
  const score = tooShortScore("", ["O1", "O2", "O3"]);
  const results: Result[] = [
    { id: "a", score, human: { logic: 2 } },
    { id: "b", score: { ...score, logic: { ...score.logic, discarded: true } }, human: { logic: 4 } },
  ];
  const c = compare(results, ["logic"])!;
  assert.deepEqual([c.n, c.bias, c.error, c.withinOne], [1, -2, 2, 0]);
});

test("bundled samples are valid and each has an opening", () => {
  const rows = parseCsv(readFileSync("eval/rebuttals.csv", "utf8"));
  const openings = JSON.parse(readFileSync("eval/openings.json", "utf8"));
  assert.equal(rows.length, 6);
  for (const r of rows) {
    assert.ok(r.rebuttal_text.length <= LIMITS.rebuttal);
    OpeningSchema.parse(openings[r.motion].opening);
  }
});
