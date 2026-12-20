// towers.js: battery types, targeting and firing. Pure logic.
(function () {
  "use strict";

  // range in tiles, reload in seconds between shots, damage per shot,
  // projectileSpeed in tiles per second.
  var TOWER_TYPES = {
    marines: {
      id: "marines", name: "Royal Marines", key: "1", cost: 50,
      range: 2.5, reload: 0.6, damage: 7, projectileSpeed: 14, hitsRaiders: true
    }
  };

  var TARGET_MODES = ["first", "last", "strongest", "closest"];

  function createTower(type, id, col, row) {
    var t = TOWER_TYPES[type];
    if (!t) throw new Error("Unknown battery type: " + type);
    return {
      id: id, type: type, col: col, row: row, x: col + 0.5, y: row + 0.5,
      range: t.range, reload: t.reload, damage: t.damage,
      cooldown: 0, angle: -Math.PI / 2, targetMode: "first", spent: t.cost
    };
  }

  function inRange(tower, enemy) {
    return Math.hypot(enemy.x - tower.x, enemy.y - tower.y) <= tower.range;
  }

  // Picks a target among living enemies in range, by the tower's targeting mode.
  function findTarget(tower, enemies) {
    var best = null, bestScore = -Infinity;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (!e.alive || !inRange(tower, e)) continue;
      var score;
      switch (tower.targetMode) {
        case "last": score = -e.dist; break;
        case "strongest": score = e.hp * 1000 + e.dist; break;
        case "closest": score = -Math.hypot(e.x - tower.x, e.y - tower.y); break;
        default: score = e.dist;
      }
      if (score > bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  // Advances the tower's reload. Returns a projectile when it fires, else null.
  // rateMultiplier > 1 fires faster (for the signal ability later).
  function updateTower(tower, dt, enemies, rateMultiplier) {
    tower.cooldown = Math.max(0, tower.cooldown - dt * (rateMultiplier || 1));
    var target = findTarget(tower, enemies);
    if (!target) return null;
    tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
    if (tower.cooldown > 0) return null;
    tower.cooldown = tower.reload;
    return {
      towerId: tower.id, towerType: tower.type, targetId: target.id,
      x: tower.x, y: tower.y, damage: tower.damage,
      speed: TOWER_TYPES[tower.type].projectileSpeed,
      tx: target.x, ty: target.y, done: false
    };
  }

  var api = { TOWER_TYPES: TOWER_TYPES, TARGET_MODES: TARGET_MODES, createTower: createTower,
    inRange: inRange, findTarget: findTarget, updateTower: updateTower };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).towers = api;
  if (typeof module !== "undefined") module.exports = api;
})();
