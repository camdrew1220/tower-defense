// The ship models' pure rules: every ship type has a look, flags follow the
// battle, lanterns follow the night, and a sunk ship goes under in time.
const test = require("node:test");
const assert = require("node:assert");
const ships3d = require("../js/ships3d.js");
const { ENEMY_TYPES } = require("../js/enemies.js");

test("every enemy type has a 3D look with a sensible size", () => {
  for (const type of Object.keys(ENEMY_TYPES)) {
    const look = ships3d.LOOK[type];
    assert.ok(look, type);
    assert.ok(look.len > 0 && look.beam > 0 && look.beam < look.len, type);
    assert.ok(look.mastH >= 0, type);
  }
  assert.ok(ships3d.LOOK.flagship.len > ships3d.LOOK.liner.len, "flagship is the biggest");
  assert.ok(ships3d.LOOK.flagship.mastH > ships3d.LOOK.liner.mastH);
  assert.strictEqual(ships3d.LOOK.longboat.mastH, 0, "longboats are rowed");
});

test("ships fly the flag of the battle's enemy", () => {
  assert.strictEqual(ships3d.nationFor("nile", 1), "france");
  assert.strictEqual(ships3d.nationFor("copenhagen", 5), "denmark");
  const trafalgar = new Set([1, 2, 3, 4, 5, 6].map((id) => ships3d.nationFor("trafalgar", id)));
  assert.deepStrictEqual([...trafalgar].sort(), ["france", "spain"]);
  assert.strictEqual(ships3d.nationFor(undefined, 0), "france", "title flyover default");
});

test("lanterns: the world's night wins, else the Nile darkens over the waves", () => {
  assert.strictEqual(ships3d.nightLevel("trafalgar", { waveIndex: 9, phase: "wave" }, 0.7), 0.7);
  assert.strictEqual(ships3d.nightLevel("nile", { waveIndex: 9 }, 2), 1);
  assert.strictEqual(ships3d.nightLevel("nile", { waveIndex: 0, phase: "wave" }), 0);
  assert.strictEqual(ships3d.nightLevel("nile", { waveIndex: 9, phase: "wave" }), 1);
  const mid = ships3d.nightLevel("nile", { waveIndex: 5, phase: "build" });
  assert.ok(mid > 0 && mid < 1);
  assert.strictEqual(ships3d.nightLevel("copenhagen", { waveIndex: 9, phase: "wave" }), 0);
  assert.strictEqual(ships3d.nightLevel("trafalgar", null), 0);
});

test("a sunk ship lists, goes under and its wreckage clears", () => {
  let lastY = 1;
  for (let t = 0; t <= ships3d.WRECK_TIME + 0.1; t += 0.1) {
    const p = ships3d.sinkPose(t, 3);
    assert.ok(p.y <= lastY + 1e-9, "never rises at " + t);
    assert.ok(Math.abs(p.roll) < 0.8 && Math.abs(p.pitch) < 0.4, "stays upright enough to read");
    lastY = p.y;
  }
  assert.ok(ships3d.sinkPose(ships3d.SINK_TIME, 0).y < -1, "deep enough to vanish");
  assert.ok(ships3d.sinkPose(ships3d.SINK_TIME, 0).hidden);
  assert.ok(!ships3d.sinkPose(1, 0).done && ships3d.sinkPose(ships3d.WRECK_TIME, 0).done);
  assert.ok(ships3d.sinkPose(3, 0).pitch * ships3d.sinkPose(3, 1).pitch < 0, "some go down by the bow, some by the stern");
});
