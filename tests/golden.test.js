// The rules must play out exactly as recorded: same shots, hits, kills, leaks,
// prize money and wave results, step for step. See tests/golden.js.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const { run, FILE } = require("./golden.js");

test("scripted battles play out exactly as recorded", () => {
  const want = JSON.parse(fs.readFileSync(FILE, "utf8")), got = run();
  assert.deepStrictEqual(Object.keys(got), Object.keys(want));
  for (const k of Object.keys(want)) assert.deepStrictEqual(got[k], want[k], k);
});
