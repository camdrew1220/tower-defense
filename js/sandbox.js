// sandbox.js: the Sandbox, a place to try batteries and upgrades freely.
// A separate mode built on game.js: it makes an ordinary battle state and
// changes only that state (unlimited money and lives, every battery
// unlocked, no waves), so the campaign's rules and code are untouched.
// Pure logic: no drawing, no DOM, no audio.
(function () {
  "use strict";
  var isNode = typeof module !== "undefined";
  var gameApi = isNode ? require("./game.js") : window.EE.game;
  var enemiesApi = isNode ? require("./enemies.js") : window.EE.enemies;
  var towersApi = isNode ? require("./towers.js") : window.EE.towers;

  var SHIP_COUNTS = [1, 5, 10];   // the Send ships panel's choices
  var SPEEDS = [1, 2, 4];         // game speeds offered in the sandbox
  var MAX_SEND = 50;              // most ships one Send may queue
  // Seconds between ships of one Send, so they sail in line rather than on top
  // of each other. Longboats row close together as a flotilla.
  var SPACING = { longboat: 0.35, liner: 2.5, flagship: 4 };
  var DEFAULT_SPACING = 1.0;

  function isSandbox(state) { return !!(state && state.sandbox); }

  // A battle state on this map with sandbox rules.
  function createSandbox(battleId) {
    var locked = Object.keys(towersApi.TOWER_TYPES).filter(function (k) { return towersApi.TOWER_TYPES[k].locked; });
    var state = gameApi.createGame(battleId, { unlocked: locked });
    state.sandbox = true;
    state.money = Infinity;   // never runs out: every build and upgrade is free
    state.lives = Infinity;   // ships that slip past cost nothing
    state.sendQueue = [];     // ships waiting to sail: [{ time, type }]
    state.shipsSent = 0;
    return state;
  }

  // ---------- batteries ----------

  function buildTower(state, type, c, r) {
    var t = gameApi.buildTower(state, type, c, r);
    if (t) t.builtAt = state.time;
    return t;
  }

  // Free and instant: money is unlimited, so the normal upgrade simply applies.
  function upgradeTower(state, towerId) { return gameApi.upgradeTower(state, towerId); }

  // Selling refunds everything that was spent on the battery.
  function sellTower(state, towerId) {
    var t = gameApi.findTower(state, towerId);
    if (!t) return 0;
    var full = t.spent;
    gameApi.sellTower(state, towerId);
    var e = state.events[state.events.length - 1];
    if (e && e.type === "sell" && e.towerId === towerId) e.refund = full;
    return full;
  }

  function refundFor(tower) { return tower.spent; }

  // The signal has no recharge: it can be raised again as soon as it comes down.
  function useSignal(state) {
    state.signal.recharge = 0;
    return gameApi.useSignal(state);
  }

  // ---------- Send ships ----------

  function canSend(type, count) {
    return !!enemiesApi.ENEMY_TYPES[type] && typeof count === "number" && count >= 1 && count <= MAX_SEND && Math.floor(count) === count;
  }

  // Queues `count` ships of `type`, after any ships still waiting.
  // Returns how many were queued (0 if the request is refused).
  function sendShips(state, type, count) {
    if (!isSandbox(state) || !canSend(type, count)) return 0;
    var gap = SPACING[type] || DEFAULT_SPACING;
    var q = state.sendQueue;
    var t = q.length ? Math.max(state.time, q[q.length - 1].time + gap) : state.time;
    for (var i = 0; i < count; i++) q.push({ time: t + i * gap, type: type });
    state.shipsSent += count;
    state.events.push({ type: "sendShips", enemyType: type, count: count });
    return count;
  }

  function spawnQueued(state, now) {
    var q = state.sendQueue;
    while (q.length && q[0].time <= now) {
      var s = q.shift();
      var def = enemiesApi.ENEMY_TYPES[s.type];
      var route = def.raider ? state.map.raiderPath : state.map.path;
      var e = enemiesApi.createEnemy(s.type, state.nextId++, route, 1);
      state.enemies.push(e);
      state.events.push({ type: "spawn", enemyId: e.id, enemyType: e.type, boss: e.boss });
    }
  }

  // Removes every ship, shot and fireship, and ships still waiting to sail.
  function clearSea(state) {
    var n = state.enemies.length + state.sendQueue.length;
    state.enemies = [];
    state.projectiles = [];
    state.fireships = [];
    state.sendQueue = [];
    state.events.push({ type: "clearSea", count: n });
    return n;
  }

  // Removes every battery (and its fireships and shot in flight).
  function resetMap(state) {
    var n = state.towers.length;
    state.towers = [];
    state.projectiles = [];
    state.fireships = [];
    state.events.push({ type: "resetMap", count: n });
    return n;
  }

  // ---------- the step ----------

  // One logic step: launch queued ships, then the ordinary game step. The
  // state stays in the "build" phase, so no wave starts, clears or ends it.
  function update(state, dt) {
    spawnQueued(state, state.time + dt);
    gameApi.update(state, dt);
    state.signal.recharge = 0;
    state.money = Infinity;
    state.lives = Infinity;
  }

  // ---------- battery stats ----------

  function round(v, d) { var m = Math.pow(10, d || 0); return Math.round(v * m) / m; }

  // What the sandbox panel shows for a battery, as { key, label, value } rows:
  // its numbers now (with any semaphore boost and the signal) and what it
  // has done since it was built.
  function towerStats(state, tower) {
    var def = towersApi.TOWER_TYPES[tower.type];
    var log = tower.log || { shots: 0, damage: 0, sunk: 0 };
    var signal = state.signal && state.signal.active > 0;
    var rows = [];
    if (def.support) {
      rows.push({ key: "boost", label: "Boost", value: "+" + Math.round((tower.gives || 0) * 100) + "% range and reload" });
      rows.push({ key: "range", label: "Range", value: round(tower.range, 2) + " tiles" });
      return rows;
    }
    rows.push({ key: "perShot", label: def.fireship ? "Ram damage" : "Damage per shot", value: tower.damage + (def.broadside ? " a side" : "") });
    if (def.fireship) {
      rows.push({ key: "fire", label: "Fire", value: tower.burn + "/s for " + tower.burnTime + "s" });
      if (tower.count > 1) rows.push({ key: "count", label: "Fireships", value: String(tower.count) });
    }
    if (tower.splash) rows.push({ key: "splash", label: "Splash", value: round(tower.splash, 2) + " tiles" });

    // Reload as it is now: a semaphore boost and the signal both speed it up.
    var rate = (1 + (tower.boost || 0)) * (signal ? gameApi.SIGNAL_BOOST : 1);
    var notes = [];
    if (tower.boost) notes.push("semaphore");
    if (signal) notes.push("signal");
    rows.push({ key: "reload", label: def.fireship ? "Launches every" : "Reload", value: round(tower.reload / rate, 2) + "s" + (notes.length ? "*" : ""), note: notes.join(" and ") });
    rows.push({ key: "range", label: "Range", value: round(tower.range, 2) + " tiles" + (tower.boost ? "*" : ""), note: tower.boost ? "semaphore +" + Math.round(tower.boost * 100) + "%" : "" });
    if (tower.slow) rows.push({ key: "slow", label: "Slows ships", value: "to " + Math.round(tower.slow * 100) + "% for " + tower.slowTime + "s" });
    rows.push({ key: "damage", label: "Damage dealt", value: String(Math.round(log.damage)) });
    rows.push({ key: "sunk", label: "Ships sunk", value: String(log.sunk) });
    var secs = state.time - (tower.builtAt !== undefined ? tower.builtAt : state.time);
    rows.push({ key: "dps", label: "Damage a second", value: secs >= 1 ? String(round(log.damage / secs, 1)) : "–" });
    return rows;
  }

  var api = {
    SHIP_COUNTS: SHIP_COUNTS, SPEEDS: SPEEDS, MAX_SEND: MAX_SEND, SPACING: SPACING,
    isSandbox: isSandbox, createSandbox: createSandbox,
    buildTower: buildTower, upgradeTower: upgradeTower, sellTower: sellTower, refundFor: refundFor, useSignal: useSignal,
    canSend: canSend, sendShips: sendShips, clearSea: clearSea, resetMap: resetMap,
    update: update, towerStats: towerStats
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).sandbox = api;
  if (typeof module !== "undefined") module.exports = api;
})();
