// golden.js: plays fixed, scripted battles and boils each one down to a
// fingerprint: every event with the step it fell on, and the state it left.
// Not a test file itself. tests/golden.test.js compares the fingerprints with
// tests/golden.json, so a change meant to be cosmetic cannot quietly move a
// shot, a kill, a leak or a penny.
// After a deliberate change to the rules or the balance, record them again:
//   node tests/golden.js --record
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const mapApi = require("../js/map.js");
const towersApi = require("../js/towers.js");
const enemiesApi = require("../js/enemies.js");
const game = require("../js/game.js");
const sandbox = require("../js/sandbox.js");
const { bestSite } = require("./bot.js");

const STEP = 1 / 60;
const FILE = path.join(__dirname, "golden.json");
const n = (v) => (typeof v === "number" && isFinite(v) ? Math.round(v * 1e4) / 1e4 : v);

function recorder() {
  const hash = crypto.createHash("sha256"), counts = {};
  return {
    take(state, step) {
      for (const e of state.events) {
        counts[e.type] = (counts[e.type] || 0) + 1;
        hash.update(step + JSON.stringify(Object.keys(e).sort().map((k) => [k, n(e[k])])) + "\n");
      }
      state.events.length = 0;
      if (step % 60 === 0) hash.update(JSON.stringify([state.phase, String(state.money), String(state.lives),
        state.enemies.map((e) => [e.id, e.hp, n(e.x), n(e.y), n(e.burnTimer || 0)]), state.projectiles.length]));
    },
    done(state, step) {
      return {
        steps: step, phase: state.phase, money: String(state.money), lives: String(state.lives), sunk: state.shipsSunk,
        towers: state.towers.map((t) => [t.type, t.level, t.log.shots, t.log.damage, t.log.sunk].join(" ")),
        counts, hash: hash.digest("hex").slice(0, 32)
      };
    }
  };
}

// A campaign battle: every battery type in turn on its best site, upgrades
// when there is money to spare, the signal whenever it is ready.
function campaign(id) {
  const state = game.createGame(id, { unlocked: ["victory"] }), rec = recorder();
  const order = ["marines", "marines", "carronade", "longgun", "fireship", "chainshot", "semaphore", "marines", "victory", "longgun", "carronade"];
  let i = 0, step = 0;
  while ((state.phase === "build" || state.phase === "wave") && step < 60 * 1500) {
    if (step % 30 === 0) {
      const type = order[i % order.length], site = i < 22 && state.money >= towersApi.TOWER_TYPES[type].cost && bestSite(state, type);
      if (site && game.buildTower(state, type, site.c, site.r)) i++;
      else if (i >= 6) {
        const t = state.towers.find((t) => game.canUpgrade(state, t.id).ok);
        if (t) { game.upgradeTower(state, t.id); if (i % 11 === 8) i++; }
      }
      if (state.enemies.length > 3) game.useSignal(state);
    }
    if (state.phase === "build" && step % 120 === 60) game.startNextWave(state);
    game.update(state, STEP);
    rec.take(state, ++step);
  }
  return rec.done(state, step);
}

// The Sandbox: every battery at `level` against every kind of ship.
function sandboxRun(id, level) {
  const state = sandbox.createSandbox(id), rec = recorder();
  Object.keys(towersApi.TOWER_TYPES).forEach((type, k) => {
    for (let c = 0; c < (type === "victory" ? 1 : 2); c++) {
      const s = bestSite(state, type), t = s && sandbox.buildTower(state, type, s.c, s.r);
      if (!t) continue;
      for (let l = 1; l < level; l++) sandbox.upgradeTower(state, t.id);
      game.setTargetMode(state, t.id, towersApi.TARGET_MODES[(k + c) % 4]);
    }
  });
  Object.keys(enemiesApi.ENEMY_TYPES).forEach((t) => sandbox.sendShips(state, t, t === "flagship" ? 3 : 5));
  let step = 0;
  for (; step < 60 * 100;) {
    if (step === 600) sandbox.useSignal(state);
    if (step === 4200) sandbox.clearSea(state);
    if (step === 4260) sandbox.sendShips(state, "longboat", 10);
    sandbox.update(state, STEP);
    rec.take(state, ++step);
  }
  return rec.done(state, step);
}

function run() {
  const out = {};
  for (const id of mapApi.BATTLE_ORDER) {
    out["campaign " + id] = campaign(id);
    for (const l of [1, 3]) out["sandbox " + id + " level " + l] = sandboxRun(id, l);
  }
  return out;
}

module.exports = { run, FILE };

if (require.main === module) {
  const res = run();
  if (process.argv.includes("--record")) { fs.writeFileSync(FILE, JSON.stringify(res, null, 1) + "\n"); console.log("Recorded " + Object.keys(res).length + " runs in " + FILE); }
  for (const k of Object.keys(res)) console.log(k.padEnd(28), res[k].phase, "sunk", res[k].sunk, "lives", res[k].lives, "money", res[k].money, res[k].hash.slice(0, 8), JSON.stringify(res[k].counts));
}
