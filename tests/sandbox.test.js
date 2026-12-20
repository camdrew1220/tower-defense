// Sandbox mode: unlimited money, free upgrades, full refunds, the Send ships
// panel, Clear the sea, Reset map, endless lives, and no waves of its own.
const test = require("node:test");
const assert = require("node:assert");
const sandbox = require("../js/sandbox.js");
const game = require("../js/game.js");
const towers = require("../js/towers.js");
const enemies = require("../js/enemies.js");
const map = require("../js/map.js");

const STEP = 1 / 60;
function run(state, seconds) { for (let t = 0; t < seconds; t += STEP) sandbox.update(state, STEP); }

// Buildable land tiles beside the channel, and a mooring for HMS Victory.
function landSites(state) {
  const out = [];
  for (let r = 0; r < state.map.rows; r++) for (let c = 0; c < state.map.cols; c++) {
    if (game.canPlaceOn(state, "marines", c, r)) out.push({ c, r });
  }
  return out;
}
function waterSite(state) {
  for (let r = 0; r < state.map.rows; r++) for (let c = 0; c < state.map.cols; c++) {
    if (game.canPlaceOn(state, "victory", c, r)) return { c, r };
  }
  return null;
}

test("a sandbox on any of the three maps has unlimited money and lives and every battery", () => {
  for (const id of map.BATTLE_ORDER) {
    const s = sandbox.createSandbox(id);
    assert.ok(s.sandbox);
    assert.strictEqual(s.battleId, id);
    assert.strictEqual(s.money, Infinity);
    assert.strictEqual(s.lives, Infinity);
    for (const type of Object.keys(towers.TOWER_TYPES)) assert.ok(game.isUnlocked(s, type), type + " locked");
  }
});

test("the campaign is untouched: a normal battle still starts with £200 and HMS Victory locked", () => {
  const s = game.createGame("nile");
  assert.strictEqual(s.money, 200);
  assert.strictEqual(s.lives, 20);
  assert.ok(!s.sandbox);
  assert.ok(!game.isUnlocked(s, "victory"));
  assert.strictEqual(sandbox.sendShips(s, "gunboat", 5), 0, "Send ships works only in the sandbox");
});

test("unlimited money: build every battery many times over and the money never drops", () => {
  const s = sandbox.createSandbox("trafalgar");
  const types = Object.keys(towers.TOWER_TYPES).filter((t) => towers.TOWER_TYPES[t].placement !== "water");
  const sites = landSites(s);
  let built = 0;
  sites.forEach((site, i) => { if (sandbox.buildTower(s, types[i % types.length], site.c, site.r)) built++; });
  assert.ok(built >= 20, "built " + built);
  const v = waterSite(s);
  assert.ok(sandbox.buildTower(s, "victory", v.c, v.r), "HMS Victory builds");
  assert.strictEqual(s.money, Infinity);
  assert.ok(s.towers.every((t) => typeof t.builtAt === "number"));
});

test("upgrades are free and instant", () => {
  const s = sandbox.createSandbox("nile");
  const site = landSites(s)[0];
  const t = sandbox.buildTower(s, "longgun", site.c, site.r);
  assert.ok(sandbox.upgradeTower(s, t.id));
  assert.strictEqual(t.level, 2, "upgraded at once, with no wait");
  assert.ok(sandbox.upgradeTower(s, t.id));
  assert.strictEqual(t.level, 3);
  assert.strictEqual(s.money, Infinity);
  assert.strictEqual(t.damage, towers.TOWER_TYPES.longgun.levels[2].damage);
  assert.strictEqual(sandbox.upgradeTower(s, t.id), false, "no level 4");
});

test("selling refunds everything spent, upgrades included", () => {
  const s = sandbox.createSandbox("nile");
  const site = landSites(s)[0];
  const t = sandbox.buildTower(s, "carronade", site.c, site.r);
  sandbox.upgradeTower(s, t.id);
  const spent = t.spent;
  assert.strictEqual(sandbox.refundFor(t), spent);
  s.events.length = 0;
  assert.strictEqual(sandbox.sellTower(s, t.id), spent);
  assert.strictEqual(s.towers.length, 0);
  assert.strictEqual(s.events.find((e) => e.type === "sell").refund, spent);
});

test("Send ships queues 1, 5 or 10 of any of the six types and sails them in line", () => {
  assert.deepStrictEqual(sandbox.SHIP_COUNTS, [1, 5, 10]);
  for (const type of Object.keys(enemies.ENEMY_TYPES)) {
    for (const n of sandbox.SHIP_COUNTS) {
      const s = sandbox.createSandbox("nile");
      assert.strictEqual(sandbox.sendShips(s, type, n), n);
      assert.strictEqual(s.sendQueue.length, n);
      run(s, 0.05);
      assert.strictEqual(s.enemies.length, 1, type + ": the first ship sails at once");
      run(s, (sandbox.SPACING[type] || 1) * n + 0.5);
      const spawned = s.enemies.length + s.events.filter((e) => e.type === "leak").length;
      assert.strictEqual(s.sendQueue.length, 0, type + " x" + n + " all sailed");
      assert.ok(s.enemies.every((e) => e.type === type));
      assert.ok(spawned >= 1);
    }
  }
});

