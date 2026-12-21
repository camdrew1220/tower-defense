const test = require("node:test");
const assert = require("node:assert");
const C = require("../js/controls.js");
const G = require("../js/game.js");
const T = require("../js/towers.js");
const M = require("../js/map.js");

test("keyboard: Space pauses, S signals, Esc cancels, F speeds up", () => {
  assert.deepStrictEqual(C.keyAction(" "), { action: "pause" });
  assert.deepStrictEqual(C.keyAction("s"), { action: "signal" });
  assert.deepStrictEqual(C.keyAction("S"), { action: "signal" });
  assert.deepStrictEqual(C.keyAction("Escape"), { action: "cancel" });
  assert.deepStrictEqual(C.keyAction("f"), { action: "speed" });
  assert.deepStrictEqual(C.keyAction("r"), { action: "camera" });
  assert.deepStrictEqual(C.keyAction("R"), { action: "camera" });
  assert.strictEqual(C.keyAction("q"), null);
});

test("keyboard: number keys pick the battery with that key", () => {
  Object.keys(T.TOWER_TYPES).forEach((id) => {
    assert.deepStrictEqual(C.keyAction(String(T.TOWER_TYPES[id].key)), { action: "pick", type: id });
  });
});

test("battle list follows the campaign order and starts with The Nile open", () => {
  const list = C.battleList();
  assert.deepStrictEqual(list.map((b) => b.id), C.battleOrder());
  assert.strictEqual(list[0].id, "nile");
  assert.strictEqual(list[0].unlocked, true);
  list.forEach((b) => { assert.ok(b.name); assert.strictEqual(typeof b.stars, "number"); });
  assert.strictEqual(C.nextBattleId("nile"), list[1] ? list[1].id : null);
  assert.strictEqual(C.nextBattleId(list[list.length - 1].id), null);
});

test("stars: 3 with no lives lost, 2 with 10 or more, 1 for any win", () => {
  assert.strictEqual(C.starsFor(G.START_LIVES, true), 3);
  assert.strictEqual(C.starsFor(12, true), 2);
  assert.strictEqual(C.starsFor(3, true), 1);
});

test("battery panel numbers: refund is 70% of spend, modes cover all four", () => {
  const s = G.createGame("nile");
  const t = G.buildTower(s, "marines", 4, 3);
  const info = C.towerInfo(s, t);
  assert.strictEqual(info.refund, Math.floor(t.spent * 0.7));
  assert.deepStrictEqual(info.modes, ["first", "last", "strongest", "closest"]);
  assert.ok(C.setTargetMode(s, t, "strongest"));
  assert.strictEqual(t.targetMode, "strongest");
  assert.strictEqual(C.setTargetMode(s, t, "sideways"), false);
});

test("wave preview lists the next wave's ships", () => {
  const s = G.createGame("nile");
  const E = require("../js/enemies.js");
  const W = require("../js/waves.js");
  const p = C.wavePreview(s, E, W);
  assert.ok(p.length > 0);
  p.forEach((row) => { assert.ok(row.count > 0); assert.ok(row.name); });
  assert.ok(M.BATTLES.nile);
});

test("panel rows: every battery has a range row; shooters can be aimed, others not", () => {
  const s = G.createGame("nile", { unlocked: ["victory"] });
  Object.keys(T.TOWER_TYPES).forEach((type, i) => {
    const def = T.TOWER_TYPES[type];
    const tower = T.createTower(type, 100 + i, 0, 0);
    const info = C.towerInfo(s, tower);
    assert.strictEqual(info.stats[0][0], "Range", type);
    if (def.fires === false) assert.deepStrictEqual(info.modes, [], type);
    const shop = C.shopInfo(type);
    assert.ok(shop.name && shop.meta && shop.stats.length, type);
    if (def.levels.length > 1) assert.ok(info.upgradeChanges.length > 0, type + " upgrade changes something");
  });
});

test("panel rows show a semaphore boost on range and reload", () => {
  const s = G.createGame("nile");
  const tower = T.createTower("marines", 1, 0, 0);
  tower.boost = 0.15;
  const rows = Object.fromEntries(C.towerInfo(s, tower).stats);
  assert.match(rows.Range, /\+15%/);
  assert.match(rows.Reload, /\+15%/);
  assert.strictEqual(rows.Raiders, "Yes");
  const lv = T.TOWER_TYPES.marines.levels;
  assert.ok(C.towerInfo(s, tower).upgradeChanges.some((c) => c === "Damage " + lv[0].damage + " \u2192 " + lv[1].damage));
});

test("a booster battery shows its boost and has no aim or Raiders row", () => {
  const fake = { id: "booster", name: "Booster", key: "9", cost: 1, fires: false, levels: [{ range: 2, boost: 0.15 }, { range: 2.5, boost: 0.22, upgradeCost: 1 }] };
  T.TOWER_TYPES.booster = fake;
  try {
    const s = G.createGame("nile");
    const tower = { id: 1, type: "booster", level: 1, range: 2, spent: 1 };
    const info = C.towerInfo(s, tower);
    assert.deepStrictEqual(info.modes, []);
    assert.deepStrictEqual(info.stats.map((r) => r[0]), ["Range", "Boost"]);
    assert.deepStrictEqual(info.upgradeChanges, ["Range 2 \u2192 2.5", "Boost +15% range and reload \u2192 +22% range and reload"]);
  } finally { delete T.TOWER_TYPES.booster; }
});

test("the battle layout fits the window and keeps the battlefield 20:12", () => {
  for (const [w, h] of [[1024, 768], [1280, 680], [1440, 790], [1440, 900], [1512, 860], [1728, 1000], [1920, 1080], [1920, 700], [2560, 1300]]) {
    const L = C.hudLayout(w, h), at = w + "x" + h;
    assert.ok(!L.stacked, at);
    assert.ok(Math.abs(L.fieldW / L.fieldH - 20 / 12) < 0.01, at + " shape");
    assert.ok(L.fieldW + L.side <= w, at + " width");
    assert.ok(L.bar + L.fieldH + L.strip <= h, at + " height");
    assert.ok(L.fieldW > L.side * 2, at + " the battlefield dominates");
  }
  assert.ok(C.hudLayout(800, 1100).stacked);
});

test("tooltips stay in the window and off their target", () => {
  const targets = [[1150, 80, 1430, 140], [1150, 720, 1430, 780], [10, 10, 60, 50], [1300, 10, 1430, 60], [600, 700, 700, 780]];
  for (const [left, top, right, bottom] of targets) for (const side of ["left", "below", "above", "right"]) {
    const p = C.placeBox({ left, top, right, bottom }, 280, 180, 1440, 790, side);
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + 280 <= 1440 && p.y + 180 <= 790);
    assert.ok(p.x + 280 <= left || p.x >= right || p.y + 180 <= top || p.y >= bottom, "clear of the target");
  }
});

test("the upgrade preview shows the next level's numbers and leaves the battery alone", () => {
  const s = G.createGame("nile");
  s.money = 1000;
  let t = null;
  for (let r = 0; r < s.map.rows && !t; r++) for (let c = 0; c < s.map.cols && !t; c++) t = G.buildTower(s, "longgun", c, r);
  const before = JSON.stringify(t);
  const info = C.towerInfo(s, t);
  assert.strictEqual(JSON.stringify(t), before);
  const next = Object.fromEntries(info.nextStats);
  G.upgradeTower(s, t.id);
  assert.deepStrictEqual(Object.fromEntries(C.towerInfo(s, t).stats), next);
  G.upgradeTower(s, t.id);
  assert.deepStrictEqual(C.towerInfo(s, t).nextStats, []);
});
