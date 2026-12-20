// Balance guards: a headless player (tests/bot.js) plays whole battles.
// If a change to ships, batteries or waves breaks these, re-tune with
// `node tests/bot.js`, which prints every battle against every plan.
const test = require("node:test");
const assert = require("node:assert");
const bot = require("./bot.js");

test("every battle can be won with a sensible mix of batteries", () => {
  for (const id of ["nile", "copenhagen", "trafalgar"]) {
    const r = bot.play(id, "heavy", { victory: id !== "nile" });
    assert.ok(r.won, id + " lost at wave " + r.wave);
  }
});

test("The Nile can be won with Royal Marines alone, but not without losses", () => {
  const r = bot.play("nile", "marines");
  assert.ok(r.won, "lost at wave " + r.wave);
  assert.ok(r.lives < 20, "marines alone lost no lives");
});

test("Trafalgar cannot be won with Royal Marines alone", () => {
  assert.strictEqual(bot.play("trafalgar", "marines", { victory: true }).won, false);
});
