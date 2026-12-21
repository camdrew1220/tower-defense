const test = require("node:test");
const assert = require("node:assert");
const G = require("../js/game.js");
const T = require("../js/towers.js");
const E = require("../js/enemies.js");
const W = require("../js/waves.js");
const M = require("../js/map.js");

const BATTLE_IDS = ["nile", "copenhagen", "trafalgar"];

test("every battle has 10 waves of known ships, ending with the flagship", () => {
  for (const id of BATTLE_IDS) {
    const waves = W.getWaves(id);
    assert.strictEqual(waves.length, 10, id);
    waves.forEach((w, i) => {
      w.groups.forEach((g) => assert.ok(E.ENEMY_TYPES[g.type], `${id} wave ${i + 1}: ${g.type}`));
      assert.strictEqual(W.hasBoss(w), i === 9, `${id} wave ${i + 1} flagship`);
    });
  }
});

test("all six ship types appear in every battle", () => {
  for (const id of BATTLE_IDS) {
    const seen = new Set();
    W.getWaves(id).forEach((w) => w.groups.forEach((g) => seen.add(g.type)));
    assert.deepStrictEqual([...seen].sort(), Object.keys(E.ENEMY_TYPES).sort(), id);
  }
});

test("waves get harder: health scaling and ship count rise through a battle, and battles rise in turn", () => {
  const strength = (w) => W.buildSchedule(w).reduce((sum, s) => sum + E.ENEMY_TYPES[s.type].hp * s.hpScale, 0);
  const totals = BATTLE_IDS.map((id) => {
    const waves = W.getWaves(id);
    for (let i = 1; i < waves.length; i++) assert.ok(waves[i].hpScale > waves[i - 1].hpScale, `${id} wave ${i + 1}`);
    assert.ok(strength(waves[9]) > strength(waves[0]) * 5, `${id} last wave much stronger than first`);
    return waves.reduce((sum, w) => sum + strength(w), 0);
  });
  assert.ok(totals[0] < totals[1] && totals[1] < totals[2], "Nile < Copenhagen < Trafalgar");
});

test("longboat flotillas arrive in tight packs with gaps between", () => {
  const sched = W.buildSchedule({ groups: [{ type: "longboat", count: 6, interval: 0.3, delay: 1, bunch: 3, gap: 4 }] });
  assert.deepStrictEqual(sched.map((s) => +s.time.toFixed(2)), [1, 1.3, 1.6, 5.6, 5.9, 6.2]);
});

test("wave preview lists ship types in arrival order with counts and flotillas", () => {
  const wave = { groups: [
    { type: "gunboat", count: 3, interval: 1, delay: 5 },
    { type: "longboat", count: 10, interval: 0.3, delay: 0, bunch: 5, gap: 3 }
  ] };
  assert.deepStrictEqual(W.wavePreview(wave), [
    { type: "longboat", count: 10, flotillas: 2 },
    { type: "gunboat", count: 3, flotillas: 0 }
  ]);
});

test("ships spawn with the wave's health scaling", () => {
  const s = G.createGame("nile");
  s.waveIndex = 8; // so the next wave is the 10th
  G.startNextWave(s);
  for (let t = 0; t < 30; t += 1 / 60) { G.update(s, 1 / 60); s.events.length = 0; }
  const boss = s.enemies.find((e) => e.type === "flagship");
  assert.ok(boss, "flagship has sailed");
  assert.strictEqual(boss.maxHp, Math.round(E.ENEMY_TYPES.flagship.hp * s.waves[9].hpScale));
  assert.ok(boss.boss);
});

test("on The Nile the raider's shortcut saves a good stretch of channel", () => {
  const map = M.createMap("nile");
  assert.ok(map.raiderPath.length < map.path.length * 0.85, `${map.raiderPath.length} vs ${map.path.length}`);
});

test("raider shortcuts are long enough for a fair shot: at least 40% of the channel", () => {
  for (const id of Object.keys(M.BATTLES)) {
    const map = M.createMap(id);
    assert.ok(map.raiderPath.length >= map.path.length * 0.4, `${id}: ${map.raiderPath.length} vs ${map.path.length}`);
  }
});

test("every battle's raider route runs over water only, from channel entry to exit", () => {
  for (const id of Object.keys(M.BATTLES)) checkRaiderRoute(M.createMap(id));
});

function checkRaiderRoute(map) {
  assert.ok(map.raiderPath.length <= map.path.length + 1e-9, map.id);
  const first = map.raiderWaypoints[0], last = map.raiderWaypoints[map.raiderWaypoints.length - 1];
  assert.deepStrictEqual(first, map.def.waypoints[0]);
  assert.deepStrictEqual(last, map.def.waypoints[map.def.waypoints.length - 1]);
  for (let d = 0; d <= map.raiderPath.length; d += 0.05) {
    const p = M.positionAt(map.raiderPath, d);
    const tile = M.tileAt(map, Math.floor(p.x), Math.floor(p.y));
    assert.ok(tile === null || M.isWater(tile), `${map.id}: land at ${p.x.toFixed(2)},${p.y.toFixed(2)}`);
  }
}

