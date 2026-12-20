const test = require("node:test");
const assert = require("node:assert");
const G = require("../js/game.js");
const T = require("../js/towers.js");
const E = require("../js/enemies.js");
const W = require("../js/waves.js");

function run(state, seconds, step = 1 / 60) {
  for (let t = 0; t < seconds; t += step) { G.update(state, step); state.events.length = 0; }
}

test("a new battle starts with £150 and 20 lives", () => {
  const s = G.createGame("nile");
  assert.strictEqual(s.money, 150);
  assert.strictEqual(s.lives, 20);
  assert.strictEqual(s.phase, "build");
});

test("building costs prize money and needs a valid tile", () => {
  const s = G.createGame("nile");
  const cost = T.TOWER_TYPES.marines.cost;
  assert.ok(G.buildTower(s, "marines", 4, 3));
  assert.strictEqual(s.money, 150 - cost);
  assert.strictEqual(G.canBuild(s, "marines", 4, 3).ok, false, "occupied");
  assert.strictEqual(G.canBuild(s, "marines", 5, 2).ok, false, "channel");
  s.money = 10;
  assert.strictEqual(G.canBuild(s, "marines", 6, 3).ok, false, "too poor");
  assert.strictEqual(G.buildTower(s, "marines", 6, 3), null);
});

test("selling returns 70% of what was spent", () => {
  const s = G.createGame("nile");
  const t = G.buildTower(s, "marines", 4, 3);
  const before = s.money;
  const refund = G.sellTower(s, t.id);
  assert.strictEqual(refund, Math.floor(T.TOWER_TYPES.marines.cost * 0.7));
  assert.strictEqual(s.money, before + refund);
  assert.strictEqual(s.towers.length, 0);
});

test("an unopposed ship that sails past costs one life", () => {
  const s = G.createGame("nile");
  G.startNextWave(s);
  const ships = W.buildSchedule(s.waves[0]).length;
  const timeToCross = s.map.path.length / E.ENEMY_TYPES.gunboat.speed;
  run(s, timeToCross + 20);
  assert.strictEqual(s.lives, 20 - ships);
  assert.strictEqual(s.phase, "build", "wave over, waiting for the next");
});

test("marines target the ship furthest along by default", () => {
  const tower = T.createTower("marines", 1, 0, 0);
  const a = { id: 2, alive: true, x: 1, y: 0.5, dist: 3, hp: 10 };
  const b = { id: 3, alive: true, x: 0.5, y: 1.5, dist: 5, hp: 50 };
  const far = { id: 4, alive: true, x: 9, y: 9, dist: 9, hp: 50 };
  assert.strictEqual(T.findTarget(tower, [a, b, far]), b);
  tower.targetMode = "last";
  assert.strictEqual(T.findTarget(tower, [a, b, far]), a);
});

test("marines sink ships and earn prize money; clearing a wave pays a bonus", () => {
  const s = G.createGame("nile");
  // Ring the first stretch of channel with marines.
  s.money = 10000;
  [[4, 3], [6, 3], [4, 4], [6, 4], [4, 5], [6, 5], [4, 6], [6, 6]].forEach(([c, r]) => assert.ok(G.buildTower(s, "marines", c, r)));
  const moneyBefore = s.money;
  G.startNextWave(s);
  const ships = W.buildSchedule(s.waves[0]).length;
  const events = [];
  for (let t = 0; t < 60 && s.phase === "wave"; t += 1 / 60) { G.update(s, 1 / 60); events.push(...s.events); s.events.length = 0; }
  assert.strictEqual(s.lives, 20, "no ship got through");
  assert.strictEqual(s.shipsSunk, ships);
  const expected = moneyBefore + ships * E.ENEMY_TYPES.gunboat.reward + W.waveBonus(0);
  assert.strictEqual(s.money, expected);
  assert.ok(events.some((e) => e.type === "fire"));
  assert.ok(events.some((e) => e.type === "sunk"));
  assert.ok(events.some((e) => e.type === "waveCleared"));
});

test("clearing the last wave wins the battle", () => {
  const s = G.createGame("nile");
  s.money = 100000;
  for (let r = 0; r < s.map.rows; r++) for (let c = 0; c < s.map.cols; c++) G.buildTower(s, "longgun", c, r);
  for (let w = 0; w < s.waves.length; w++) {
    assert.ok(G.startNextWave(s));
    for (let t = 0; t < 120 && s.phase === "wave"; t += 1 / 60) { G.update(s, 1 / 60); s.events.length = 0; }
  }
  assert.strictEqual(s.phase, "won");
  assert.strictEqual(G.startNextWave(s), false);
});

test("losing every life loses the battle", () => {
  const s = G.createGame("nile");
  s.lives = 1;
  G.startNextWave(s);
  run(s, 60);
  assert.strictEqual(s.lives, 0);
  assert.strictEqual(s.phase, "lost");
});

test("Copenhagen and Trafalgar battles can be played through", () => {
  for (const id of ["copenhagen", "trafalgar"]) {
    const s = G.createGame(id);
    assert.ok(s.waves.length > 0, id + " has waves");
    assert.ok(G.startNextWave(s));
    for (let i = 0; i < 60 * 120 && s.phase === "wave"; i++) G.update(s, 1 / 60);
    assert.ok(s.lives < G.START_LIVES, id + ": undefended ships sail the whole route and leak");
  }
});

test("the next wave can be sent early for bonus prize money", () => {
  const W = require("../js/waves.js");
  const s = G.createGame("nile");
  assert.strictEqual(G.canCallEarly(s), false);
  G.startNextWave(s);
  assert.strictEqual(G.startNextWave(s), false, "not while ships of this wave are still to come");
  while (s.schedule.length) G.update(s, 1 / 60);
  assert.ok(G.canCallEarly(s));
  const money = s.money, reward = G.earlyReward(s);
  assert.strictEqual(reward, W.waveBonus(0) + W.earlyBonus(0));
  s.events.length = 0;
  assert.ok(G.startNextWave(s));
  assert.strictEqual(s.waveIndex, 1);
  assert.strictEqual(s.money, money + reward);
  assert.ok(s.events.some((e) => e.type === "earlyWave"));
});
