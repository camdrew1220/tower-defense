// game.js: battle state, economy, lives, wave flow and the update step.
// Pure logic: no drawing, no DOM, no audio. Drawing and sound react to
// state.events, which update() fills and the caller clears each frame.
(function () {
  "use strict";
  var isNode = typeof module !== "undefined";
  var mapApi = isNode ? require("./map.js") : window.EE.map;
  var enemiesApi = isNode ? require("./enemies.js") : window.EE.enemies;
  var towersApi = isNode ? require("./towers.js") : window.EE.towers;
  var wavesApi = isNode ? require("./waves.js") : window.EE.waves;

  var START_MONEY = 150;
  var START_LIVES = 20;
  var SELL_REFUND = 0.7;
  var HIT_RADIUS = 0.35; // tiles: how close a shot must get to count as a hit

  // Phases: "build" (between waves), "wave" (ships sailing), "won", "lost".
  function createGame(battleId) {
    var map = mapApi.createMap(battleId);
    return {
      battleId: battleId, map: map,
      money: START_MONEY, lives: START_LIVES,
      enemies: [], towers: [], projectiles: [], events: [],
      waves: wavesApi.getWaves(battleId),
      waveIndex: -1, waveTime: 0, schedule: [], phase: "build",
      time: 0, nextId: 1, shipsSunk: 0
    };
  }

  function emit(state, type, data) {
    var e = data || {};
    e.type = type;
    state.events.push(e);
  }

  function towerAt(state, c, r) {
    for (var i = 0; i < state.towers.length; i++) {
      var t = state.towers[i];
      if (t.col === c && t.row === r) return t;
    }
    return null;
  }

  // Returns { ok, reason } so the interface can say why a tile is refused.
  function canBuild(state, type, c, r) {
    var def = towersApi.TOWER_TYPES[type];
    if (!def) return { ok: false, reason: "Unknown battery" };
    if (state.phase === "won" || state.phase === "lost") return { ok: false, reason: "The battle is over" };
    if (!mapApi.isBuildable(state.map, c, r)) return { ok: false, reason: "Batteries go on land beside the channel" };
    if (towerAt(state, c, r)) return { ok: false, reason: "A battery is already here" };
    if (state.money < def.cost) return { ok: false, reason: "Not enough prize money" };
    return { ok: true };
  }

  function buildTower(state, type, c, r) {
    var check = canBuild(state, type, c, r);
    if (!check.ok) return null;
    var tower = towersApi.createTower(type, state.nextId++, c, r);
    state.money -= towersApi.TOWER_TYPES[type].cost;
    state.towers.push(tower);
    emit(state, "build", { towerId: tower.id, towerType: type, x: tower.x, y: tower.y });
    return tower;
  }

  function sellTower(state, towerId) {
    var i = state.towers.findIndex(function (t) { return t.id === towerId; });
    if (i < 0) return 0;
    var t = state.towers[i];
    var refund = Math.floor(t.spent * SELL_REFUND);
    state.towers.splice(i, 1);
    state.money += refund;
    emit(state, "sell", { towerId: t.id, x: t.x, y: t.y, refund: refund });
    return refund;
  }

  function hasNextWave(state) { return state.waveIndex + 1 < state.waves.length; }

  function startNextWave(state) {
    if (state.phase !== "build" || !hasNextWave(state)) return false;
    state.waveIndex++;
    state.waveTime = 0;
    state.schedule = wavesApi.buildSchedule(state.waves[state.waveIndex]);
    state.phase = "wave";
    emit(state, "waveStart", { wave: state.waveIndex });
    return true;
  }

  function findEnemy(state, id) {
    for (var i = 0; i < state.enemies.length; i++) if (state.enemies[i].id === id) return state.enemies[i];
    return null;
  }

  function spawnDue(state) {
    while (state.schedule.length && state.schedule[0].time <= state.waveTime) {
      var s = state.schedule.shift();
      var e = enemiesApi.createEnemy(s.type, state.nextId++, state.map.path);
      state.enemies.push(e);
      emit(state, "spawn", { enemyId: e.id, enemyType: e.type });
    }
  }

  function updateProjectiles(state, dt) {
    for (var i = 0; i < state.projectiles.length; i++) {
      var p = state.projectiles[i];
      var target = findEnemy(state, p.targetId);
      if (target && target.alive) { p.tx = target.x; p.ty = target.y; }
      var dx = p.tx - p.x, dy = p.ty - p.y;
      var d = Math.hypot(dx, dy);
      var step = p.speed * dt;
      if (d <= Math.max(step, HIT_RADIUS)) {
        p.x = p.tx; p.y = p.ty; p.done = true;
        if (target && target.alive) {
          var sank = enemiesApi.damageEnemy(target, p.damage);
          emit(state, "hit", { x: p.x, y: p.y, towerType: p.towerType, enemyId: target.id });
          if (sank) {
            state.money += target.reward;
            state.shipsSunk++;
            emit(state, "sunk", { enemyId: target.id, enemyType: target.type, x: target.x, y: target.y, angle: target.angle, reward: target.reward });
          }
        } else {
          emit(state, "miss", { x: p.x, y: p.y, towerType: p.towerType });
        }
      } else {
        p.x += dx / d * step; p.y += dy / d * step;
      }
    }
    state.projectiles = state.projectiles.filter(function (p) { return !p.done; });
  }

  // Advances the battle by dt seconds (callers should pass small steps).
  function update(state, dt) {
    if (state.phase !== "wave" && state.phase !== "build") return;
    state.time += dt;

    if (state.phase === "wave") {
      state.waveTime += dt;
      spawnDue(state);
    }

    state.enemies.forEach(function (e) {
      enemiesApi.moveEnemy(e, dt, state.map.path);
      if (e.leaked) {
        e.leaked = false;
        e.escaped = true;
        state.lives = Math.max(0, state.lives - 1);
        emit(state, "leak", { enemyId: e.id, enemyType: e.type });
      }
    });

    state.towers.forEach(function (t) {
      var shot = towersApi.updateTower(t, dt, state.enemies, 1);
      if (shot) {
        state.projectiles.push(shot);
        emit(state, "fire", { towerId: t.id, towerType: t.type, x: t.x, y: t.y, angle: t.angle });
      }
    });

    updateProjectiles(state, dt);
    state.enemies = state.enemies.filter(function (e) { return e.alive; });

    if (state.lives <= 0) {
      state.phase = "lost";
      emit(state, "defeat", {});
      return;
    }

    if (state.phase === "wave" && state.schedule.length === 0 && state.enemies.length === 0) {
      var bonus = wavesApi.waveBonus(state.waveIndex);
      state.money += bonus;
      emit(state, "waveCleared", { wave: state.waveIndex, bonus: bonus });
      if (hasNextWave(state)) {
        state.phase = "build";
      } else {
        state.phase = "won";
        emit(state, "victory", { lives: state.lives });
      }
    }
  }

  var api = {
    START_MONEY: START_MONEY, START_LIVES: START_LIVES, SELL_REFUND: SELL_REFUND,
    createGame: createGame, canBuild: canBuild, buildTower: buildTower, sellTower: sellTower,
    towerAt: towerAt, startNextWave: startNextWave, hasNextWave: hasNextWave, update: update
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).game = api;
  if (typeof module !== "undefined") module.exports = api;
})();
