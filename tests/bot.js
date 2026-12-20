// bot.js: a headless player used by the balance tests (and handy for tuning).
// It builds batteries on the tiles that cover the most route, upgrades them,
// raises the signal when ready, and spends during waves like a real player.
// Not a test file itself (tests/index.js only loads *.test.js).
const mapApi = require("../js/map.js");
const towersApi = require("../js/towers.js");
const game = require("../js/game.js");

const STEP = 1 / 60;

// How much of a route lies within range of a tile centre (in tiles of route).
function coverage(path, x, y, range) {
  let n = 0;
  for (let d = 0; d <= path.length; d += 0.25) {
    const p = mapApi.positionAt(path, d);
    if (Math.hypot(p.x - x, p.y - y) <= range) n++;
  }
  return n * 0.25;
}

function bestSite(state, type) {
  const def = towersApi.TOWER_TYPES[type];
  if (def.support) return bestStationSite(state, type);
  let best = null, bestScore = 0;
  for (let r = 0; r < state.map.rows; r++) for (let c = 0; c < state.map.cols; c++) {
    if (!game.canPlaceOn(state, type, c, r) || game.towerAt(state, c, r)) continue;
    let s = coverage(state.map.path, c + 0.5, r + 0.5, def.range);
    if (def.hitsRaiders) s += 0.6 * coverage(state.map.raiderPath, c + 0.5, r + 0.5, def.range);
    if (s > bestScore) { bestScore = s; best = { c, r }; }
  }
  return best;
}

// A semaphore goes where it reaches the most batteries (weighted by their cost).
function bestStationSite(state, type) {
  const range = towersApi.TOWER_TYPES[type].range;
  let best = null, bestScore = 0;
  for (let r = 0; r < state.map.rows; r++) for (let c = 0; c < state.map.cols; c++) {
    if (!game.canPlaceOn(state, type, c, r) || game.towerAt(state, c, r)) continue;
    let s = 0;
    state.towers.forEach((t) => {
      if (!towersApi.TOWER_TYPES[t.type].support && Math.hypot(t.x - c - 0.5, t.y - r - 0.5) <= range) s += t.spent;
    });
    if (s > bestScore) { bestScore = s; best = { c, r }; }
  }
  return best;
}

// plan: list of battery types to build in order, repeated; upgradeAfter: start
// upgrading once this many batteries stand.
const PLANS = {
  marines: { order: ["marines"], upgradeAfter: 6, upgrade: ["marines"] },
  mixed: { order: ["marines", "marines", "marines", "carronade", "chainshot", "longgun", "carronade", "marines", "longgun"], upgradeAfter: 5, upgrade: ["longgun", "carronade", "marines", "chainshot", "victory"] },
  heavy: { order: ["marines", "marines", "marines", "longgun", "carronade", "longgun", "marines", "carronade"], upgradeAfter: 6, upgrade: ["longgun", "carronade", "marines", "victory"] },
  slowers: { order: ["marines", "marines", "carronade", "marines", "chainshot", "longgun", "chainshot", "carronade", "longgun", "marines"], upgradeAfter: 4, upgrade: ["marines", "longgun", "carronade", "chainshot", "victory"] },
  // The version 2 batteries: fireships against big ships, a semaphore behind the guns.
  fire: { order: ["marines", "marines", "fireship", "marines", "longgun", "semaphore", "fireship", "carronade", "longgun", "marines"], upgradeAfter: 6, upgrade: ["fireship", "longgun", "semaphore", "marines", "victory"] },
  // Mostly fireships, and a semaphore-boosted gun line, to check neither new battery wins on its own.
  fireships: { order: ["marines", "marines", "fireship", "fireship", "marines", "fireship"], upgradeAfter: 5, upgrade: ["fireship", "marines"] },
  semaphore: { order: ["marines", "marines", "marines", "longgun", "semaphore", "longgun", "carronade", "longgun", "marines"], upgradeAfter: 6, upgrade: ["longgun", "semaphore", "carronade", "marines"] },
  // No upgrades at all, to check upgrades matter.
  noUpgrades: { order: ["marines", "marines", "marines", "carronade", "chainshot", "longgun", "carronade", "marines", "longgun"], upgradeAfter: Infinity, upgrade: [] }
};

function spend(state, plan, built) {
  for (let guard = 0; guard < 40; guard++) {
    // HMS Victory first when affordable and unlocked.
    if (state.unlocked.victory && !state.towers.some((t) => t.type === "victory") && state.money >= towersApi.TOWER_TYPES.victory.cost) {
      const s = bestSite(state, "victory");
      if (s && game.buildTower(state, "victory", s.c, s.r)) continue;
    }
    // Save up for her once a few batteries stand.
    if (state.unlocked.victory && !state.towers.some((t) => t.type === "victory") && state.towers.length >= 8) return;
    const wantUpgrade = state.towers.length >= plan.upgradeAfter;
    // Upgrade the cheapest worthwhile battery if its price is within reach.
    if (wantUpgrade) {
      const ups = state.towers
        .filter((t) => plan.upgrade.indexOf(t.type) >= 0 && towersApi.upgradeCost(t) !== null)
        .sort((a, b) => towersApi.upgradeCost(a) - towersApi.upgradeCost(b));
      const nextType = plan.order[built.n % plan.order.length];
      const buildCost = towersApi.TOWER_TYPES[nextType].cost;
      const up = ups[0];
      if (up && (built.n % 2 === 0 || towersApi.upgradeCost(up) <= buildCost)) {
        if (state.money >= towersApi.upgradeCost(up)) { game.upgradeTower(state, up.id); built.n++; continue; }
        return;
      }
    }
    const type = plan.order[built.n % plan.order.length];
    if (state.money < towersApi.TOWER_TYPES[type].cost) return;
    const site = bestSite(state, type);
    if (!site) { built.n++; if (guard > 30) return; continue; }
    game.buildTower(state, type, site.c, site.r);
    built.n++;
  }
}

// Plays a whole battle. Returns { won, lives, wave (index reached), money }.
function play(battleId, planName, opts = {}) {
  const plan = PLANS[planName];
  const state = game.createGame(battleId, { unlocked: opts.victory ? ["victory"] : [] });
  const built = { n: 0 };
  let t = 0;
  while (state.phase === "build" || state.phase === "wave") {
    if (state.phase === "build") {
      spend(state, plan, built);
      game.startNextWave(state);
      if (opts.signal !== false) game.useSignal(state);
    }
    game.update(state, STEP);
    t += STEP;
    if (state.phase === "wave" && Math.round(t * 60) % 60 === 0) {
      spend(state, plan, built);
      if (opts.signal !== false && state.enemies.length > 4) game.useSignal(state);
    }
    state.events.length = 0;
    if (t > 3600) break;
  }
  return { won: state.phase === "won", lives: state.lives, wave: state.waveIndex + 1, towers: state.towers.length };
}

module.exports = { play, coverage, bestSite, PLANS };

if (require.main === module) {
  for (const id of mapApi.BATTLE_ORDER) for (const p of Object.keys(PLANS)) {
    for (const v of id === "nile" ? [false] : [false, true]) {
      const r = play(id, p, { victory: v });
      console.log(id.padEnd(11), p.padEnd(10), v ? "victory" : "       ", r.won ? "WON " : "lost", "lives", r.lives, "wave", r.wave, "towers", r.towers);
    }
  }
}