test("sent ships have base health, Raiders take the shortcut and a second Send waits its turn", () => {
  const s = sandbox.createSandbox("trafalgar");
  sandbox.sendShips(s, "raider", 1);
  sandbox.sendShips(s, "flagship", 1);
  sandbox.sendShips(s, "gunboat", 5);
  assert.strictEqual(s.sendQueue.length, 7);
  const times = s.sendQueue.map((q) => q.time);
  assert.deepStrictEqual(times, times.slice().sort((a, b) => a - b), "queued in order");
  run(s, 5);
  const raider = s.enemies.find((e) => e.type === "raider");
  const flag = s.enemies.find((e) => e.type === "flagship");
  assert.strictEqual(raider.path, s.map.raiderPath);
  assert.strictEqual(flag.path, s.map.path);
  assert.strictEqual(flag.maxHp, enemies.ENEMY_TYPES.flagship.hp);
});

test("Send ships refuses unknown ships and silly counts", () => {
  const s = sandbox.createSandbox("nile");
  assert.strictEqual(sandbox.sendShips(s, "kraken", 1), 0);
  assert.strictEqual(sandbox.sendShips(s, "gunboat", 0), 0);
  assert.strictEqual(sandbox.sendShips(s, "gunboat", 2.5), 0);
  assert.strictEqual(sandbox.sendShips(s, "gunboat", sandbox.MAX_SEND + 1), 0);
  assert.strictEqual(s.sendQueue.length, 0);
});

test("ships that slip past cost no lives and the sandbox never ends or starts a wave", () => {
  const s = sandbox.createSandbox("nile");
  sandbox.sendShips(s, "cutter", 10);
  sandbox.sendShips(s, "flagship", 1);
  run(s, 150);
  assert.ok(s.events.some((e) => e.type === "leak"), "ships slipped past");
  assert.strictEqual(s.lives, Infinity);
  assert.strictEqual(s.phase, "build");
  assert.strictEqual(s.waveIndex, -1);
  assert.ok(!s.events.some((e) => ["victory", "defeat", "waveStart", "waveCleared"].includes(e.type)));
});

test("batteries sink sent ships, which the stats count", () => {
  const s = sandbox.createSandbox("nile");
  landSites(s).slice(0, 12).forEach((site) => sandbox.buildTower(s, "marines", site.c, site.r));
  sandbox.sendShips(s, "gunboat", 5);
  run(s, 40);
  const sunk = s.towers.reduce((n, t) => n + t.log.sunk, 0);
  const dealt = s.towers.reduce((n, t) => n + t.log.damage, 0);
  assert.strictEqual(s.shipsSunk, 5);
  assert.strictEqual(sunk, 5);
  assert.strictEqual(dealt, 5 * enemies.ENEMY_TYPES.gunboat.hp, "damage adds up to the ships' health");
  assert.strictEqual(s.money, Infinity);
  const busiest = s.towers.slice().sort((a, b) => b.log.damage - a.log.damage)[0];
  const rows = sandbox.towerStats(s, busiest);
  const get = (k) => rows.find((r) => r.key === k).value;
  assert.strictEqual(get("perShot"), String(busiest.damage));
  assert.strictEqual(get("reload").replace("*", ""), busiest.reload / (1 + busiest.boost) + "s");
  assert.strictEqual(get("range").replace("*", ""), Math.round(busiest.range * 100) / 100 + " tiles");
  assert.strictEqual(get("damage"), String(busiest.log.damage));
  assert.strictEqual(get("sunk"), String(busiest.log.sunk));
});

test("stats rows cover every battery type", () => {
  const s = sandbox.createSandbox("nile");
  const site = landSites(s)[0], v = waterSite(s);
  for (const type of Object.keys(towers.TOWER_TYPES)) {
    const at = type === "victory" ? v : site;
    const t = sandbox.buildTower(s, type, at.c, at.r);
    const keys = sandbox.towerStats(s, t).map((r) => r.key);
    if (towers.TOWER_TYPES[type].support) assert.ok(keys.includes("boost") && keys.includes("range"), type);
    else for (const k of ["perShot", "reload", "range", "damage", "sunk"]) assert.ok(keys.includes(k), type + " " + k);
    sandbox.sellTower(s, t.id);
  }
});

test("Clear the sea removes every ship and the queue; Reset map removes every battery", () => {
  const s = sandbox.createSandbox("copenhagen");
  landSites(s).slice(0, 4).forEach((site) => sandbox.buildTower(s, "fireship", site.c, site.r));
  sandbox.sendShips(s, "liner", 10);
  run(s, 6);
  assert.ok(s.enemies.length > 0 && s.sendQueue.length > 0);
  sandbox.clearSea(s);
  assert.strictEqual(s.enemies.length, 0);
  assert.strictEqual(s.sendQueue.length, 0);
  assert.strictEqual(s.fireships.length, 0);
  assert.strictEqual(s.projectiles.length, 0);
  run(s, 3);
  assert.strictEqual(s.enemies.length, 0, "nothing more sails");
  assert.strictEqual(s.towers.length, 4);
  sandbox.resetMap(s);
  assert.strictEqual(s.towers.length, 0);
  const site = landSites(s)[0];
  assert.ok(sandbox.buildTower(s, "marines", site.c, site.r), "tiles are free again");
});

test("the signal can be raised again as soon as it comes down", () => {
  const s = sandbox.createSandbox("nile");
  assert.ok(sandbox.useSignal(s));
  assert.ok(game.signalStatus(s).active);
  run(s, game.SIGNAL_DURATION + 0.1);
  assert.ok(!game.signalStatus(s).active);
  assert.ok(game.signalStatus(s).ready, "no recharge wait");
  assert.ok(sandbox.useSignal(s));
});

test("the sandbox offers 1×, 2× and 4×", () => {
  assert.deepStrictEqual(sandbox.SPEEDS, [1, 2, 4]);
});
