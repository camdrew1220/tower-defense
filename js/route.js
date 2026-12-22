// route.js: where the enemy comes from and the way it sails, for the
// renderers to mark on the water. Pure logic (no drawing), runs in Node.
//   routeEnds(map, path): where a route enters and leaves the map.
//   marks(path, opts): drifting chevrons along a route.
//   ghost(path, t, opts): the preview ship's place on its loop.
//   showGhost(state), raidersNext(state), showRaiderRoute(state): when.
//   laneLevel(state, placing): how bright the chevrons should be.
//   fortSpot(map, ends): where the signal fort stands, beside the way out.
//   alarm(age): the fort's beacon and the red line after a ship escapes.
(function () {
  "use strict";
  var mapApi = typeof module !== "undefined" ? require("./map.js") : window.EE.map;

  function inside(map, p, margin) {
    margin = margin || 0;
    return p.x >= margin && p.y >= margin && p.x <= map.cols - margin && p.y <= map.rows - margin;
  }

  // Distance along the path where it first comes onto the map, and where it
  // last leaves it, each a little inside the edge so markers stay in view.
  function routeEnds(map, path, margin) {
    path = path || map.path;
    margin = margin === undefined ? 0.35 : margin;
    var step = 0.05, enter = 0, leave = path.length, d;
    for (d = 0; d <= path.length; d += step) {
      if (inside(map, mapApi.positionAt(path, d), margin)) { enter = d; break; }
    }
    for (d = path.length; d >= 0; d -= step) {
      if (inside(map, mapApi.positionAt(path, d), margin)) { leave = d; break; }
    }
    var a = mapApi.positionAt(path, enter), b = mapApi.positionAt(path, leave);
    return {
      enter: enter, leave: leave,
      entry: { x: a.x, y: a.y, angle: a.angle },
      exit: { x: b.x, y: b.y, angle: b.angle }
    };
  }

  // Heading at a distance, eased round corners so chevrons swing through a
  // bend instead of snapping.
  function headingAt(path, d, ease) {
    var a = mapApi.positionAt(path, Math.max(0, d - ease)), b = mapApi.positionAt(path, Math.min(path.length, d + ease));
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) return mapApi.positionAt(path, d).angle;
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  // Chevrons every `spacing` tiles between the route's ends, slid forward by
  // `offset` (the renderer passes time × speed so they drift with the flow).
  // Each mark has x, y, angle, dist and fade (0 at the ends, 1 in the middle).
  function marks(path, opts) {
    opts = opts || {};
    var spacing = opts.spacing || 0.75;
    var from = opts.from || 0, to = opts.to === undefined ? path.length : opts.to;
    var fadeLen = opts.fadeLen === undefined ? 0.8 : opts.fadeLen;
    var off = ((opts.offset || 0) % spacing + spacing) % spacing;
    var out = [];
    for (var d = from + off; d <= to; d += spacing) {
      var p = mapApi.positionAt(path, d);
      var fade = fadeLen > 0 ? Math.max(0, Math.min(1, (d - from) / fadeLen, (to - d) / fadeLen)) : 1;
      out.push({ x: p.x, y: p.y, angle: headingAt(path, d, 0.35), dist: d, fade: fade });
    }
    return out;
  }

  var GHOST = { speed: 4, rest: 1.6, fade: 0.6 };

  // The preview ship sails from `from` to `to` at `speed` tiles/s, waits
  // `rest` seconds, and goes again. alpha fades it in and out at the ends.
  function ghost(path, t, opts) {
    opts = opts || {};
    var speed = opts.speed || GHOST.speed, rest = opts.rest === undefined ? GHOST.rest : opts.rest;
    var from = opts.from || 0, to = opts.to === undefined ? path.length : opts.to;
    var run = (to - from) / speed, cycle = run + rest;
    var k = ((t % cycle) + cycle) % cycle;
    if (k >= run) return { visible: false, dist: to, alpha: 0 };
    var d = from + k * speed;
    var p = mapApi.positionAt(path, d);
    var fadeT = opts.fade === undefined ? GHOST.fade : opts.fade;
    var alpha = Math.max(0, Math.min(1, k / fadeT, (run - k) / fadeT));
    return { visible: true, x: p.x, y: p.y, angle: headingAt(path, d, 0.3), dist: d, alpha: alpha };
  }

  function nextWave(state) {
    return state.waves && state.waves[state.waveIndex + 1];
  }

  // The ghost ship sails before the first wave of a battle only.
  function showGhost(state) {
    return !state.sandbox && state.phase === "build" && state.waveIndex === -1 && !!nextWave(state);
  }

  // Ship type the ghost should look like: the first ship of the next wave.
  function ghostType(state) {
    var w = nextWave(state);
    var g = w && w.groups && w.groups[0];
    return g ? g.type : "gunboat";
  }

  function hasRaider(wave) {
    return !!(wave && wave.groups && wave.groups.some(function (g) { return g.type === "raider"; }));
  }

  function raidersNext(state) {
    return !state.sandbox && state.phase === "build" && hasRaider(nextWave(state));
  }

  // The Raiders' shortcut shows while one is afloat, and between waves when
  // the next wave brings them.
  function showRaiderRoute(state) {
    return state.enemies.some(function (e) { return e.raider; }) || raidersNext(state);
  }

  // How bright the route's chevrons should be (0..1): clear before the first
  // wave and while a battery is being placed, softer between waves, faint
  // while ships are fighting (the battle is the thing to watch then).
  var LANE_LEVEL = { first: 0.42, placing: 0.32, between: 0.22, combat: 0.05, over: 0.08 };
  function laneLevel(state, placing) {
    if (state.phase === "won" || state.phase === "lost") return LANE_LEVEL.over;
    if (placing) return LANE_LEVEL.placing;
    if (state.phase === "wave" || state.enemies.length) return LANE_LEVEL.combat;
    if (!state.sandbox && state.waveIndex === -1) return LANE_LEVEL.first;
    return LANE_LEVEL.between;
  }

  // The signal fort guards the way out: just past the map's edge, so it never
  // takes a tile anyone could build on, on the bank beside the last of the
  // channel. With land on both sides it takes the far bank (smaller y), where
  // it cannot hide the line from the player. `angle` faces the channel.
  var FORT = { past: 0.84, aside: 1.08 };
  function fortSpot(map, ends) {
    var e = (ends || routeEnds(map, map.path)).exit, ux = Math.cos(e.angle), uy = Math.sin(e.angle);
    var spots = [1, -1].map(function (s) {
      var nx = -uy * s, ny = ux * s, x = e.x + ux * FORT.past + nx * FORT.aside, y = e.y + uy * FORT.past + ny * FORT.aside;
      var c = Math.max(0, Math.min(map.cols - 1, Math.floor(x))), r = Math.max(0, Math.min(map.rows - 1, Math.floor(y))); // the coast carries on past the edge
      return { x: x, y: y, angle: Math.atan2(-ny, -nx), land: mapApi.isLand(mapApi.tileAt(map, c, r)) };
    });
    spots.sort(function (a, b) { return (b.land - a.land) || (a.y - b.y); });
    return spots[0];
  }

  // `age` seconds after a ship slips past: how high the beacon burns and how
  // brightly the line flashes red (each 0..1).
  var ALARM = { rise: 0.35, hold: 5, fade: 1.5, flash: 2.4 };
  function alarm(age) {
    var end = ALARM.hold + ALARM.fade;
    if (!(age >= 0) || age >= end) return { beacon: 0, line: 0 };
    return {
      beacon: Math.min(1, age / ALARM.rise, (end - age) / ALARM.fade),
      line: age < ALARM.flash ? (0.5 + 0.5 * Math.cos(age / 0.6 * Math.PI * 2)) * (1 - age / ALARM.flash * 0.5) : 0
    };
  }

  var api = {
    ALARM: ALARM, alarm: alarm, fortSpot: fortSpot,
    LANE_LEVEL: LANE_LEVEL, laneLevel: laneLevel,
    GHOST: GHOST, routeEnds: routeEnds, marks: marks, ghost: ghost, headingAt: headingAt,
    showGhost: showGhost, ghostType: ghostType, raidersNext: raidersNext, showRaiderRoute: showRaiderRoute
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).route = api;
  if (typeof module !== "undefined") module.exports = api;
})();
