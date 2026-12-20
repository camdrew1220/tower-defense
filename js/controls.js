// controls.js: interface rules that need no DOM, so Node can test them:
// keyboard mapping, the battle list with progress, star rules and the
// battery panel's numbers. Features built by other systems (upgrades, the
// signal, saving) are used when present and quietly skipped when not.
(function () {
  "use strict";
  var isNode = typeof module !== "undefined";
  var EE = isNode ? null : window.EE;
  function dep(name, file) { return isNode ? require(file) : EE[name]; }
  var mapApi = dep("map", "./map.js");
  var gameApi = dep("game", "./game.js");
  var towersApi = dep("towers", "./towers.js");
  // save.js may not exist yet (or may load later), so look it up each time.
  function saveApi() {
    if (isNode) { try { return require("./save.js"); } catch (e) { return null; } }
    return window.EE.save || null;
  }

  var DEFAULT_ORDER = ["nile", "copenhagen", "trafalgar"];
  // Shown on the chart for battles whose maps are not built yet.
  var CHART_FALLBACK = {
    nile: { name: "The Nile", place: "Aboukir Bay", year: 1798, note: "Nelson's ships slipped inside the French line at anchor in Aboukir Bay." },
    copenhagen: { name: "Copenhagen", place: "The King's Deep", year: 1801, note: "Nelson put his telescope to his blind eye and fought on past the sandbanks." },
    trafalgar: { name: "Trafalgar", place: "Cape Trafalgar", year: 1805, note: "Two columns broke the Franco-Spanish line off Cape Trafalgar." }
  };

  // ---------- keyboard ----------

  // Returns { action, type? } or null. Space pause, 1-5 pick, S signal,
  // F speed, R reset the camera, Esc cancel, Enter start the next wave.
  function keyAction(key) {
    if (key === " " || key === "Spacebar") return { action: "pause" };
    if (key === "Escape" || key === "Esc") return { action: "cancel" };
    if (key === "s" || key === "S") return { action: "signal" };
    if (key === "f" || key === "F") return { action: "speed" };
    if (key === "r" || key === "R") return { action: "camera" };
    if (key === "Enter") return { action: "wave" };
    var types = towersApi.TOWER_TYPES;
    var ids = Object.keys(types);
    for (var i = 0; i < ids.length; i++) if (String(types[ids[i]].key) === key) return { action: "pick", type: ids[i] };
    return null;
  }

  // ---------- battles and progress ----------

  var sessionResults = {}; // used only when save.js is missing

  function battleOrder() {
    return (mapApi.BATTLE_ORDER && mapApi.BATTLE_ORDER.slice()) || DEFAULT_ORDER.slice();
  }

  function starsFor(livesLeft, won) {
    var sv = saveApi();
    if (sv && typeof sv.starsFor === "function") return sv.starsFor(livesLeft, won);
    if (won === false) return 0;
    if (livesLeft >= gameApi.START_LIVES) return 3;
    if (livesLeft >= 10) return 2;
    return livesLeft > 0 ? 1 : 0;
  }

  function getStars(id) {
    var sv = saveApi();
    if (sv && typeof sv.getStars === "function") return sv.getStars(id) || 0;
    return sessionResults[id] || 0;
  }

  function isUnlocked(id) {
    var sv = saveApi();
    if (sv && typeof sv.isUnlocked === "function") return !!sv.isUnlocked(id);
    var order = battleOrder(), i = order.indexOf(id);
    return i <= 0 || getStars(order[i - 1]) > 0;
  }

  // Records a finished battle. Returns the stars earned this time.
  function recordResult(id, livesLeft, won) {
    var stars = starsFor(livesLeft, won);
    var sv = saveApi();
    if (sv && typeof sv.recordResult === "function") {
      try { var r = sv.recordResult(id, livesLeft, won); if (typeof r === "number") stars = r; } catch (e) { /* keep playing */ }
    } else {
      sessionResults[id] = Math.max(sessionResults[id] || 0, stars);
    }
    return stars;
  }

  function hasMap(id) { return !!(mapApi.BATTLES && mapApi.BATTLES[id]); }

  // Everything the chart needs about each battle, in order.
  function battleList() {
    return battleOrder().map(function (id) {
      var b = (mapApi.BATTLES && mapApi.BATTLES[id]) || CHART_FALLBACK[id] || { name: id };
      var fb = CHART_FALLBACK[id] || {};
      return {
        id: id, name: b.name || fb.name, place: b.place || fb.place, year: b.year || fb.year,
        note: b.note || fb.note || "", available: hasMap(id),
        unlocked: isUnlocked(id) && hasMap(id), stars: getStars(id)
      };
    });
  }

  function nextBattleId(id) {
    var order = battleOrder(), i = order.indexOf(id);
    return i >= 0 && i + 1 < order.length ? order[i + 1] : null;
  }

  // Options for createGame: HMS Victory is unlocked once The Nile is won.
  function gameOptions() {
    var sv = saveApi();
    var open = sv && typeof sv.isVictoryUnlocked === "function" ? sv.isVictoryUnlocked() : getStars("nile") > 0;
    return open ? { unlocked: ["victory"] } : {};
  }

  // ---------- battery panel ----------

  function signalStatus(state) {
    if (typeof gameApi.signalStatus !== "function") return null;
    var s = gameApi.signalStatus(state);
    return s ? { active: !!s.active, ready: !!s.ready, charge: Math.max(0, Math.min(1, s.charge || 0)), remaining: s.remaining || 0 } : null;
  }

  function isTypeLocked(state, type) {
    return typeof gameApi.isUnlocked === "function" ? !gameApi.isUnlocked(state, type) : false;
  }

  function towerInfo(state, tower) {
    var def = towersApi.TOWER_TYPES[tower.type];
    var canUpgrade = typeof gameApi.upgradeTower === "function" && typeof towersApi.upgradeCost === "function";
    var cost = canUpgrade ? towersApi.upgradeCost(tower) : null;
    var level = typeof tower.level === "number" ? tower.level : 1;
    return {
      name: def.name, blurb: def.blurb || "", level: level, maxLevel: canUpgrade ? 3 : 1,
      upgradeCost: cost, upgradable: canUpgrade && cost !== null && cost !== undefined,
      affordable: cost !== null && cost !== undefined && state.money >= cost,
      refund: Math.floor((tower.spent || def.cost) * gameApi.SELL_REFUND),
      range: tower.range, damage: tower.damage, reload: tower.reload,
      hitsRaiders: def.hitsRaiders !== false, targetMode: tower.targetMode || "first",
      modes: towersApi.TARGET_MODES,
      log: shipsLog(tower)
    };
  }

  // The battery's battle record for the panel's "Ship's Log".
  function shipsLog(tower) {
    var l = tower.log || { shots: 0, damage: 0, sunk: 0 };
    return {
      sunk: l.sunk, damage: Math.round(l.damage), shots: l.shots,
      perShot: l.shots > 0 ? Math.round(l.damage / l.shots) : 0
    };
  }

  function setTargetMode(state, tower, mode) {
    if (towersApi.TARGET_MODES.indexOf(mode) < 0) return false;
    if (typeof gameApi.setTargetMode === "function") return gameApi.setTargetMode(state, tower.id, mode) !== false;
    tower.targetMode = mode;
    return true;
  }

  // "Next wave: 5 Gunboats, 2 Cutters" data, [{ type, name, count, flotillas, boss, note }],
  // in the order the ships first appear.
  function wavePreview(state, enemiesApi, wavesApi) {
    if (state.waveIndex + 1 >= state.waves.length) return [];
    var wave = state.waves[state.waveIndex + 1];
    var rows = wavesApi.wavePreview ? wavesApi.wavePreview(wave) : Object.keys(wavesApi.waveSummary(wave)).map(function (k) {
      return { type: k, count: wavesApi.waveSummary(wave)[k], flotillas: 0 };
    });
    return rows.map(function (r) {
      var def = enemiesApi.ENEMY_TYPES[r.type] || { name: r.type };
      return { type: r.type, name: def.name, count: r.count, flotillas: r.flotillas || 0, boss: !!def.boss, note: SHIP_NOTES[r.type] || "" };
    });
  }

  // What each ship does, for the next-wave preview's tooltips.
  var SHIP_NOTES = {
    gunboat: "Average speed and health.",
    cutter: "Quick, but lightly built.",
    liner: "Slow, tough and thick-sided: musket balls barely dent her, so bring heavy guns. Costs 2 lives if it slips past.",
    longboat: "Tiny boats that row in packs.",
    raider: "Cuts across the shallows instead of following the channel. Only Marines, Long-guns and HMS Victory can hit it.",
    flagship: "The enemy flagship: a huge, heavily armoured three-decker. Costs 5 lives if it slips past."
  };

  var api = {
    keyAction: keyAction, battleList: battleList, battleOrder: battleOrder, nextBattleId: nextBattleId,
    starsFor: starsFor, getStars: getStars, isUnlocked: isUnlocked, recordResult: recordResult,
    gameOptions: gameOptions, signalStatus: signalStatus, isTypeLocked: isTypeLocked,
    towerInfo: towerInfo, shipsLog: shipsLog, setTargetMode: setTargetMode, wavePreview: wavePreview,
    _resetSession: function () { sessionResults = {}; }
  };
  if (!isNode) window.EE.controls = api;
  if (isNode) module.exports = api;
})();
