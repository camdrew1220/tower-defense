// map.js: battle maps, tiles, channel path and path geometry.
// Pure logic, no drawing. All positions are in tile units (1 = one tile).
(function () {
  "use strict";

  var COLS = 20;
  var ROWS = 12;

  // Tile codes used in map layouts.
  //   .  open sea (water, not buildable, not on the route)
  //   C  channel (water the enemy ships follow)
  //   s  sand (land)
  //   g  grass headland (land)
  //   r  rock (land, never buildable)
  var TILE = { SEA: ".", CHANNEL: "C", SAND: "s", GRASS: "g", ROCK: "r" };

  var BATTLES = {
    nile: {
      id: "nile",
      name: "The Nile",
      place: "Aboukir Bay",
      year: 1798,
      note: "Nelson's ships slipped inside the French line at anchor in Aboukir Bay.",
      // Ships enter from the west (top left), curve around the Aboukir
      // headland and leave to the east.
      layout: [
        "....................",
        "..................r.",
        "CCCCCC.....r........",
        "sss.sCsssss.....ss..",
        "ggs.sCsgggs...CCCCCC",
        "gggssCsgggggs.Csssss",
        "ggggsCsggrggs.Csgggg",
        "ggggsCssssssssCsgggg",
        "gggssCCCCCCCCCCsgggg",
        "gggs.........ssggggg",
        "ggggsss....ssggggggg",
        "gggggggsssgggggggggg"
      ],
      // Waypoints in tile coordinates (tile centres are at n + 0.5).
      // The first and last points lie just off the map edge.
      waypoints: [[-1, 2], [5, 2], [5, 8], [14, 8], [14, 4], [20, 4]]
    },

    copenhagen: {
      id: "copenhagen",
      name: "Copenhagen",
      place: "King's Deep",
      year: 1801,
      note: "Nelson put his telescope to his blind eye and fought on past the shoals of King's Deep.",
      unlockedBy: "nile",
      // A narrow channel that doglegs between the Middle Ground sandbanks
      // and the city shore. Enters from the west, leaves to the east.
      layout: [
        "sss...ssrs..........",
        "ss....ssss....sggs..",
        "CCCCC.........ssss..",
        "..ssCsssCCCCC....sss",
        "..ssCsgsCsrsCsss.sss",
        "..ssCsssCsssCsgsCCCC",
        "....CCCCC...CsgsCsss",
        ".....sss.sssCsssCsgg",
        "sssssssssss.CsssCsgg",
        "ggggggggggggCCCCCsgg",
        "gggggggggggsssssssss",
        "gggggggggggssggggggg"
      ],
      waypoints: [[-1, 2], [4, 2], [4, 6], [8, 6], [8, 3], [12, 3], [12, 9], [16, 9], [16, 5], [20, 5]]
    },

    trafalgar: {
      id: "trafalgar",
      name: "Trafalgar",
      place: "off Cape Trafalgar",
      year: 1805,
      note: "England expects that every man will do his duty: the signal flown before the great battle.",
      unlockedBy: "copenhagen",
      // Open sea: a long serpentine route from the north edge to the south
      // edge, past Cape Trafalgar (west and east) and scattered islets.
      layout: [
        "ggsC.....sgs........",
        "ggsCsrs.CCCCCC......",
        "ggsCsss.Csss.Csrs.ss",
        "ss.CCCCCC....Csss.sg",
        ".............CCCCCsg",
        "......CCCCCC.....Csg",
        "....ssCssrsCsggs.Csg",
        "....gsCssssCssss.Css",
        "....gsC....CCCCCCC..",
        "....ssCssssss..ss...",
        "..ssssCCCCCCCCCsg...",
        "..sggs.ssssss.Csg..."
      ],
      waypoints: [[3, -1], [3, 3], [8, 3], [8, 1], [13, 1], [13, 4], [17, 4], [17, 8], [11, 8], [11, 5], [6, 5], [6, 10], [14, 10], [14, 12]],
      // Raiders swing round the east side instead of cutting straight down the
      // middle: the open-sea shortcut was a third of the channel and let them
      // slip past even a strong line of Long-guns.
      raiderWaypoints: [[3, -1], [3, 4], [12, 4], [11, 5], [11, 8], [13, 8], [14, 12]]
    }
  };

  // Battles in campaign order; each unlocks the next when won.
  var BATTLE_ORDER = ["nile", "copenhagen", "trafalgar"];

  function isWater(code) { return code === TILE.SEA || code === TILE.CHANNEL; }
  function isLand(code) { return code === TILE.SAND || code === TILE.GRASS || code === TILE.ROCK; }

  function buildPath(waypoints) {
    var points = waypoints.map(function (p) { return { x: p[0] + 0.5, y: p[1] + 0.5 }; });
    var segments = [];
    var total = 0;
    for (var i = 0; i < points.length - 1; i++) {
      var a = points[i], b = points[i + 1];
      var len = Math.hypot(b.x - a.x, b.y - a.y);
      segments.push({ a: a, b: b, start: total, length: len, angle: Math.atan2(b.y - a.y, b.x - a.x) });
      total += len;
    }
    return { points: points, segments: segments, length: total };
  }

  // Position and heading at a distance along a path.
  function positionAt(path, dist) {
    var segs = path.segments;
    if (dist <= 0) { var s0 = segs[0]; return { x: s0.a.x + Math.cos(s0.angle) * dist, y: s0.a.y + Math.sin(s0.angle) * dist, angle: s0.angle }; }
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (dist <= s.start + s.length || i === segs.length - 1) {
        var t = Math.min(1, (dist - s.start) / s.length);
        return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t, angle: s.angle };
      }
    }
  }

  // Every tile the path passes through (orthogonal segments only).
  function pathTiles(waypoints) {
    var tiles = {};
    for (var i = 0; i < waypoints.length - 1; i++) {
      var a = waypoints[i], b = waypoints[i + 1];
      var dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]);
      var c = a[0], r = a[1];
      while (true) {
        if (c >= 0 && c < COLS && r >= 0 && r < ROWS) tiles[c + "," + r] = true;
        if (c === b[0] && r === b[1]) break;
        c += dx; r += dy;
      }
    }
    return tiles;
  }

  function createMap(battleId) {
    var def = BATTLES[battleId];
    if (!def) throw new Error("Unknown battle: " + battleId);
    var tiles = def.layout.map(function (row) { return row.split(""); });
    var map = {
      id: def.id, def: def, cols: COLS, rows: ROWS, tiles: tiles,
      path: buildPath(def.waypoints),
      buildable: []
    };
    // Raiders draw little water: they take a shortcut across open sea and
    // shallows. A battle may fix the route with raiderWaypoints; otherwise
    // the shortest water route from the channel's entry to its exit is used.
    map.raiderWaypoints = def.raiderWaypoints || findShortcut(map, def.waypoints);
    map.raiderPath = buildPath(map.raiderWaypoints);
    for (var r = 0; r < ROWS; r++) {
      map.buildable.push([]);
      for (var c = 0; c < COLS; c++) map.buildable[r].push(computeBuildable(map, c, r));
    }
    return map;
  }

  function tileAt(map, c, r) {
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return null;
    return map.tiles[r][c];
  }

  // True if any of the 8 neighbours is channel.
  function besideChannel(map, c, r) {
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if ((dr || dc) && tileAt(map, c + dc, r + dr) === TILE.CHANNEL) return true;
    }
    return false;
  }

  function computeBuildable(map, c, r) {
    var t = tileAt(map, c, r);
    return (t === TILE.SAND || t === TILE.GRASS) && besideChannel(map, c, r);
  }

  function isBuildable(map, c, r) {
    return !!(map.buildable[r] && map.buildable[r][c]);
  }

  // Off-map tiles count as open sea, so routes may start and end beyond the edge.
  function waterAt(map, c, r) {
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return true;
    return isWater(map.tiles[r][c]);
  }

  // True if a ship of half-width `clear` tiles can sail straight from tile
  // centre a to tile centre b over water only.
  function clearLine(map, a, b, clear) {
    var ax = a[0] + 0.5, ay = a[1] + 0.5, bx = b[0] + 0.5, by = b[1] + 0.5;
    var len = Math.hypot(bx - ax, by - ay);
    if (len === 0) return true;
    var px = -(by - ay) / len * clear, py = (bx - ax) / len * clear;
    var steps = Math.ceil(len / 0.1);
    for (var i = 0; i <= steps; i++) {
      var x = ax + (bx - ax) * i / steps, y = ay + (by - ay) * i / steps;
      if (!waterAt(map, Math.floor(x), Math.floor(y)) ||
          !waterAt(map, Math.floor(x + px), Math.floor(y + py)) ||
          !waterAt(map, Math.floor(x - px), Math.floor(y - py))) return false;
    }
    return true;
  }

  // Shortest water route (8 directions, no cutting land corners) from the
  // first waypoint to the last, then pulled tight into straight legs.
  function findShortcut(map, waypoints) {
    var start = waypoints[0], goal = waypoints[waypoints.length - 1];
    var minC = -1, minR = -1, w = map.cols + 2, h = map.rows + 2;
    var key = function (c, r) { return (r - minR) * w + (c - minC); };
    var inBox = function (c, r) { return c >= minC && r >= minR && c < minC + w && r < minR + h; };
    var dist = {}, prev = {}, open = [[start[0], start[1]]], done = {};
    dist[key(start[0], start[1])] = 0;
    var dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (open.length) {
      var bi = 0;
      for (var i = 1; i < open.length; i++) if (dist[key(open[i][0], open[i][1])] < dist[key(open[bi][0], open[bi][1])]) bi = i;
      var cur = open.splice(bi, 1)[0], ck = key(cur[0], cur[1]);
      if (done[ck]) continue;
      done[ck] = true;
      if (cur[0] === goal[0] && cur[1] === goal[1]) break;
      for (var d = 0; d < dirs.length; d++) {
        var nc = cur[0] + dirs[d][0], nr = cur[1] + dirs[d][1];
        if (!inBox(nc, nr) || !waterAt(map, nc, nr)) continue;
        if (dirs[d][0] && dirs[d][1] && (!waterAt(map, nc, cur[1]) || !waterAt(map, cur[0], nr))) continue;
        var nk = key(nc, nr), nd = dist[ck] + (dirs[d][0] && dirs[d][1] ? Math.SQRT2 : 1);
        if (dist[nk] === undefined || nd < dist[nk]) { dist[nk] = nd; prev[nk] = cur; open.push([nc, nr]); }
      }
    }
    if (!done[key(goal[0], goal[1])]) return waypoints.slice();
    var route = [[goal[0], goal[1]]];
    while (route[0][0] !== start[0] || route[0][1] !== start[1]) route.unshift(prev[key(route[0][0], route[0][1])]);
    // String-pull: from each kept point, jump to the furthest point in clear sight.
    var out = [route[0]], at = 0;
    while (at < route.length - 1) {
      var next = at + 1;
      for (var j = route.length - 1; j > at + 1; j--) if (clearLine(map, route[at], route[j], 0.3)) { next = j; break; }
      out.push(route[next]);
      at = next;
    }
    return out;
  }

  var api = {
    COLS: COLS, ROWS: ROWS, TILE: TILE, BATTLES: BATTLES, BATTLE_ORDER: BATTLE_ORDER,
    createMap: createMap, tileAt: tileAt, isBuildable: isBuildable, besideChannel: besideChannel,
    isWater: isWater, isLand: isLand, buildPath: buildPath, findShortcut: findShortcut, positionAt: positionAt, pathTiles: pathTiles
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).map = api;
  if (typeof module !== "undefined") module.exports = api;
})();
