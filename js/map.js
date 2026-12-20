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
    }
  };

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

  var api = {
    COLS: COLS, ROWS: ROWS, TILE: TILE, BATTLES: BATTLES,
    createMap: createMap, tileAt: tileAt, isBuildable: isBuildable, besideChannel: besideChannel,
    isWater: isWater, isLand: isLand, buildPath: buildPath, positionAt: positionAt, pathTiles: pathTiles
  };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).map = api;
  if (typeof module !== "undefined") module.exports = api;
})();
