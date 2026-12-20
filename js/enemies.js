// enemies.js: enemy ship types and movement along the channel. Pure logic.
(function () {
  "use strict";
  var mapApi = typeof module !== "undefined" ? require("./map.js") : window.EE.map;

  // speed is in tiles per second; reward is prize money for sinking it.
  // size is the hull length in tiles (used for drawing and hit radius).
  var ENEMY_TYPES = {
    gunboat: { id: "gunboat", name: "Gunboat", hp: 50, speed: 1.2, reward: 8, size: 0.8 }
  };

  function createEnemy(type, id, path) {
    var t = ENEMY_TYPES[type];
    if (!t) throw new Error("Unknown enemy type: " + type);
    var pos = mapApi.positionAt(path, 0);
    return {
      id: id, type: type, hp: t.hp, maxHp: t.hp, speed: t.speed, reward: t.reward,
      dist: 0, x: pos.x, y: pos.y, angle: pos.angle,
      alive: true, leaked: false
    };
  }

  // Moves an enemy along the path. Marks it leaked when it passes the end.
  function moveEnemy(enemy, dt, path) {
    if (!enemy.alive) return;
    enemy.dist += enemy.speed * dt;
    if (enemy.dist >= path.length) {
      enemy.dist = path.length;
      enemy.alive = false;
      enemy.leaked = true;
    }
    var pos = mapApi.positionAt(path, enemy.dist);
    enemy.x = pos.x; enemy.y = pos.y; enemy.angle = pos.angle;
  }

  // Returns true if the hit sank the enemy.
  function damageEnemy(enemy, amount) {
    if (!enemy.alive) return false;
    enemy.hp -= amount;
    if (enemy.hp <= 0) { enemy.hp = 0; enemy.alive = false; return true; }
    return false;
  }

  var api = { ENEMY_TYPES: ENEMY_TYPES, createEnemy: createEnemy, moveEnemy: moveEnemy, damageEnemy: damageEnemy };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).enemies = api;
  if (typeof module !== "undefined") module.exports = api;
})();
