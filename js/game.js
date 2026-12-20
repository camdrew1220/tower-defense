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
  var SIGNAL_DURATION = 10; // seconds the England Expects signal flies
  var SIGNAL_RECHARGE = 60; // seconds from raising it until it can fly again
  var SIGNAL_BOOST = 1.5;   // fire-rate multiplier while it flies

  // Phases: "build" (between waves), "wave" (ships sailing), "won", "lost".
  // options.unlocked: list of locked battery types the player has earned
  // (HMS Victory, after winning The Nile).
  function createGame(battleId, options) {
    var map = mapApi.createMap(battleId);
    var unlocked = {};
    ((options && options.unlocked) || []).forEach(function (t) { unlocked[t] = true; });
    return {
      unlocked: unlocked, signal: { active: 0, recharge: 0 },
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

  function isUnlocked(state, type) {
    var def = towersApi.TOWER_TYPES[type];
    return !!def && (!def.locked || !!state.unlocked[type]);
  }

  // True if the tile suits this battery type (ignores money and occupancy).
  function canPlaceOn(state, type, c, r) {
    var def = towersApi.TOWER_TYPES[type];
    if (!def) return false;
    if (def.placement === "water") {
      return mapApi.tileAt(state.map, c, r) === mapApi.TILE.SEA && mapApi.besideChannel(state.map, c, r);
    }
    return mapApi.isBuildable(state.map, c, r);
  }

  // Returns { ok, reason } so the interface can say why a tile is refused.
  function canBuild(state, type, c, r) {
    var def = towersApi.TOWER_TYPES[type];
    if (!def) return { ok: false, reason: "Unknown battery" };
    if (state.phase === "won" || state.phase === "lost") return { ok: false, reason: "The battle is over" };
    if (!isUnlocked(state, type)) return { ok: false, reason: def.name + " is unlocked by winning The Nile" };
    if (def.unique && state.towers.some(function (t) { return t.type === type; })) return { ok: false, reason: "Only one " + def.name + " per battle" };
    if (!canPlaceOn(state, type, c, r)) {
      return { ok: false, reason: def.placement === "water" ? def.name + " moors on open water beside the channel" : "Batteries go on land beside the channel" };
    }
    if (towerAt(state, c, r)) return { ok: false, reason: "A battery is already here" };
    if (state.money < def.cost) return { ok: false, reason: "Not enough prize money" };
    return { ok: true };
  }

  function buildTower(state, type, c, r) {
    var check = canBuild(state, type, c, r);
    if (!check.ok) return null;
    var tower = towersApi.createTower(type, state.nextId++, c, r);
    state.money -= towersApi.TOWER_TYPES[type].cost;
    if (towersApi.TOWER_TYPES[type].broadside) {
      tower.heading = channelHeading(state.map.path, tower.x, tower.y);
      tower.angle = tower.heading;
    }
    state.towers.push(tower);
    emit(state, "build", { towerId: tower.id, towerType: type, x: tower.x, y: tower.y });
    return tower;
  }

  // Direction of the nearest stretch of channel, so a moored ship lies along it.
  function channelHeading(path, x, y) {
    var best = Infinity, angle = 0;
    path.segments.forEach(function (s) {
      var dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
      var t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (y - s.a.y) * dy) / (dx * dx + dy * dy)));
      var d = Math.hypot(s.a.x + dx * t - x, s.a.y + dy * t - y);
      if (d < best - 1e-9) { best = d; angle = s.angle; }
    });
    return angle;
  }

  function findTower(state, id) {
    for (var i = 0; i < state.towers.length; i++) if (state.towers[i].id === id) return state.towers[i];
    return null;
  }

  // Returns { ok, reason, cost } for the tower's next level.
  function canUpgrade(state, towerId) {
    var t = findTower(state, towerId);
    if (!t) return { ok: false, reason: "No such battery" };
    if (state.phase === "won" || state.phase === "lost") return { ok: false, reason: "The battle is over" };
    var cost = towersApi.upgradeCost(t);
    if (cost === null) return { ok: false, reason: "Fully upgraded", cost: null };
    if (state.money < cost) return { ok: false, reason: "Not enough prize money", cost: cost };
    return { ok: true, cost: cost };
  }

  function upgradeTower(state, towerId) {
    var check = canUpgrade(state, towerId);
    if (!check.ok) return false;
    var t = findTower(state, towerId);
    state.money -= check.cost;
    towersApi.levelUp(t);
    emit(state, "upgrade", { towerId: t.id, towerType: t.type, level: t.level, x: t.x, y: t.y, cost: check.cost });
    return true;
  }

  function setTargetMode(state, towerId, mode) {
    var t = findTower(state, towerId);
    if (!t || towersApi.TARGET_MODES.indexOf(mode) < 0) return false;
    t.targetMode = mode;
    return true;
  }

  // ---------- England Expects signal ----------

  function signalStatus(state) {
    var s = state.signal;
    var over = state.phase === "won" || state.phase === "lost";
    return {
      active: s.active > 0, ready: s.recharge <= 0 && !over,
      charge: 1 - s.recharge / SIGNAL_RECHARGE, remaining: s.active, recharge: s.recharge
    };
  }

  function useSignal(state) {
    if (!signalStatus(state).ready) return false;
    state.signal.active = SIGNAL_DURATION;
    state.signal.recharge = SIGNAL_RECHARGE;
    emit(state, "signal", { duration: SIGNAL_DURATION });
    return true;
  }

  function updateSignal(state, dt) {
    var s = state.signal;
    if (s.active > 0) {
      s.active = Math.max(0, s.active - dt);
      if (s.active === 0) emit(state, "signalEnd", {});
    }
    s.recharge = Math.max(0, s.recharge - dt);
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

  // The next wave may be sent early once every ship of this one is at sea.
  function canCallEarly(state) {
    return state.phase === "wave" && state.schedule.length === 0 && state.enemies.length > 0 && hasNextWave(state);
  }

  // Prize money for sending the next wave now: this wave's clear bonus
  // (paid at once, since the wave never "clears" on its own) plus an early bonus.
  function earlyReward(state) {
    if (!canCallEarly(state)) return 0;
    return wavesApi.waveBonus(state.waveIndex) + wavesApi.earlyBonus(state.waveIndex);
  }

  function startNextWave(state) {
    if (canCallEarly(state)) {
      var early = wavesApi.earlyBonus(state.waveIndex), clear = wavesApi.waveBonus(state.waveIndex);
      state.money += early + clear;
      emit(state, "earlyWave", { wave: state.waveIndex, bonus: early + clear });
    } else if (state.phase !== "build" || !hasNextWave(state)) return false;
    state.waveIndex++;
    state.waveTime = 0;
    state.schedule = wavesApi.buildSchedule(state.waves[state.waveIndex]);
    state.phase = "wave";
    emit(state, "waveStart", { wave: state.waveIndex, boss: wavesApi.hasBoss(state.waves[state.waveIndex]) });
    return true;
  }

  function findEnemy(state, id) {
    for (var i = 0; i < state.enemies.length; i++) if (state.enemies[i].id === id) return state.enemies[i];
    return null;
  }

  function spawnDue(state) {
    while (state.schedule.length && state.schedule[0].time <= state.waveTime) {
      var s = state.schedule.shift();
      var def = enemiesApi.ENEMY_TYPES[s.type];
      var route = def && def.raider ? state.map.raiderPath : state.map.path;
      var e = enemiesApi.createEnemy(s.type, state.nextId++, route, s.hpScale);
      state.enemies.push(e);
      emit(state, "spawn", { enemyId: e.id, enemyType: e.type, boss: e.boss });
    }
  }

  var SPLASH_FACTOR = 0.6; // ships beside the one aimed at take this share

  function findTower(state, id) {
    for (var i = 0; i < state.towers.length; i++) if (state.towers[i].id === id) return state.towers[i];
    return null;
  }

  function strike(state, p, enemy, amount) {
    var hpBefore = enemy.hp;
    var sank = enemiesApi.damageEnemy(enemy, Math.round(amount));
    // Credit the battery that fired (it may have been sold while the shot flew).
    // Damage counts only the hull actually knocked off, not overkill.
    var owner = findTower(state, p.towerId);
    if (owner && owner.log) {
      owner.log.damage += Math.max(0, hpBefore - enemy.hp);
      if (sank) owner.log.sunk++;
    }
    emit(state, "hit", { x: enemy.x, y: enemy.y, towerType: p.towerType, enemyId: enemy.id });
    if (p.slow > 0 && enemy.alive) {
      enemy.slowFactor = enemy.slowTimer > 0 ? Math.min(enemy.slowFactor, p.slow) : p.slow;
      enemy.slowTimer = Math.max(enemy.slowTimer || 0, p.slowTime);
    }
    if (sank) {
      state.money += enemy.reward;
      state.shipsSunk++;
      emit(state, "sunk", { enemyId: enemy.id, enemyType: enemy.type, x: enemy.x, y: enemy.y, angle: enemy.angle, reward: enemy.reward });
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
        var struck = false;
        if (target && target.alive) { strike(state, p, target, p.damage); struck = true; }
        if (p.splash > 0) {
          // Carronade shot bursts and hurts every ship close to where it lands.
          state.enemies.forEach(function (e) {
            if (e === target || !e.alive || (!p.hitsRaiders && towersApi.isRaider(e))) return;
            if (Math.hypot(e.x - p.x, e.y - p.y) <= p.splash) { strike(state, p, e, p.damage * SPLASH_FACTOR); struck = true; }
          });
          emit(state, "burst", { x: p.x, y: p.y, radius: p.splash, towerType: p.towerType });
        }
        if (!struck) emit(state, "miss", { x: p.x, y: p.y, towerType: p.towerType });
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

    updateSignal(state, dt);

    state.enemies.forEach(function (e) {
      // Chain shot leaves torn sails: the ship sails slower until they're mended.
      var slow = 1;
      if (e.slowTimer > 0) {
        slow = e.slowFactor;
        e.slowTimer = Math.max(0, e.slowTimer - dt);
      }
      enemiesApi.moveEnemy(e, dt * slow, state.map.path);
      if (e.leaked) {
        e.leaked = false;
        e.escaped = true;
        state.lives = Math.max(0, state.lives - (e.lives || 1));
        emit(state, "leak", { enemyId: e.id, enemyType: e.type, lives: e.lives || 1 });
      }
    });

    state.towers.forEach(function (t) {
      var rate = state.signal.active > 0 ? SIGNAL_BOOST : 1;
      towersApi.updateTower(t, dt, state.enemies, rate).forEach(function (shot) {
        state.projectiles.push(shot);
        if (t.log) t.log.shots++;
        emit(state, "fire", { towerId: t.id, towerType: t.type, x: t.x, y: t.y, angle: shot.angle, side: shot.side || 0, heading: t.heading });
      });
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
    SIGNAL_DURATION: SIGNAL_DURATION, SIGNAL_RECHARGE: SIGNAL_RECHARGE, SIGNAL_BOOST: SIGNAL_BOOST,
    createGame: createGame, canBuild: canBuild, buildTower: buildTower, sellTower: sellTower,
    isUnlocked: isUnlocked, canPlaceOn: canPlaceOn, canUpgrade: canUpgrade, upgradeTower: upgradeTower,
    channelHeading: channelHeading, setTargetMode: setTargetMode, useSignal: useSignal, signalStatus: signalStatus, findTower: findTower,
    towerAt: towerAt, startNextWave: startNextWave, canCallEarly: canCallEarly, earlyReward: earlyReward, hasNextWave: hasNextWave, update: update
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).game = api;
  if (typeof module !== "undefined") module.exports = api;
})();
