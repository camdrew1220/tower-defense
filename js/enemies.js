// enemies.js: enemy ship types and movement along the channel. Pure logic.
(function () {
  "use strict";
  var mapApi = typeof module !== "undefined" ? require("./map.js") : window.EE.map;

  // speed is in tiles per second; reward is prize money for sinking it.
  // size is the hull length in tiles (used for drawing and hit radius).
  // lives is how many lives it costs if it slips past the line.
  // raider: takes the map's shortcut route; only batteries with hitsRaiders can fire on it.
  // lane: boats of a flotilla spread across the channel by up to this many tiles.
  // armor: thick oak sides take this much off every hit (never below 1), so
  // musket balls barely dent a ship of the line while heavy shot still tells.
  var ENEMY_TYPES = {
    gunboat:  { id: "gunboat",  name: "Gunboat",          hp: 50,   speed: 1.2,  reward: 8,   size: 0.8, lives: 1 },
    cutter:   { id: "cutter",   name: "Cutter",           hp: 28,   speed: 2.1,  reward: 6,   size: 0.75, lives: 1 },
    liner:    { id: "liner",    name: "Ship of the line", hp: 260,  speed: 0.7,  reward: 24,  size: 1.3, lives: 2, armor: 4 },
    longboat: { id: "longboat", name: "Longboat",         hp: 12,   speed: 1.5,  reward: 2,   size: 0.42, lives: 1, lane: 0.28 },
    raider:   { id: "raider",   name: "Raider",           hp: 65,   speed: 1.35, reward: 12,  size: 0.85, lives: 1, raider: true },
    flagship: { id: "flagship", name: "Flagship",         hp: 1200, speed: 0.45, reward: 150, size: 1.9, lives: 5, boss: true, armor: 6 }
  };

  // Deterministic spread in [-1, 1] from an id, so flotillas look the same each run.
  function laneFor(id) { return ((id * 7919) % 9) / 4 - 1; }

  // path: the route this ship follows (raiders get the map's shortcut).
  // hpScale: wave-by-wave toughening (1 = base health).
  function createEnemy(type, id, path, hpScale) {
    var t = ENEMY_TYPES[type];
    if (!t) throw new Error("Unknown enemy type: " + type);
    var hp = Math.round(t.hp * (hpScale || 1));
    var e = {
      id: id, type: type, hp: hp, maxHp: hp, speed: t.speed, reward: t.reward,
      lives: t.lives || 1, armor: t.armor || 0, raider: !!t.raider, boss: !!t.boss,
      lane: t.lane ? laneFor(id) * t.lane : 0,
      path: path, dist: 0, x: 0, y: 0, angle: 0,
      alive: true, leaked: false
    };
    place(e);
    return e;
  }

  function place(enemy) {
    if (!enemy.path) return;
    var pos = mapApi.positionAt(enemy.path, enemy.dist), lane = enemy.lane || 0;
    enemy.angle = pos.angle;
    enemy.x = pos.x - Math.sin(pos.angle) * lane;
    enemy.y = pos.y + Math.cos(pos.angle) * lane;
  }

  // Sailing distance left before this ship slips past the line.
  function remaining(enemy) { return enemy.path ? enemy.path.length - enemy.dist : -enemy.dist; }

  // Moves an enemy along its own route (path is only a fallback for ships
  // made without one). Marks it leaked when it passes the end.
  function moveEnemy(enemy, dt, path) {
    if (!enemy.alive) return;
    if (!enemy.path) enemy.path = path;
    enemy.dist += enemy.speed * dt;
    if (enemy.dist >= enemy.path.length) {
      enemy.dist = enemy.path.length;
      enemy.alive = false;
      enemy.leaked = true;
    }
    place(enemy);
  }

  // Damage a shot of `amount` does after the ship's armour.
  function damageAfterArmor(enemy, amount) {
    return enemy.armor ? Math.max(1, amount - enemy.armor) : amount;
  }

  // Returns true if the hit sank the enemy.
  function damageEnemy(enemy, amount) {
    if (!enemy.alive) return false;
    enemy.hp -= damageAfterArmor(enemy, amount);
    if (enemy.hp <= 0) { enemy.hp = 0; enemy.alive = false; return true; }
    return false;
  }

  var api = { ENEMY_TYPES: ENEMY_TYPES, createEnemy: createEnemy, remaining: remaining, moveEnemy: moveEnemy, damageEnemy: damageEnemy, damageAfterArmor: damageAfterArmor };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).enemies = api;
  if (typeof module !== "undefined") module.exports = api;
})();
