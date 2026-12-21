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

const TYPES = Object.keys(ENEMY_TYPES);
const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

test("damage shows in four steps and only ever gets worse", () => {
  for (const type of TYPES) for (const id of SEEDS.slice(0, 40)) {
    const at = (f) => ships3d.damageLook(f, id, type);
    assert.deepStrictEqual([1, 0.75, 0.74, 0.5, 0.49, 0.25, 0.24, 0].map((f) => at(f).stage), [0, 0, 1, 1, 2, 2, 3, 3], type);
    assert.ok(at(0.8).holes === 0 && at(0.8).falls.length === 0 && at(0.8).fires === 0, "clean above 75%");
    let last = at(1);
    for (let f = 1; f >= 0; f -= 0.02) {
      const d = at(f);
      assert.ok(d.hurt >= last.hurt && d.holes >= last.holes && d.falls.length >= last.falls.length && d.fires >= last.fires, type + " at " + f);
      assert.ok(Math.abs(d.list) < 0.25, "her health bar and flag stay readable");
      last = d;
    }
    if (ships3d.LOOK[type].mastH) assert.ok(at(0.05).falls.length > 0, type + " loses a mast before she is lost");
  }
});

test("damage is the same each time for one ship and differs between ships", () => {
  assert.deepStrictEqual(ships3d.damageLook(0.2, 7, "liner"), ships3d.damageLook(0.2, 7, "liner"));
  const looks = new Set(SEEDS.map((id) => JSON.stringify(ships3d.damageLook(0.2, id, "liner"))));
  assert.ok(looks.size > 50);
});

test("sinking takes as long as the ship is big", () => {
  const range = { longboat: [0.6, 1.3], gunboat: [0.6, 1.3], cutter: [0.6, 1.3], raider: [1, 2], liner: [2, 3], flagship: [3, 4] };
  for (const type of TYPES) for (const id of SEEDS) {
    const { dur } = ships3d.sinkPlan(type, id, false);
    assert.ok(dur >= range[type][0] && dur <= range[type][1], type + " " + dur);
  }
});

test("ships go down in different ways, and magazines rarely explode", () => {
  const styles = (type, burning) => SEEDS.map((id) => ships3d.sinkPlan(type, id, burning).style);
  for (const type of TYPES) assert.ok(new Set(styles(type, false)).size >= 4, type);
  assert.ok(styles("gunboat", true).filter((s) => s === "wreck").length > 60, "burning ships go down burning");
  assert.ok(!styles("gunboat", false).includes("wreck"));
  for (const type of ["gunboat", "cutter", "longboat", "raider"]) assert.ok(!styles(type, false).includes("magazine"), type);
  const share = styles("liner", false).filter((s) => s === "magazine").length / SEEDS.length;
  assert.ok(share > 0.05 && share < 0.25, "liners: " + share);
  assert.deepStrictEqual(ships3d.sinkPlan("liner", 9, true), ships3d.sinkPlan("liner", 9, true));
});

test("a sunk ship never rises, and is gone when her time is up", () => {
  for (const style of ["bow", "stern", "roll", "breakup", "wreck", "magazine"]) {
    const plan = { style, dur: 2, side: 1, boom: style === "magazine" ? 0.14 : 0 };
    let last = ships3d.sinkPose(plan, 0);
    assert.ok(last.depth === 0 && !last.done, "starts where she was hit");
    for (let t = 0; t <= 2.05; t += 0.05) {
      const p = ships3d.sinkPose(plan, t);
      assert.ok(p.depth >= last.depth && p.split >= last.split, style + " at " + t);
      assert.strictEqual(p.done, t >= 2);
      last = p;
    }
    assert.ok(Math.abs(last.depth - 1) < 1e-9 && last.done, style);
  }
});
