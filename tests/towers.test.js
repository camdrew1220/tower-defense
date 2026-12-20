const test = require("node:test");
const assert = require("node:assert");
const G = require("../js/game.js");
const T = require("../js/towers.js");

function run(state, seconds, step = 1 / 60) {
  for (let t = 0; t < seconds; t += step) { G.update(state, step); state.events.length = 0; }
}
function ship(id, x, y, extra) {
  return Object.assign({ id, type: "gunboat", alive: true, x, y, dist: 0, speed: 0, hp: 500, maxHp: 500, reward: 5 }, extra);
}

test("every battery has a key, a blurb and three levels that get stronger", () => {
  const keys = new Set();
  for (const [id, def] of Object.entries(T.TOWER_TYPES)) {
    assert.ok(def.name && def.blurb && def.cost > 0, id);
    keys.add(def.key);
    assert.strictEqual(def.levels.length, 3, id);
    for (let i = 1; i < 3; i++) {
      const a = def.levels[i - 1], b = def.levels[i];
      assert.ok(b.upgradeCost > 0, id + " upgrade cost");
      if (def.support) assert.ok(b.boost > a.boost && b.range >= a.range, id + " level " + (i + 1));
      else assert.ok(b.damage >= a.damage && b.range >= a.range && b.reload <= a.reload, id + " level " + (i + 1));
    }
  }
  assert.deepStrictEqual([...keys].sort(), ["1", "2", "3", "4", "5", "6", "7"]);
});

test("upgrading costs money, raises stats and counts toward the sale price", () => {
  const s = G.createGame("nile");
  s.money = 1000;
  const t = G.buildTower(s, "longgun", 4, 3);
  const cost2 = T.upgradeCost(t);
  assert.strictEqual(t.level, 1);
  assert.ok(G.upgradeTower(s, t.id));
  assert.strictEqual(t.level, 2);
  assert.strictEqual(t.damage, T.TOWER_TYPES.longgun.levels[1].damage);
  assert.ok(G.upgradeTower(s, t.id));
  assert.strictEqual(t.level, 3);
  assert.strictEqual(T.upgradeCost(t), null);
  assert.strictEqual(G.upgradeTower(s, t.id), false, "no level 4");
  const spent = T.TOWER_TYPES.longgun.cost + cost2 + T.TOWER_TYPES.longgun.levels[2].upgradeCost;
  assert.strictEqual(s.money, 1000 - spent);
  assert.strictEqual(G.sellTower(s, t.id), Math.floor(spent * 0.7));
});

test("upgrading is refused without enough prize money", () => {
  const s = G.createGame("nile");
  const t = G.buildTower(s, "marines", 4, 3);
  s.money = 1;
  assert.strictEqual(G.canUpgrade(s, t.id).ok, false);
  assert.strictEqual(G.upgradeTower(s, t.id), false);
  assert.strictEqual(t.level, 1);
});

test("targeting modes: first, last, strongest, closest", () => {
  const tower = T.createTower("longgun", 1, 5, 5);
  const a = ship(2, 6.5, 5.5, { dist: 9, hp: 10 });
  const b = ship(3, 5.5, 6.0, { dist: 2, hp: 90 });
  const c = ship(4, 8.5, 5.5, { dist: 5, hp: 40 });
  const s = { towers: [tower] };
  const pick = (m) => { assert.ok(G.setTargetMode(s, 1, m)); return T.findTarget(tower, [a, b, c]); };
  assert.strictEqual(pick("first"), a);
  assert.strictEqual(pick("last"), b);
  assert.strictEqual(pick("strongest"), b);
  assert.strictEqual(pick("closest"), b);
  assert.strictEqual(G.setTargetMode(s, 1, "nonsense"), false);
  assert.strictEqual(T.nextMode("closest"), "first");
});

test("only marines, long guns and Victory can hit Raiders", () => {
  const raider = ship(9, 5.5, 5.5, { type: "raider" });
  const can = Object.keys(T.TOWER_TYPES).filter((k) => T.findTarget(T.createTower(k, 1, 5, 5), [raider]));
  assert.deepStrictEqual(can.sort(), ["longgun", "marines", "victory"]);
});

