// Fireship dock and Semaphore station: the two batteries new in version 2.
const test = require("node:test");
const assert = require("node:assert");
const G = require("../js/game.js");
const T = require("../js/towers.js");
const E = require("../js/enemies.js");

const STEP = 1 / 60;
function game() { const s = G.createGame("nile"); s.money = 5000; return s; }
// An enemy of `type` placed `dist` tiles along The Nile's channel.
function enemyAt(s, type, dist, extra) {
  const e = E.createEnemy(type, s.nextId++, s.map.path, 1);
  e.dist = dist; E.moveEnemy(e, 0, s.map.path);
  Object.assign(e, extra || {});
  s.enemies.push(e);
  return e;
}
function run(s, seconds, onEvents) {
  for (let t = 0; t < seconds; t += STEP) {
    G.update(s, STEP);
    if (onEvents) onEvents(s.events);
    s.events.length = 0;
  }
}

// ---------- Semaphore station ----------

test("a semaphore boosts range and reload of batteries in its range", () => {
  const s = game();
  const m = G.buildTower(s, "marines", 4, 4);
  const far = G.buildTower(s, "marines", 13, 9);
  G.buildTower(s, "semaphore", 4, 6);
  run(s, STEP);
  assert.strictEqual(m.boost, 0.15);
  assert.ok(Math.abs(m.range - 2.5 * 1.15) < 1e-9);
  assert.strictEqual(far.boost, 0);
  assert.strictEqual(far.range, 2.5);
  // Reload: one second of boosted reloading clears 1.15 s of cooldown.
  m.cooldown = 2;
  T.updateTower(m, 1, [], 1);
  assert.ok(Math.abs(m.cooldown - 0.85) < 1e-9);
});

test("semaphore boosts don't stack: the strongest station applies", () => {
  const s = game();
  const m = G.buildTower(s, "marines", 4, 4);
  const a = G.buildTower(s, "semaphore", 4, 6);
  const b = G.buildTower(s, "semaphore", 2, 3);
  assert.strictEqual(m.boost, 0.15);
  G.upgradeTower(s, b.id);
  assert.strictEqual(m.boost, 0.22);
  assert.strictEqual(m.boostedBy, b.id);
  assert.strictEqual(G.boostedBy(s, m), b);
  // Stations never boost each other or themselves.
  assert.strictEqual(a.boost, 0);
  assert.strictEqual(b.boost, 0);
  const links = G.boostLinks(s);
  assert.deepStrictEqual(links.map((l) => [l.from.id, l.to.id]), [[b.id, m.id]]);
  G.sellTower(s, b.id);
  assert.strictEqual(m.boost, 0.15);
  G.sellTower(s, a.id);
  assert.strictEqual(m.boost, 0);
  assert.strictEqual(m.range, 2.5);
});

test("a boosted battery keeps its boost through an upgrade", () => {
  const s = game();
  const m = G.buildTower(s, "marines", 4, 4);
  G.buildTower(s, "semaphore", 4, 6);
  G.upgradeTower(s, m.id);
  const r2 = require("../js/towers.js").TOWER_TYPES.marines.levels[1].range;
  assert.ok(Math.abs(m.range - r2 * 1.15) < 1e-9);
  assert.strictEqual(m.baseRange, r2);
});

test("a semaphore fires nothing and has no aim", () => {
  const s = game();
  const st = G.buildTower(s, "semaphore", 4, 4);
  enemyAt(s, "gunboat", 6, { speed: 0 });
  let fired = 0;
  run(s, 3, (ev) => { fired += ev.filter((e) => e.type === "fire" && e.towerId === st.id).length; });
  assert.strictEqual(fired, 0);
  assert.strictEqual(T.TOWER_TYPES.semaphore.fires, false);
});

test("a semaphore makes a battery fire more often", () => {
  function shots(withStation) {
    const s = game();
    const m = G.buildTower(s, "marines", 4, 4);
    if (withStation) G.buildTower(s, "semaphore", 4, 6);
    enemyAt(s, "gunboat", 5, { speed: 0, hp: 1e9, maxHp: 1e9 });
    let n = 0;
    run(s, 10, (ev) => { n += ev.filter((e) => e.type === "fire" && e.towerId === m.id).length; });
    return n;
  }
  const plain = shots(false), boosted = shots(true);
  assert.ok(boosted >= plain * 1.12, plain + " vs " + boosted);
});

// ---------- Fireship dock ----------

test("a fireship dock waits until a ship comes within range upstream", () => {
  const s = game();
  const dock = G.buildTower(s, "fireship", 6, 4);
  let launches = 0;
  run(s, 2, (ev) => { launches += ev.filter((e) => e.type === "launch").length; });
  assert.strictEqual(launches, 0, "nothing to attack");
  // A ship already past the dock is out of reach: fireships only sail upstream.
  enemyAt(s, "gunboat", 11, { speed: 0 });
  run(s, 1, (ev) => { launches += ev.filter((e) => e.type === "launch").length; });
  assert.strictEqual(launches, 0, "ship already downstream");
  enemyAt(s, "gunboat", 6, { speed: 0 });
  run(s, STEP * 2, (ev) => { launches += ev.filter((e) => e.type === "launch").length; });
  assert.strictEqual(launches, 1);
  assert.strictEqual(s.fireships.length, 1);
  assert.ok(Math.abs(dock.cooldown - dock.reload) < 0.05);
});