test("shortcut falls back to the channel when there is no other water", () => {
  const map = { cols: 4, rows: 3, tiles: ["gggg", "CCCC", "gggg"].map((r) => r.split("")) };
  const wps = M.findShortcut(map, [[-1, 1], [4, 1]]);
  assert.deepStrictEqual(wps, [[-1, 1], [4, 1]]);
});

test("raiders follow the shortcut in battle", () => {
  const s = G.createGame("nile");
  s.waves = [{ groups: [{ type: "raider", count: 1, interval: 1, delay: 0 }], hpScale: 1 }];
  G.startNextWave(s);
  G.update(s, 1 / 60);
  assert.strictEqual(s.enemies[0].path, s.map.raiderPath);
  const time = s.map.raiderPath.length / E.ENEMY_TYPES.raider.speed;
  for (let t = 0; t < time + 1; t += 1 / 60) { G.update(s, 1 / 60); s.events.length = 0; }
  assert.strictEqual(s.lives, 19);
});

test("only batteries that can hit raiders fire on them", () => {
  const raider = { id: 2, alive: true, x: 1, y: 0.5, dist: 1, hp: 50, raider: true, path: { length: 10 } };
  const marines = T.createTower("marines", 1, 0, 0);
  assert.strictEqual(T.findTarget(marines, [raider]), raider);
  T.TOWER_TYPES.__test = Object.assign({}, T.TOWER_TYPES.marines, { id: "__test", hitsRaiders: false });
  try {
    const blind = T.createTower("__test", 3, 0, 0);
    assert.strictEqual(T.findTarget(blind, [raider]), null);
    const gunboat = Object.assign({}, raider, { id: 4, raider: false });
    assert.strictEqual(T.findTarget(blind, [raider, gunboat]), gunboat);
  } finally { delete T.TOWER_TYPES.__test; }
});

test("\"first\" targets the ship closest to slipping past, whatever its route", () => {
  const tower = T.createTower("marines", 1, 0, 0);
  const liner = { id: 2, alive: true, x: 1, y: 0.5, dist: 20, hp: 50, path: { length: 31 } }; // 11 to go
  const raider = { id: 3, alive: true, x: 0.5, y: 1, dist: 14, hp: 50, raider: true, path: { length: 22 } }; // 8 to go
  assert.strictEqual(T.findTarget(tower, [liner, raider]), raider);
});

test("big ships cost more lives when they slip past", () => {
  const s = G.createGame("nile");
  s.waves = [{ groups: [{ type: "liner", count: 1, interval: 1, delay: 0 }, { type: "flagship", count: 1, interval: 1, delay: 0 }], hpScale: 1 }];
  G.startNextWave(s);
  const time = s.map.path.length / E.ENEMY_TYPES.flagship.speed;
  for (let t = 0; t < time + 1; t += 1 / 60) { G.update(s, 1 / 60); s.events.length = 0; }
  assert.strictEqual(s.lives, 20 - E.ENEMY_TYPES.liner.lives - E.ENEMY_TYPES.flagship.lives);
});

test("longboats spread across the channel", () => {
  const map = M.createMap("nile");
  const lanes = new Set();
  for (let id = 1; id <= 9; id++) lanes.add(E.createEnemy("longboat", id, map.path).lane.toFixed(2));
  assert.ok(lanes.size >= 5);
  assert.ok([...lanes].every((l) => Math.abs(+l) <= E.ENEMY_TYPES.longboat.lane + 1e-9));
});

test("only Raiders take the shortcut: every other ship follows the channel", () => {
  for (const id of ["nile", "copenhagen", "trafalgar"]) {
    const s = G.createGame(id);
    s.waves = [{ groups: Object.keys(E.ENEMY_TYPES).map((type) => ({ type, count: 1, interval: 1, delay: 0 })), hpScale: 1 }];
    G.startNextWave(s);
    G.update(s, 1 / 60);
    assert.strictEqual(s.enemies.length, Object.keys(E.ENEMY_TYPES).length);
    for (const e of s.enemies) {
      const expected = E.ENEMY_TYPES[e.type].raider ? s.map.raiderPath : s.map.path;
      assert.strictEqual(e.path, expected, `${id}: ${e.type}`);
    }
    // Sail them all most of the way: non-raiders stay on channel tiles.
    for (let t = 0; t < 30; t += 1 / 60) {
      G.update(s, 1 / 60); s.events.length = 0; s.lives = 20;
      for (const e of s.enemies) {
        if (e.raider) continue;
        const tile = M.tileAt(s.map, Math.floor(e.x), Math.floor(e.y));
        assert.ok(tile === null || tile === M.TILE.CHANNEL || Math.abs(e.lane) > 0, `${id}: ${e.type} off the channel at ${e.x.toFixed(2)},${e.y.toFixed(2)}`);
      }
    }
  }
});