test("carronade shot splashes nearby ships", () => {
  const s = G.createGame("nile");
  G.buildTower(s, "carronade", 4, 3);
  // Ships with speed 0 sit at fixed distances along the channel.
  const a = ship(100, 0, 0, { dist: 6.6 });  // aimed at, (5.5, 3.1)
  const b = ship(101, 0, 0, { dist: 6.0 });  // 0.6 tiles from it
  const far = ship(102, 0, 0, { dist: 10 }); // out of the burst
  s.enemies.push(a, b, far);
  let burst = false;
  for (let i = 0; i < 120 && a.hp === 500; i++) {
    G.update(s, 1 / 60);
    burst = burst || s.events.some((e) => e.type === "burst");
    s.events.length = 0;
  }
  assert.ok(a.hp < 500, "target hit");
  assert.ok(b.hp < 500, "neighbour splashed");
  assert.ok(b.hp > a.hp, "splash is weaker than a direct hit");
  assert.strictEqual(far.hp, 500, "distant ship untouched");
  assert.ok(burst);
});

test("chain shot slows ships, and the slow wears off", () => {
  const s = G.createGame("nile");
  G.buildTower(s, "chainshot", 4, 3);
  G.startNextWave(s);
  let slowed = null;
  for (let i = 0; i < 60 * 30 && !slowed; i++) {
    G.update(s, 1 / 60); s.events.length = 0;
    slowed = s.enemies.find((e) => e.slowTimer > 0);
  }
  assert.ok(slowed, "a ship was slowed");
  assert.ok(slowed.slowFactor < 1);
  const d0 = slowed.dist; G.update(s, 0.1);
  const slowStep = slowed.dist - d0;
  assert.ok(Math.abs(slowStep - slowed.speed * 0.1 * slowed.slowFactor) < 1e-9);
});

test("HMS Victory is locked until earned, moors on water, and only one per battle", () => {
  const s = G.createGame("nile");
  s.money = 2000;
  assert.match(G.canBuild(s, "victory", 6, 9).reason, /unlocked/);
  const u = G.createGame("nile", { unlocked: ["victory"] });
  u.money = 2000;
  assert.strictEqual(G.canBuild(u, "victory", 4, 3).ok, false, "not on land");
  assert.strictEqual(G.canBuild(u, "victory", 10, 0).ok, false, "not far from the channel");
  assert.strictEqual(G.canBuild(u, "marines", 6, 9).ok, false, "land batteries stay on land");
  const v = G.buildTower(u, "victory", 6, 9);
  assert.ok(v);
  assert.strictEqual(v.heading, 0, "lies along the channel");
  assert.match(G.canBuild(u, "victory", 8, 9).reason, /Only one/);
});

test("HMS Victory fires both broadsides at once", () => {
  const s = G.createGame("nile", { unlocked: ["victory"] });
  s.money = 2000;
  const v = G.buildTower(s, "victory", 6, 9);
  const port = ship(50, 7.5, 8.5), starboard = ship(51, 6.5, 10.5);
  const shots = T.updateTower(v, 1 / 60, [port, starboard], 1);
  assert.strictEqual(shots.length, 2);
  assert.deepStrictEqual(shots.map((x) => x.targetId).sort(), [50, 51]);
  assert.strictEqual(T.updateTower(v, 1 / 60, [port, starboard], 1).length, 0, "reloading");
});

test("England Expects boosts fire rate by half for 10 s and recharges over 60 s", () => {
  const s = G.createGame("nile");
  assert.ok(G.signalStatus(s).ready);
  assert.ok(G.useSignal(s));
  assert.strictEqual(G.useSignal(s), false, "can't raise twice");
  const st = G.signalStatus(s);
  assert.ok(st.active && !st.ready && st.charge === 0);
  assert.strictEqual(st.remaining, 10);

  const boosted = T.createTower("marines", 1, 0, 0);
  boosted.cooldown = 0.6;
  T.updateTower(boosted, 0.2, [], G.SIGNAL_BOOST);
  assert.ok(Math.abs(boosted.cooldown - 0.3) < 1e-9);

  run(s, 10.1);
  assert.strictEqual(G.signalStatus(s).active, false);
  run(s, 49);
  assert.strictEqual(G.signalStatus(s).ready, false);
  run(s, 1.1);
  assert.strictEqual(G.signalStatus(s).ready, true);
});

test("the signal makes batteries fire more shots", () => {
  function shots(signal) {
    const s = G.createGame("nile");
    G.buildTower(s, "marines", 4, 3);
    s.enemies.push(ship(99, 5.5, 3.5, { hp: 1e9, maxHp: 1e9 }));
    s.enemies[0].speed = 0;
    if (signal) G.useSignal(s);
    let n = 0;
    for (let i = 0; i < 60 * 6; i++) { G.update(s, 1 / 60); n += s.events.filter((e) => e.type === "fire").length; s.events.length = 0; }
    return n;
  }
  const plain = shots(false), boosted = shots(true);
  assert.ok(boosted >= plain * 1.4, plain + " vs " + boosted);
});
