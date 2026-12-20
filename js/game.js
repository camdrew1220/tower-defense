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

  var START_MONEY = 200;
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
      enemies: [], towers: [], projectiles: [], fireships: [], events: [],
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
    } else {
      // A land battery faces the channel (its model, and its gun until it aims).
      tower.heading = channelFacing(state.map.path, tower.x, tower.y);
      tower.angle = tower.heading;
    }
    state.towers.push(tower);
    towersApi.applyBoosts(state.towers);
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

  // Direction from (x, y) to the nearest point of the channel.
  function channelFacing(path, x, y) {
    var best = Infinity, px = x + 1, py = y;
    path.segments.forEach(function (s) {
      var dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
      var t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (y - s.a.y) * dy) / (dx * dx + dy * dy)));
      var qx = s.a.x + dx * t, qy = s.a.y + dy * t, d = Math.hypot(qx - x, qy - y);
      if (d < best - 1e-9) { best = d; px = qx; py = qy; }
    });
    return Math.atan2(py - y, px - x);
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
    towersApi.applyBoosts(state.towers);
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
    towersApi.applyBoosts(state.towers);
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

  // ---------- Semaphore links ----------

  // The semaphore station boosting this battery, or null.
  function boostedBy(state, tower) {
    return tower && tower.boostedBy ? findTower(state, tower.boostedBy) : null;
  }

  // Every boost as { from: station, to: battery }, for drawing linking lines.
  function boostLinks(state) {
    var links = [];
    state.towers.forEach(function (t) {
      var s = boostedBy(state, t);
      if (s) links.push({ from: s, to: t });
    });
    return links;
  }

  // ---------- Fireships ----------

  var FIRESHIP_SPEED = 1.8;     // tiles per second, against the enemy's flow
  var FIRESHIP_REACH = 2.5;     // a fireship sails at most range * this far, then burns out
  var RAM_RADIUS = 0.45;        // tiles: how close it must get to ram a ship
  var ENEMY_GUN_RANGE = 1.4;    // tiles: enemy ships fire on a fireship this close
  // Damage per second each ship type's guns do to a fireship in range.
  var ENEMY_GUNS = { gunboat: 10, cutter: 6, liner: 26, longboat: 3, raider: 8, flagship: 45 };

  // Sailing distance along a route of the point nearest (x, y).
  function pathDistAt(path, x, y) {
    var best = Infinity, at = 0;
    path.segments.forEach(function (s) {
      var dx = s.b.x - s.a.x, dy = s.b.y - s.a.y;
      var t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (y - s.a.y) * dy) / (dx * dx + dy * dy)));
      var d = Math.hypot(s.a.x + dx * t - x, s.a.y + dy * t - y);
      if (d < best - 1e-9) { best = d; at = s.start + s.length * t; }
    });
    return at;
  }

  function canBurn(e) { return e.alive && !towersApi.isRaider(e); }

  // A ship the dock would send a fireship at: in range, on the channel and
  // not yet past the dock (a fireship only sails against the flow).
  function dockHasTarget(state, dock, launchDist) {
    return state.enemies.some(function (e) {
      return canBurn(e) && e.path === state.map.path && e.dist <= launchDist + 0.3 &&
        Math.hypot(e.x - dock.x, e.y - dock.y) <= dock.range;
    });
  }

  function launchFireships(state, dock) {
    if (dock.cooldown > 0) return;
    var path = state.map.path;
    if (dock.launchDist === undefined) dock.launchDist = pathDistAt(path, dock.x, dock.y);
    if (!dockHasTarget(state, dock, dock.launchDist)) return;
    dock.cooldown = dock.reload;
    var n = dock.count || 1;
    for (var i = 0; i < n; i++) {
      // A pair sails abreast, a little apart, the second a boat's length behind.
      var lane = n > 1 ? (i === 0 ? -0.16 : 0.16) : 0;
      var f = {
        id: state.nextId++, towerId: dock.id, dist: dock.launchDist + i * 0.35, start: dock.launchDist,
        reach: dock.range * FIRESHIP_REACH, lane: lane, hp: dock.hp, maxHp: dock.hp,
        damage: dock.damage, burn: dock.burn, burnTime: dock.burnTime, spread: dock.spread,
        x: dock.x, y: dock.y, angle: 0, alive: true
      };
      placeFireship(f, path);
      state.fireships.push(f);
      emit(state, "launch", { towerId: dock.id, fireshipId: f.id, x: f.x, y: f.y, angle: f.angle });
    }
  }

  function placeFireship(f, path) {
    var p = mapApi.positionAt(path, f.dist);
    f.angle = p.angle + Math.PI;
    f.x = p.x - Math.sin(p.angle) * f.lane;
    f.y = p.y + Math.cos(p.angle) * f.lane;
  }

  // Sets a ship ablaze. Fire from a ram can jump to neighbours; caught fire cannot.
  function ignite(state, f, e, spreads) {
    var fresh = !(e.burnTimer > 0);
    e.burnDps = Math.max(fresh ? 0 : e.burnDps, f.burn);
    e.burnTimer = Math.max(e.burnTimer || 0, f.burnTime);
    e.burnBy = f.towerId;
    if (spreads) { e.burnSpread = f.spread; e.burnSource = f; }
    if (fresh) emit(state, "ignite", { enemyId: e.id, x: e.x, y: e.y, spread: !spreads });
  }

  function updateFireships(state, dt) {
    var path = state.map.path;
    state.fireships.forEach(function (f) {
      if (!f.alive) return;
      // Enemy guns in range pound it as it closes.
      state.enemies.forEach(function (e) {
        if (e.alive && Math.hypot(e.x - f.x, e.y - f.y) <= ENEMY_GUN_RANGE) f.hp -= (ENEMY_GUNS[e.type] || 8) * dt;
      });
      if (f.hp <= 0) {
        f.alive = false;
        emit(state, "fireshipLost", { fireshipId: f.id, x: f.x, y: f.y, shotDown: true });
        return;
      }
      f.dist -= FIRESHIP_SPEED * dt;
      placeFireship(f, path);
      var target = null, bestD = RAM_RADIUS;
      state.enemies.forEach(function (e) {
        if (!canBurn(e)) return;
        var d = Math.hypot(e.x - f.x, e.y - f.y);
        if (d <= bestD) { bestD = d; target = e; }
      });
      if (target) {
        f.alive = false;
        emit(state, "ram", { fireshipId: f.id, enemyId: target.id, x: target.x, y: target.y });
        ignite(state, f, target, true);
        strike(state, { towerId: f.towerId, towerType: "fireship", slow: 0 }, target, f.damage);
        return;
      }
      if (f.dist <= 0 || f.start - f.dist >= f.reach) {
        f.alive = false;
        emit(state, "fireshipLost", { fireshipId: f.id, x: f.x, y: f.y, shotDown: false });
      }
    });
    state.fireships = state.fireships.filter(function (f) { return f.alive; });
  }

  // Burning ships take damage every step (fire ignores armour) and a ship
  // that was rammed sets alight any ship that comes close while it burns.
  function updateBurning(state, dt) {
    state.enemies.forEach(function (e) {
      if (!(e.burnTimer > 0) || !e.alive) return;
      if (e.burnSpread) {
        state.enemies.forEach(function (o) {
          if (o !== e && canBurn(o) && !(o.burnTimer > 0) && Math.hypot(o.x - e.x, o.y - e.y) <= e.burnSpread) {
            ignite(state, e.burnSource, o, false);
          }
        });
      }
      e.burnAcc = (e.burnAcc || 0) + e.burnDps * Math.min(dt, e.burnTimer);
      e.burnTimer = Math.max(0, e.burnTimer - dt);
      // Whole points only, so health stays an integer like every other hit.
      var whole = Math.floor(e.burnAcc);
      if (whole > 0) {
        e.burnAcc -= whole;
        burnDamage(state, e, whole);
      }
      if (e.burnTimer === 0 && e.alive) {
        e.burnSpread = 0; e.burnSource = null; e.burnAcc = 0;
        emit(state, "burnEnd", { enemyId: e.id });
      }
    });
  }

  function burnDamage(state, e, amount) {
    var before = e.hp;
    e.hp = Math.max(0, e.hp - amount);
    var owner = findTower(state, e.burnBy);
    if (owner && owner.log) owner.log.damage += before - e.hp;
    if (e.hp > 0) return;
    e.alive = false;
    if (owner && owner.log) owner.log.sunk++;
    state.money += e.reward;
    state.shipsSunk++;
    emit(state, "sunk", { enemyId: e.id, enemyType: e.type, x: e.x, y: e.y, angle: e.angle, reward: e.reward });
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

    updateBurning(state, dt);
    towersApi.applyBoosts(state.towers);

    state.towers.forEach(function (t) {
      var rate = state.signal.active > 0 ? SIGNAL_BOOST : 1;
      towersApi.updateTower(t, dt, state.enemies, rate).forEach(function (shot) {
        state.projectiles.push(shot);
        if (t.log) t.log.shots++;
        emit(state, "fire", { towerId: t.id, towerType: t.type, x: t.x, y: t.y, angle: shot.angle, side: shot.side || 0, heading: t.heading });
      });
      if (towersApi.TOWER_TYPES[t.type].fireship) launchFireships(state, t);
    });

    updateFireships(state, dt);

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
    channelHeading: channelHeading, channelFacing: channelFacing, pathDistAt: pathDistAt, boostedBy: boostedBy, boostLinks: boostLinks,
    FIRESHIP_SPEED: FIRESHIP_SPEED, ENEMY_GUNS: ENEMY_GUNS, ENEMY_GUN_RANGE: ENEMY_GUN_RANGE, setTargetMode: setTargetMode, useSignal: useSignal, signalStatus: signalStatus, findTower: findTower,
    towerAt: towerAt, startNextWave: startNextWave, canCallEarly: canCallEarly, earlyReward: earlyReward, hasNextWave: hasNextWave, update: update
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).game = api;
  if (typeof module !== "undefined") module.exports = api;
})();
