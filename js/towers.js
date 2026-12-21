// towers.js: battery types, upgrades, targeting and firing. Pure logic.
(function () {
  "use strict";
  var enemiesApi = typeof module !== "undefined" ? require("./enemies.js") : window.EE.enemies;

  // Each battery has three levels: it is built at level 1 and can be upgraded
  // twice. levels[i] holds the full stats at level i + 1; upgradeCost is the
  // price of reaching that level (level 1's price is the build cost).
  // range in tiles, reload in seconds between shots, damage per shot,
  // projectileSpeed in tiles per second, splash radius in tiles,
  // slow is the speed multiplier chain shot leaves on a ship for slowTime seconds.
  // placement: "land" (sand or grass beside the channel) or "water" (sea beside it).
  var TOWER_TYPES = {
    marines: {
      id: "marines", name: "Royal Marines", key: "1", cost: 50, projectileSpeed: 14,
      hitsRaiders: true, placement: "land",
      blurb: "Cheap and quick-firing muskets. One ship at a time. Can hit Raiders.",
      levels: [
        { range: 2.5, reload: 0.65, damage: 7 },
        { range: 2.9, reload: 0.48, damage: 11, upgradeCost: 50 },
        { range: 3.3, reload: 0.38, damage: 16, upgradeCost: 90 }
      ]
    },
    carronade: {
      id: "carronade", name: "Carronade Battery", key: "2", cost: 80, projectileSpeed: 8,
      hitsRaiders: false, placement: "land",
      blurb: "Short-range smashers. Slow, but each shot hurts every ship nearby. Cannot hit Raiders.",
      levels: [
        { range: 2.0, reload: 1.8, damage: 22, splash: 0.9 },
        { range: 2.2, reload: 1.6, damage: 32, splash: 1.05, upgradeCost: 70 },
        { range: 2.4, reload: 1.4, damage: 46, splash: 1.2, upgradeCost: 120 }
      ]
    },
    chainshot: {
      id: "chainshot", name: "Chain-shot Battery", key: "3", cost: 70, projectileSpeed: 10,
      hitsRaiders: false, placement: "land",
      blurb: "Chain shot tangles the rigging of a ship and its neighbours so they crawl. Little damage. Cannot hit Raiders.",
      levels: [
        { range: 2.5, reload: 1.2, damage: 3, slow: 0.5, slowTime: 2.2, splash: 0.5 },
        { range: 2.8, reload: 1.05, damage: 5, slow: 0.42, slowTime: 2.6, splash: 0.6, upgradeCost: 55 },
        { range: 3.1, reload: 0.9, damage: 7, slow: 0.34, slowTime: 3.0, splash: 0.7, upgradeCost: 95 }
      ]
    },
    longgun: {
      id: "longgun", name: "Long-gun Battery", key: "4", cost: 120, projectileSpeed: 12,
      hitsRaiders: true, placement: "land",
      blurb: "Long range and heavy shot, but a slow reload. Can hit Raiders.",
      levels: [
        { range: 4.0, reload: 2.6, damage: 45 },
        { range: 4.4, reload: 2.3, damage: 65, upgradeCost: 100 },
        { range: 4.9, reload: 2.0, damage: 95, upgradeCost: 170 }
      ]
    },
    fireship: {
      id: "fireship", name: "Fireship Dock", key: "6", cost: 90, projectileSpeed: 0,
      hitsRaiders: false, placement: "land", fires: false, fireship: true,
      blurb: "Every few seconds sends a burning fireship up the channel to ram the enemy and set it ablaze. Fire spreads to ships close by. Enemy guns can sink a fireship before it arrives. Cannot hit Raiders.",
      // range: how far from the dock it spots ships to send a fireship at.
      // reload: seconds between launches. damage: the ram. burn: fire damage
      // per second for burnTime seconds (fire ignores armour). spread: fire
      // jumps to ships this close to a rammed one. count: fireships per launch.
      // hp: how much enemy fire a fireship takes before it sinks.
      levels: [
        { range: 3.2, reload: 5.0, damage: 25, burn: 15, burnTime: 4, spread: 1.0, count: 1, hp: 40 },
        { range: 3.5, reload: 3.6, damage: 32, burn: 18, burnTime: 4.5, spread: 1.1, count: 1, hp: 50, upgradeCost: 75 },
        { range: 3.8, reload: 3.4, damage: 42, burn: 26, burnTime: 5, spread: 1.35, count: 2, hp: 60, upgradeCost: 140 }
      ]
    },
    semaphore: {
      id: "semaphore", name: "Semaphore Station", key: "7", cost: 140, projectileSpeed: 0,
      hitsRaiders: false, placement: "land", fires: false, support: true,
      blurb: "A shutter telegraph that fires nothing. Every battery in its range gets more range and reloads faster. Several stations don't stack: the strongest applies.",
      // boost: added share of range and of reload speed for batteries in range.
      levels: [
        { range: 2.5, boost: 0.15 },
        { range: 3.0, boost: 0.22, upgradeCost: 100 },
        { range: 3.5, boost: 0.30, upgradeCost: 160 }
      ]
    },
    victory: {
      id: "victory", name: "HMS Victory", key: "5", cost: 275, projectileSpeed: 11,
      hitsRaiders: true, placement: "water", unique: true, locked: true, broadside: true,
      blurb: "Nelson's flagship. Moored beside the channel, she fires broadsides to both sides at once. One per battle.",
      levels: [
        { range: 3.5, reload: 2.0, damage: 80 },
        { range: 3.8, reload: 1.8, damage: 115, upgradeCost: 200 },
        { range: 4.2, reload: 1.6, damage: 160, upgradeCost: 280 }
      ]
    }
  };

  // Top-level range, reload and damage mirror level 1, for the shop and previews.
  Object.keys(TOWER_TYPES).forEach(function (k) {
    var t = TOWER_TYPES[k], l = t.levels[0];
    t.range = l.range; t.reload = l.reload; t.damage = l.damage;
  });

  var MAX_LEVEL = 3;
  var TARGET_MODES = ["first", "last", "strongest", "closest"];
  var STAT_KEYS = ["range", "reload", "damage", "splash", "slow", "slowTime", "burn", "burnTime", "spread", "count", "hp", "boost"];

  // Sets the level's stats. baseRange is the range before any semaphore
  // boost; game.update keeps tower.range = baseRange * (1 + tower.boost).
  // A semaphore's own boost is its level's; tower.boost on other batteries
  // is what they receive (towerBoost), so the station keeps its stat apart.
  function applyLevel(tower) {
    var l = TOWER_TYPES[tower.type].levels[tower.level - 1];
    STAT_KEYS.forEach(function (k) { if (k !== "boost") tower[k] = l[k] !== undefined ? l[k] : 0; });
    tower.baseRange = tower.range;
    if (TOWER_TYPES[tower.type].support) tower.gives = l.boost || 0;
    tower.range = tower.baseRange * (1 + (tower.boost || 0));
  }

  function createTower(type, id, col, row) {
    var t = TOWER_TYPES[type];
    if (!t) throw new Error("Unknown battery type: " + type);
    var tower = {
      id: id, type: type, col: col, row: row, x: col + 0.5, y: row + 0.5, level: 1,
      cooldown: 0, angle: -Math.PI / 2, heading: 0, targetMode: "first", spent: t.cost,
      boost: 0, boostedBy: 0,
      // Ship's Log: this battery's own battle record, shown in its panel.
      log: { shots: 0, damage: 0, sunk: 0 }
    };
    applyLevel(tower);
    return tower;
  }

  // Price of the next level, or null at the top level.
  function upgradeCost(tower) {
    if (tower.level >= MAX_LEVEL) return null;
    return TOWER_TYPES[tower.type].levels[tower.level].upgradeCost;
  }

  // Stats the tower would have after its next upgrade (null at the top level).
  function nextLevelStats(tower) {
    if (tower.level >= MAX_LEVEL) return null;
    return TOWER_TYPES[tower.type].levels[tower.level];
  }

  // Raises the level and its stats. Paying is the caller's job.
  function levelUp(tower) {
    var cost = upgradeCost(tower);
    if (cost === null) return false;
    tower.level++;
    tower.spent += cost;
    applyLevel(tower);
    return true;
  }

  function isRaider(enemy) {
    if (enemy.raider || enemy.type === "raider") return true;
    var def = enemiesApi.ENEMY_TYPES[enemy.type];
    return !!(def && (def.raider || def.shallow));
  }

  function canHit(tower, enemy) {
    return TOWER_TYPES[tower.type].hitsRaiders || !isRaider(enemy);
  }

  function inRange(tower, enemy) {
    return Math.hypot(enemy.x - tower.x, enemy.y - tower.y) <= tower.range;
  }

  // "first" and "last" go by sailing distance left, since raiders take a shorter route.
  function score(tower, e) {
    var left = e.path ? e.path.length - e.dist : -e.dist;
    switch (tower.targetMode) {
      case "last": return left;
      case "strongest": return e.hp * 1000 - left;
      case "closest": return -Math.hypot(e.x - tower.x, e.y - tower.y);
      default: return -left;
    }
  }

  // Picks a target among living, hittable enemies in range, by targeting mode.
  // side (optional, for broadsides): 1 = starboard, -1 = port of tower.heading.
  function findTarget(tower, enemies, side) {
    var best = null, bestScore = -Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.alive || !inRange(tower, e) || !canHit(tower, e)) continue;
      if (side && sideOf(tower, e) !== side) continue;
      var s = score(tower, e);
      if (s > bestScore) { bestScore = s; best = e; }
    }
    return best;
  }

  // 1 if the enemy lies to starboard (right) of the tower's heading, -1 for port.
  function sideOf(tower, e) {
    var cross = Math.cos(tower.heading) * (e.y - tower.y) - Math.sin(tower.heading) * (e.x - tower.x);
    return cross >= 0 ? 1 : -1;
  }

  function makeShot(tower, target) {
    var def = TOWER_TYPES[tower.type];
    return {
      towerId: tower.id, towerType: tower.type, targetId: target.id,
      x: tower.x, y: tower.y, damage: tower.damage,
      splash: tower.splash || 0, slow: tower.slow || 0, slowTime: tower.slowTime || 0,
      hitsRaiders: def.hitsRaiders,
      speed: def.projectileSpeed, tx: target.x, ty: target.y, done: false,
      angle: Math.atan2(target.y - tower.y, target.x - tower.x)
    };
  }

  function nextMode(mode) {
    var i = TARGET_MODES.indexOf(mode);
    return TARGET_MODES[(i + 1) % TARGET_MODES.length];
  }

  // Advances the tower's reload. Returns the shots fired this step (often none).
  // rateMultiplier > 1 reloads faster (the England Expects signal).
  function updateTower(tower, dt, enemies, rateMultiplier) {
    var def = TOWER_TYPES[tower.type];
    if (def.support) return [];
    // A semaphore boost speeds reloading too, on top of the signal.
    tower.cooldown = Math.max(0, tower.cooldown - dt * (rateMultiplier || 1) * (1 + (tower.boost || 0)));
    if (def.fireship) return []; // game.js launches fireships when the dock is ready
    if (def.broadside) {
      // A moored ship keeps her heading and fires both broadsides together.
      if (tower.cooldown > 0) return [];
      var shots = [];
      [1, -1].forEach(function (side) {
        var t = findTarget(tower, enemies, side);
        if (t) { var s = makeShot(tower, t); s.side = side; shots.push(s); }
      });
      if (shots.length) tower.cooldown = tower.reload;
      return shots;
    }
    var target = findTarget(tower, enemies);
    if (!target) return [];
    tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
    if (tower.cooldown > 0) return [];
    tower.cooldown = tower.reload;
    return [makeShot(tower, target)];
  }

  // ---------- Semaphore boosts ----------

  // The strongest semaphore whose range reaches this battery, or null.
  // Stations never boost each other, and boosts do not stack.
  function boostSource(tower, towers) {
    if (TOWER_TYPES[tower.type].support) return null;
    var best = null;
    for (var i = 0; i < towers.length; i++) {
      var s = towers[i];
      if (s === tower || !TOWER_TYPES[s.type].support) continue;
      if (Math.hypot(s.x - tower.x, s.y - tower.y) > s.range + 1e-9) continue;
      if (!best || s.gives > best.gives || (s.gives === best.gives && s.id < best.id)) best = s;
    }
    return best;
  }

  // Sets boost, boostedBy and the boosted range on every battery.
  function applyBoosts(towers) {
    towers.forEach(function (t) {
      var src = boostSource(t, towers);
      t.boost = src ? src.gives : 0;
      t.boostedBy = src ? src.id : 0;
      t.range = t.baseRange * (1 + t.boost);
    });
  }

  var api = {
    TOWER_TYPES: TOWER_TYPES, TARGET_MODES: TARGET_MODES, MAX_LEVEL: MAX_LEVEL,
    createTower: createTower, upgradeCost: upgradeCost, nextLevelStats: nextLevelStats, levelUp: levelUp,
    isRaider: isRaider, canHit: canHit, inRange: inRange, findTarget: findTarget, sideOf: sideOf,
    nextMode: nextMode, updateTower: updateTower, boostSource: boostSource, applyBoosts: applyBoosts
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).towers = api;
  if (typeof module !== "undefined") module.exports = api;
})();