test("a fireship sails against the flow, rams, burns and fire ignores armour", () => {
  const s = game();
  const dock = G.buildTower(s, "fireship", 6, 4);
  const liner = enemyAt(s, "liner", 5, { speed: 0 });
  const events = [];
  run(s, STEP, (ev) => events.push(...ev));
  const f = s.fireships[0];
  const startDist = f.dist;
  run(s, 0.3);
  assert.ok(f.dist < startDist, "sails back up the channel");
  run(s, 3, (ev) => events.push(...ev));
  const ram = events.find((e) => e.type === "ram");
  assert.ok(ram, "rammed");
  assert.strictEqual(ram.enemyId, liner.id);
  assert.ok(events.some((e) => e.type === "ignite" && e.enemyId === liner.id && !e.spread));
  assert.ok(liner.burnTimer > 0);
  G.sellTower(s, dock.id); // no second fireship
  const before = liner.hp;
  run(s, 1);
  // 12 a second through armour 4 (a shot would lose 4 a hit).
  assert.ok(before - liner.hp >= 11, "burned " + (before - liner.hp));
  run(s, 5, (ev) => events.push(...ev));
  assert.strictEqual(liner.burnTimer, 0);
  assert.ok(events.some((e) => e.type === "burnEnd" && e.enemyId === liner.id));
});

test("fire spreads from a rammed ship to ships close by", () => {
  const s = game();
  G.buildTower(s, "fireship", 6, 4);
  const a = enemyAt(s, "gunboat", 5.2, { speed: 0, hp: 500, maxHp: 500 });
  const b = enemyAt(s, "gunboat", 4.6, { speed: 0, hp: 500, maxHp: 500 });
  const far = enemyAt(s, "gunboat", 1, { speed: 0, hp: 500, maxHp: 500 });
  const ignites = [];
  run(s, 3, (ev) => ignites.push(...ev.filter((e) => e.type === "ignite")));
  assert.ok(a.burnTimer > 0 && b.burnTimer > 0);
  assert.ok(ignites.some((e) => e.enemyId === b.id && e.spread), "b caught from a");
  assert.ok(!(far.burnTimer > 0), "fire doesn't reach far ships");
});

test("enemy guns can sink a fireship before it arrives", () => {
  const s = game();
  G.buildTower(s, "fireship", 6, 4);
  // A flagship's guns (45 a second) sink a battered fireship as it closes.
  const flag = enemyAt(s, "flagship", 5, { speed: 0 });
  run(s, STEP);
  s.fireships[0].hp = 15;
  let lost = null, rams = 0;
  run(s, 3, (ev) => ev.forEach((e) => {
    if (e.type === "fireshipLost") lost = lost || e;
    if (e.type === "ram") rams++;
  }));
  assert.ok(lost && lost.shotDown, "shot down");
  assert.strictEqual(rams, 0);
  assert.ok(!(flag.burnTimer > 0));
});

test("a fireship that finds nothing burns out", () => {
  const s = game();
  G.buildTower(s, "fireship", 6, 4);
  const e = enemyAt(s, "gunboat", 6, { speed: 0 });
  run(s, STEP);
  e.alive = false; s.enemies = [];
  let lost = null;
  run(s, 8, (ev) => ev.forEach((x) => { if (x.type === "fireshipLost") lost = x; }));
  assert.ok(lost && !lost.shotDown);
  assert.strictEqual(s.fireships.length, 0);
});

test("fireships cannot touch Raiders", () => {
  const s = game();
  G.buildTower(s, "fireship", 6, 4);
  const r = enemyAt(s, "raider", 0, { speed: 0 });
  r.path = s.map.path; r.dist = 6; E.moveEnemy(r, 0, s.map.path);
  let launches = 0;
  run(s, 2, (ev) => { launches += ev.filter((e) => e.type === "launch").length; });
  assert.strictEqual(launches, 0);
});

test("dock upgrades: faster launches, then bigger fires and two fireships at once", () => {
  const L = T.TOWER_TYPES.fireship.levels;
  assert.ok(L[1].reload < L[0].reload);
  assert.ok(L[2].burn > L[1].burn && L[2].spread > L[1].spread);
  assert.deepStrictEqual(L.map((l) => l.count), [1, 1, 2]);
  const s = game();
  const dock = G.buildTower(s, "fireship", 6, 4);
  G.upgradeTower(s, dock.id); G.upgradeTower(s, dock.id);
  enemyAt(s, "gunboat", 6, { speed: 0 });
  let launches = 0;
  run(s, STEP * 2, (ev) => { launches += ev.filter((e) => e.type === "launch").length; });
  assert.strictEqual(launches, 2);
});

test("burning damage and sinkings go in the dock's Ship's Log and pay prize money", () => {
  const s = game();
  const dock = G.buildTower(s, "fireship", 6, 4);
  enemyAt(s, "gunboat", 5, { speed: 0 });
  const money = s.money;
  let sunk = 0;
  run(s, 10, (ev) => { sunk += ev.filter((e) => e.type === "sunk").length; });
  assert.strictEqual(sunk, 1);
  assert.strictEqual(dock.log.sunk, 1);
  assert.strictEqual(dock.log.damage, 50);
  assert.strictEqual(s.money, money + 8);
});
