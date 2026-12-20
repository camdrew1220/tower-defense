const test = require("node:test");
const assert = require("node:assert");
const G = require("../js/game.js");
const W = require("../js/waves.js");
const C = require("../js/controls.js");

function playWave(s) {
  G.startNextWave(s);
  for (let t = 0; t < 60 && s.phase === "wave"; t += 1 / 60) { G.update(s, 1 / 60); s.events.length = 0; }
}

test("a new battery's Ship's Log starts empty", () => {
  const s = G.createGame("nile");
  const t = G.buildTower(s, "marines", 4, 3);
  assert.deepStrictEqual(C.towerInfo(s, t).log, { sunk: 0, damage: 0, shots: 0, perShot: 0 });
});

test("each battery logs its own shots, damage and ships sunk", () => {
  const s = G.createGame("nile");
  s.money = 10000;
  const towers = [[4, 3], [6, 3], [4, 4], [6, 4], [4, 5], [6, 5]].map(([c, r]) => G.buildTower(s, "marines", c, r));
  const ships = W.buildSchedule(s.waves[0]);
  playWave(s);
  assert.strictEqual(s.shipsSunk, ships.length);
  const sunk = towers.reduce((n, t) => n + t.log.sunk, 0);
  assert.strictEqual(sunk, ships.length, "every sinking is credited to exactly one battery");
  assert.ok(towers.every((t) => t.log.shots >= t.log.sunk));
  assert.ok(towers.some((t) => t.log.damage > 0 && t.log.shots > 0));
});

test("damage counts only the hull knocked off, never overkill", () => {
  const s = G.createGame("nile");
  s.money = 10000;
  const towers = [[4, 3], [6, 3], [4, 4], [6, 4]].map(([c, r]) => G.buildTower(s, "longgun", c, r));
  let hp = 0;
  G.startNextWave(s);
  for (let t = 0; t < 60 && s.phase === "wave"; t += 1 / 60) {
    G.update(s, 1 / 60);
    s.events.forEach((e) => { if (e.type === "spawn") hp += s.enemies.find((x) => x.id === e.enemyId).maxHp; });
    s.events.length = 0;
  }
  const dealt = towers.reduce((n, t) => n + t.log.damage, 0);
  assert.ok(hp > 0);
  assert.strictEqual(s.shipsSunk, towers.reduce((n, t) => n + t.log.sunk, 0));
  assert.ok(dealt <= hp, "dealt " + dealt + " of " + hp);
});
