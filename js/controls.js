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

  // Returns { action, type? } or null. Space pause, 1-7 pick, S signal,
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
    var next = canUpgrade ? nextTower(tower) : null;
    return {
      name: def.name, blurb: def.blurb || "", level: level, maxLevel: canUpgrade ? 3 : 1,
      upgradeCost: cost, upgradable: canUpgrade && cost !== null && cost !== undefined,
      affordable: cost !== null && cost !== undefined && state.money >= cost,
      refund: Math.floor((tower.spent || def.cost) * gameApi.SELL_REFUND),
      range: tower.range, damage: tower.damage, reload: tower.reload,
      hitsRaiders: def.hitsRaiders !== false, targetMode: tower.targetMode || "first",
      fires: firesShots(def), boost: tower.boost || 0,
      modes: firesShots(def) ? towersApi.TARGET_MODES : [],
      stats: statRows(def, tower), nextStats: next ? statRows(def, next) : [], upgradeChanges: upgradeChanges(def, level),
      log: shipsLog(tower)
    };
  }

  // Batteries that shoot can be aimed; the semaphore (and any type marked
  // fires: false) can't.
  function firesShots(def) { return def.fires !== false && !isBooster(def); }
  function isBooster(def) { return !!(def.levels && def.levels[0] && def.levels[0].boost !== undefined && !def.levels[0].damage); }

  function round(v, d) { var m = Math.pow(10, d || 0); return Math.round(v * m) / m; }
  function pct(f) { return Math.round(f * 100) + "%"; }

  // A level's stats as [label, value] rows, worded for the player.
  function levelRows(def, l) {
    var rows = [["Range", String(round(l.range, 1))]];
    if (isBooster(def)) {
      rows.push(["Boost", "+" + pct(l.boost) + " range and reload"]);
      return rows;
    }
    if (def.id === "fireship" || l.burn !== undefined) {
      rows.push(["Launch", "every " + round(l.reload, 1) + "s"]);
      if (l.count && l.count > 1) rows.push(["Fireships", String(l.count)]);
      if (l.damage) rows.push(["Ram", String(l.damage)]);
      if (l.burn) rows.push(["Fire", l.burn + "/s" + (l.burnTime ? " for " + l.burnTime + "s" : "")]);
      if (l.spread) rows.push(["Spreads", round(l.spread, 1) + " tiles"]);
      return rows;
    }
    if (l.damage !== undefined) rows.push(["Damage", String(l.damage)]);
    if (l.reload) rows.push(["Reload", round(l.reload, 2) + "s"]);
    if (l.splash) rows.push(["Splash", round(l.splash, 2) + " tiles"]);
    if (l.slow) rows.push(["Slows", "to " + pct(l.slow) + (l.slowTime ? " for " + l.slowTime + "s" : "")]);
    return rows;
  }

  // The panel's rows for a built battery: its current level, with range and
  // reload as boosted by a semaphore, plus whether it can hit Raiders.
  function statRows(def, tower) {
    var lv = (def.levels && def.levels[(tower.level || 1) - 1]) || def;
    var rows = levelRows(def, lv);
    var boost = tower.boost || 0;
    rows[0][1] = String(round(tower.range !== undefined ? tower.range : lv.range, 1)) + (boost ? " (+" + pct(boost) + ")" : "");
    if (boost) rows.forEach(function (r) { if (r[0] === "Reload") r[1] += " (+" + pct(boost) + ")"; });
    if (!isBooster(def)) rows.push(["Raiders", def.hitsRaiders === false ? "No" : "Yes"]);
    return rows;
  }

  // A copy of the battery one level up (null at the top), so the panel can
  // show the next level's numbers worded exactly like the current ones,
  // boosts included. The battery itself is untouched.
  function nextTower(tower) {
    if (typeof towersApi.levelUp !== "function") return null;
    var copy = Object.assign({}, tower);
    return towersApi.levelUp(copy) ? copy : null;
  }

  // What the next upgrade changes, as "Damage 7 → 10" strings.
  function upgradeChanges(def, level) {
    if (!def.levels || level >= def.levels.length) return [];
    var a = levelRows(def, def.levels[level - 1]), b = levelRows(def, def.levels[level]);
    var out = [];
    b.forEach(function (row) {
      var old = a.find(function (r) { return r[0] === row[0]; });
      if (!old) out.push(row[0] + " " + row[1]);
      else if (old[1] !== row[1]) out.push(row[0] + " " + old[1] + " → " + row[1]);
    });
    return out;
  }

  // What the shop shows for a battery type (level 1).
  function shopInfo(type) {
    var def = towersApi.TOWER_TYPES[type];
    var meta = isBooster(def) ? "Boosts batteries nearby" : def.hitsRaiders === false ? "Cannot hit Raiders" : "Hits Raiders";
    return { name: def.name, cost: def.cost, key: def.key, blurb: def.blurb || "", meta: meta,
      stats: levelRows(def, def.levels ? def.levels[0] : def) };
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
      return { type: r.type, name: def.name, count: r.count, flotillas: r.flotillas || 0, boss: !!def.boss,
        lives: def.lives || 1, raider: !!def.raider, reward: def.reward || 0, note: SHIP_NOTES[r.type] || "" };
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

  // ---------- layout ----------

  // How the battle screen divides a window of W by H pixels: the command bar
  // across the top, the sidebar down the right, the 20:12 battlefield as
  // large as fits in what is left, and the orders strip under it.
  // u scales the interface's type and spacing (1 = a 300 px sidebar).
  // Narrow or upright windows stack the sidebar under the battlefield.
  var ASPECT = 20 / 12, FRAME = 3; // FRAME: the battlefield's border, each side
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hudLayout(W, H) {
    if (W < 900 || W < H) {
      var sw = Math.max(280, W - 16 - FRAME * 2);
      return { stacked: true, u: 1, bar: 0, side: W, gap: 8, strip: 34, fieldW: sw, fieldH: Math.round(sw / ASPECT) };
    }
    var side = clamp(Math.round(W * 0.208), 272, 440);
    var u = clamp(Math.min(side / 300, H / 740), 0.84, 1.5);
    var bar = Math.round(64 * u), gap = Math.round(9 * u), stripMin = Math.round(30 * u);
    var roomH = H - bar - stripMin - gap * 2 - FRAME * 2;
    var fieldW = Math.floor(Math.min(W - side - gap * 2 - FRAME * 2, roomH * ASPECT));
    // A wide, low window leaves width over: give some of it to the sidebar.
    side = Math.min(W - fieldW - gap * 2 - FRAME * 2, Math.max(side, Math.min(Math.round(side * 1.25), Math.round(fieldW * 0.45))));
    var fieldH = Math.round(fieldW / ASPECT);
    var strip = clamp(H - bar - fieldH - gap * 2 - FRAME * 2, stripMin, Math.round(124 * u));
    return { stacked: false, u: u, bar: bar, side: side, gap: gap, strip: strip, fieldW: fieldW, fieldH: fieldH };
  }

  // Where a tooltip of size w by h goes beside a target rectangle: on the
  // preferred side if it fits there, else on another side that fits, always
  // inside the window and never over the target. r: { left, top, right, bottom }.
  function placeBox(r, w, h, W, H, prefer) {
    var gap = 10, edge = 8;
    var sides = [prefer].concat(["left", "below", "above", "right"].filter(function (s) { return s !== prefer; }));
    function at(side) {
      var x, y;
      if (side === "left" || side === "right") {
        x = side === "left" ? r.left - gap - w : r.right + gap;
        y = clamp((r.top + r.bottom) / 2 - h / 2, edge, Math.max(edge, H - h - edge));
      } else {
        y = side === "below" ? r.bottom + gap : r.top - gap - h;
        x = clamp((r.left + r.right) / 2 - w / 2, edge, Math.max(edge, W - w - edge));
      }
      return { x: Math.round(x), y: Math.round(y), side: side, fits: x >= edge && y >= edge && x + w <= W - edge && y + h <= H - edge };
    }
    for (var i = 0; i < sides.length; i++) { var p = at(sides[i]); if (p.fits) return p; }
    var q = at(prefer);
    q.x = clamp(q.x, edge, Math.max(edge, W - w - edge)); q.y = clamp(q.y, edge, Math.max(edge, H - h - edge));
    return q;
  }

  var api = {
    hudLayout: hudLayout, placeBox: placeBox, nextTower: nextTower,
    keyAction: keyAction, battleList: battleList, battleOrder: battleOrder, nextBattleId: nextBattleId,
    starsFor: starsFor, getStars: getStars, isUnlocked: isUnlocked, recordResult: recordResult,
    gameOptions: gameOptions, signalStatus: signalStatus, isTypeLocked: isTypeLocked,
    SHIP_NOTES: SHIP_NOTES, towerInfo: towerInfo, shopInfo: shopInfo, statRows: statRows, upgradeChanges: upgradeChanges, shipsLog: shipsLog, setTargetMode: setTargetMode, wavePreview: wavePreview,
    _resetSession: function () { sessionResults = {}; }
  };
  if (!isNode) window.EE.controls = api;
  if (isNode) module.exports = api;
})();
