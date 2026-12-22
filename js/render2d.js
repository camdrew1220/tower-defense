// render2d.js: the version 1 flat renderer, kept as the fallback when WebGL is missing (and for shop icons).
// Visual effects (smoke, splashes, sinking wrecks) live here, driven by state.events.
(function () {
  "use strict";
  var EE = window.EE;
  var TS = 48; // pixels per tile

  var COLORS = {
    sea: "#2f6f8f", seaDeep: "#245a78", channel: "#1f4d6b", foam: "rgba(255,255,255,0.55)",
    sand: "#e4cf9a", sandDark: "#cdb57c", grass: "#6f9a4a", grassDark: "#587d3a", grassLight: "#86b05a",
    rock: "#8a8478", rockDark: "#615c53",
    hull: "#6b4423", hullDark: "#3f2713", deck: "#a77b4f", sail: "#f4ecd6", sailShade: "#d9ceb0",
    ink: "#2b1d0e"
  };

  // Deterministic pseudo-random so the coastline looks the same every load.
  function hash(a, b, c) {
    var h = (a * 374761393 + b * 668265263 + (c || 0) * 2147483647) | 0;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function createRenderer(canvas, map) {
    var dpr = window.devicePixelRatio || 1;
    var w = map.cols * TS, h = map.rows * TS;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var r = {
      canvas: canvas, ctx: ctx, map: map, width: w, height: h, dpr: dpr,
      land: buildLandLayer(map, dpr), waves: buildWaveGlyphs(map),
      effects: [], wrecks: [], texts: [], shipAngles: {}, alarmAge: Infinity // seconds since a ship last got past
    };
    return r;
  }

  // ---------- static terrain ----------

  function isLandAt(map, c, r) { return EE.map.isLand(EE.map.tileAt(map, c, r)); }

  function buildLandLayer(map, dpr) {
    var cv = document.createElement("canvas");
    cv.width = map.cols * TS * dpr; cv.height = map.rows * TS * dpr;
    var g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    var c, r, t;

    // Off-map neighbours copy the nearest edge tile, so land runs off the edge cleanly.
    var clampC = function (c) { return Math.max(0, Math.min(map.cols - 1, c)); };
    var clampR = function (r) { return Math.max(0, Math.min(map.rows - 1, r)); };
    var landPred = function (c, r) { return isLandAt(map, clampC(c), clampR(r)); };
    var grassPred = function (c, r) { return EE.map.tileAt(map, clampC(c), clampR(r)) === "g"; };
    // Shallows, foam line and beach, each a merged shape grown out from the land.
    fillMerged(g, map, landPred, 10, 18, "rgba(120, 190, 200, 0.35)");
    fillMerged(g, map, landPred, 4, 12, COLORS.foam);
    fillMerged(g, map, landPred, 1, 10, COLORS.sand);
    // Sand speckles.
    for (r = 0; r < map.rows; r++) for (c = 0; c < map.cols; c++) {
      if (!isLandAt(map, c, r)) continue;
      for (var i = 0; i < 7; i++) {
        g.fillStyle = hash(c, r, i) > 0.5 ? COLORS.sandDark : "#efdfb4";
        g.fillRect(c * TS + hash(c, r, i + 10) * TS, r * TS + hash(c, r, i + 20) * TS, 2, 2);
      }
    }
    // Grass headlands, inset from the beach.
    fillMerged(g, map, grassPred, -6, 10, COLORS.grass);
    // Grass tufts and bushes.
    for (r = 0; r < map.rows; r++) for (c = 0; c < map.cols; c++) {
      if (EE.map.tileAt(map, c, r) !== "g") continue;
      for (i = 0; i < 5; i++) {
        var x = c * TS + 8 + hash(c, r, i + 30) * (TS - 16), y = r * TS + 8 + hash(c, r, i + 40) * (TS - 16);
        g.fillStyle = hash(c, r, i + 50) > 0.5 ? COLORS.grassDark : COLORS.grassLight;
        g.beginPath(); g.arc(x, y, 2 + hash(c, r, i + 60) * 3, 0, Math.PI * 2); g.fill();
      }
      if (hash(c, r, 99) > 0.8) { // an occasional tree, seen from above
        var tx = c * TS + TS / 2 + (hash(c, r, 98) - 0.5) * 16, ty = r * TS + TS / 2 + (hash(c, r, 97) - 0.5) * 16;
        g.fillStyle = "rgba(0,0,0,0.18)"; g.beginPath(); g.arc(tx + 3, ty + 3, 8, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#4b6e2e"; g.beginPath(); g.arc(tx, ty, 8, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#5f8a3a"; g.beginPath(); g.arc(tx - 2, ty - 2, 4.5, 0, Math.PI * 2); g.fill();
      }
    }
    // Rocks.
    for (r = 0; r < map.rows; r++) for (c = 0; c < map.cols; c++) {
      if (EE.map.tileAt(map, c, r) !== "r") continue;
      for (i = 0; i < 4; i++) {
        var rx = c * TS + 12 + hash(c, r, i + 70) * (TS - 24), ry = r * TS + 12 + hash(c, r, i + 80) * (TS - 24);
        var rad = 5 + hash(c, r, i + 90) * 7;
        g.fillStyle = COLORS.rockDark; g.beginPath(); g.arc(rx + 1.5, ry + 1.5, rad, 0, Math.PI * 2); g.fill();
        g.fillStyle = COLORS.rock; g.beginPath(); g.arc(rx, ry, rad, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(255,255,255,0.18)"; g.beginPath(); g.arc(rx - rad / 3, ry - rad / 3, rad / 3, 0, Math.PI * 2); g.fill();
      }
    }
    return cv;
  }

  // Fills every tile matching pred, grown by pad pixels (negative shrinks),
  // joined to its neighbours so the outline reads as one smooth coast.
  function fillMerged(g, map, pred, pad, rad, color) {
    g.fillStyle = color;
    for (var r = 0; r < map.rows; r++) for (var c = 0; c < map.cols; c++) {
      if (!pred(c, r)) continue;
      var x = c * TS, y = r * TS;
      roundRect(g, x - pad, y - pad, TS + pad * 2, TS + pad * 2, rad); g.fill();
      if (pred(c + 1, r)) g.fillRect(x + TS / 2, y - pad, TS, TS + pad * 2);
      if (pred(c, r + 1)) g.fillRect(x - pad, y + TS / 2, TS + pad * 2, TS);
      if (pred(c + 1, r) && pred(c, r + 1) && pred(c + 1, r + 1)) g.fillRect(x + TS / 2, y + TS / 2, TS, TS);
    }
  }

  function buildWaveGlyphs(map) {
    var list = [];
    for (var i = 0; i < 140; i++) {
      list.push({ x: hash(i, 1) * map.cols * TS, y: hash(i, 2) * map.rows * TS, phase: hash(i, 3) * Math.PI * 2, len: 8 + hash(i, 4) * 10 });
    }
    return list;
  }

  function roundRect(g, x, y, w, h, rad) {
    rad = Math.min(rad, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
  }

  // ---------- water ----------

  function drawWater(g, rd, time) {
    var grad = g.createLinearGradient(0, 0, 0, rd.height);
    grad.addColorStop(0, COLORS.seaDeep); grad.addColorStop(1, COLORS.sea);
    g.fillStyle = grad;
    g.fillRect(0, 0, rd.width, rd.height);

    // The channel: a deeper lane with rounded bends.
    var pts = rd.map.path.points;
    g.save();
    g.lineJoin = "round"; g.lineCap = "round";
    g.strokeStyle = "rgba(20, 60, 90, 0.55)"; g.lineWidth = TS * 1.05;
    tracePath(g, pts); g.stroke();
    g.strokeStyle = "rgba(255,255,255,0.08)"; g.lineWidth = 2; g.setLineDash([6, 10]);
    g.lineDashOffset = -time * 12;
    tracePath(g, pts); g.stroke();
    g.restore();

    // Gentle moving wavelets.
    g.strokeStyle = "rgba(255,255,255,0.22)"; g.lineWidth = 1.5;
    rd.waves.forEach(function (wv) {
      var drift = Math.sin(time * 0.6 + wv.phase) * 6;
      var a = 0.5 + 0.5 * Math.sin(time * 1.3 + wv.phase);
      g.globalAlpha = a;
      g.beginPath();
      var x = wv.x + drift, y = wv.y;
      g.moveTo(x, y);
      g.quadraticCurveTo(x + wv.len / 2, y - 4, x + wv.len, y);
      g.stroke();
    });
    g.globalAlpha = 1;
  }

  function tracePath(g, pts) {
    g.beginPath();
    g.moveTo(pts[0].x * TS, pts[0].y * TS);
    for (var i = 1; i < pts.length; i++) g.lineTo(pts[i].x * TS, pts[i].y * TS);
  }

  // ---------- the enemy's route (logic in route.js) ----------

  function drawChevrons(g, path, ends, time, rgb, level, trail) {
    var marks = EE.route.marks(path, { spacing: 0.7, from: ends.enter, to: ends.leave, offset: time * 0.55, fadeLen: 0.9 });
    var w = TS * 0.13;
    marks.forEach(function (m) {
      var a = level * m.fade;
      if (trail !== null) {
        var behind = trail - m.dist;
        if (behind > -0.4 && behind < 4) a += (behind < 0 ? (behind + 0.4) / 0.4 : 1 - behind / 4) * 0.6 * m.fade;
      }
      if (a <= 0.01) return;
      g.save();
      g.translate(m.x * TS, m.y * TS); g.rotate(m.angle);
      g.strokeStyle = "rgba(" + rgb + "," + Math.min(0.9, a).toFixed(3) + ")";
      g.lineWidth = 2.5; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(-w, -w * 1.2); g.lineTo(w * 0.6, 0); g.lineTo(-w, w * 1.2); g.stroke();
      g.restore();
    });
  }

  function drawGhost2d(g, type, path, ends, time, delay, tint) {
    var gp = EE.route.ghost(path, time - delay, { from: ends.enter, to: ends.leave });
    if (!gp.visible) return null;
    g.save();
    g.globalAlpha = 0.45 * gp.alpha;
    drawShip(g, type, gp.x * TS, gp.y * TS, gp.angle, time, 7);
    if (tint) {
      g.globalAlpha = 0.35 * gp.alpha; g.fillStyle = tint;
      g.beginPath(); g.arc(gp.x * TS, gp.y * TS, TS * 0.35, 0, Math.PI * 2); g.fill();
    }
    g.restore();
    return gp.dist;
  }

  function drawEntryBuoy(g, p, time) {
    var a = p.angle, x = (p.x + Math.cos(a) * 0.25 + Math.sin(a) * 0.42) * TS, y = (p.y + Math.sin(a) * 0.25 - Math.cos(a) * 0.42) * TS;
    g.save();
    g.translate(x, y + Math.sin(time * 1.7) * 1.2);
    g.fillStyle = "#b0302a"; g.strokeStyle = "#3a2a1e"; g.lineWidth = 1;
    g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = "#ece4d0"; g.beginPath(); g.arc(0, 0, 2.2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#3a2a1e"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -16); g.stroke();
    var wv = Math.sin(time * 5) * 1.2;
    ["#1d3f8f", "#f4f1e8", "#c8282c"].forEach(function (col, i) {
      g.fillStyle = col; g.fillRect(1 + i * 4, -16 + (i ? wv * i * 0.4 : 0), 4, 8);
    });
    g.restore();
  }

  // The line enemy ships must not cross: two red and white buoys flying the
  // Union flag, a chain between them. A ship getting past flashes the line red
  // and lights a beacon on each buoy. (The 3D view's fort stands past the edge
  // of this map, so the buoys carry its flag and fire here.)
  function drawLine(g, rd, p, time) {
    var half = TS * 0.46, al = EE.route.alarm(rd.alarmAge), i, s;
    g.save();
    g.translate(p.x * TS, p.y * TS); g.rotate(p.angle);
    if (al.line > 0) { g.globalAlpha = al.line * 0.7; g.fillStyle = "#ff3a24"; g.fillRect(-7, -half, 14, half * 2); g.globalAlpha = 1; }
    for (i = 0; i <= 10; i++) {
      var yy = -half + i * half / 5, sag = Math.sin(i / 10 * Math.PI) * 3 + Math.sin(time * 2 + i) * 0.4;
      g.strokeStyle = "#1c1e22"; g.lineWidth = 3.4; g.beginPath(); g.ellipse(-sag, yy, i % 2 ? 1 : 2.2, 3, 0, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = "#a9adb4"; g.lineWidth = 1.5; g.stroke();
    }
    g.restore();
    for (s = -1; s <= 1; s += 2) {
      g.save();
      g.translate((p.x - Math.sin(p.angle) * s * 0.46) * TS, (p.y + Math.cos(p.angle) * s * 0.46) * TS + Math.sin(time * 1.6 + s) * 1.2);
      g.strokeStyle = "#3a2a1e"; g.lineWidth = 1;
      ["#c22f26", "#f4eedd", "#c22f26"].forEach(function (col, k) { g.fillStyle = col; g.beginPath(); g.arc(0, 0, 9 - k * 3, 0, Math.PI * 2); g.fill(); if (!k) g.stroke(); });
      g.lineWidth = 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -25); g.stroke();
      // flown inwards from the edge, so it is never cut off
      g.translate(-19, -26 + Math.sin(time * 4 + s) * 0.8);
      g.fillStyle = "#1f3a7a"; g.fillRect(0, 0, 18, 12);
      g.strokeStyle = "#fff"; g.lineWidth = 2.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(18, 12); g.moveTo(18, 0); g.lineTo(0, 12); g.stroke();
      g.fillStyle = "#fff"; g.fillRect(6.5, 0, 5, 12); g.fillRect(0, 3.5, 18, 5);
      g.fillStyle = "#c8102e"; g.fillRect(7.7, 0, 2.6, 12); g.fillRect(0, 4.7, 18, 2.6);
      g.translate(19, 26);
      if (al.beacon > 0) {
        var r = (13 + Math.sin(time * 19 + s) * 2) * al.beacon, gr = g.createRadialGradient(0, -2, 0, 0, -2, r * 1.6);
        gr.addColorStop(0, "rgba(255,240,180,0.95)"); gr.addColorStop(0.35, "rgba(255,150,40,0.8)"); gr.addColorStop(1, "rgba(200,40,0,0)");
        g.fillStyle = gr; g.beginPath(); g.arc(0, -2, r * 1.6, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }
  }

  function drawRoute(g, rd, state, time) {
    var R = EE.route;
    if (!R) return;
    var map = state.map;
    var rr = rd.route;
    if (!rr || rr.map !== map) {
      rr = rd.route = { map: map, main: R.routeEnds(map, map.path), raider: map.raiderPath ? R.routeEnds(map, map.raiderPath) : null };
    }
    var trail = R.showGhost(state) ? drawGhost2d(g, R.ghostType(state), map.path, rr.main, time, 0, null) : null;
    drawChevrons(g, map.path, rr.main, time, "255,240,200", Math.max(0.08, R.laneLevel(state, false) * 1.3), trail);
    if (rr.raider && R.showRaiderRoute(state)) {
      var rTrail = R.raidersNext(state) ? drawGhost2d(g, "raider", map.raiderPath, rr.raider, time, 1.2, "#ff5a3c") : null;
      drawChevrons(g, map.raiderPath, rr.raider, time, "255,90,60", 0.5, rTrail);
    }
    drawEntryBuoy(g, rr.main.entry, time);
    drawLine(g, rd, rr.main.exit, time);
  }

  // ---------- ships ----------

  function smoothAngle(rd, enemy, dt) {
    var a = rd.shipAngles[enemy.id];
    if (a === undefined) a = enemy.angle;
    var diff = Math.atan2(Math.sin(enemy.angle - a), Math.cos(enemy.angle - a));
    a += diff * Math.min(1, dt * 6);
    rd.shipAngles[enemy.id] = a;
    return a;
  }

  // Gunboat seen from above, bow pointing along +x. len is hull length in px.
  function drawGunboat(g, len, time, seed) {
    var beam = len * 0.36;
    // wake
    g.strokeStyle = "rgba(255,255,255,0.35)"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-len * 0.5, -beam * 0.3); g.lineTo(-len * 1.0, -beam * 0.9);
    g.moveTo(-len * 0.5, beam * 0.3); g.lineTo(-len * 1.0, beam * 0.9); g.stroke();
    // hull
    g.fillStyle = COLORS.hull; g.strokeStyle = COLORS.hullDark; g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(len * 0.5, 0);
    g.quadraticCurveTo(len * 0.25, -beam / 2, -len * 0.2, -beam / 2);
    g.lineTo(-len * 0.5, -beam * 0.4);
    g.lineTo(-len * 0.5, beam * 0.4);
    g.lineTo(-len * 0.2, beam / 2);
    g.quadraticCurveTo(len * 0.25, beam / 2, len * 0.5, 0);
    g.closePath(); g.fill(); g.stroke();
    // deck
    g.fillStyle = COLORS.deck;
    g.beginPath();
    g.moveTo(len * 0.36, 0);
    g.quadraticCurveTo(len * 0.2, -beam * 0.33, -len * 0.2, -beam * 0.33);
    g.lineTo(-len * 0.42, -beam * 0.28); g.lineTo(-len * 0.42, beam * 0.28);
    g.lineTo(-len * 0.2, beam * 0.33);
    g.quadraticCurveTo(len * 0.2, beam * 0.33, len * 0.36, 0);
    g.fill();
    // bow gun
    g.fillStyle = "#222"; g.fillRect(len * 0.18, -1.5, len * 0.2, 3);
    // single mast and its square sail, filling with the wind
    var fill = 2 + Math.sin(time * 2.2 + seed) * 1.2;
    g.fillStyle = COLORS.sail; g.strokeStyle = COLORS.sailShade; g.lineWidth = 1;
    g.beginPath();
    g.moveTo(2, -beam * 0.9);
    g.quadraticCurveTo(fill * 2.5 + 4, 0, 2, beam * 0.9);
    g.lineTo(-5, beam * 0.9);
    g.quadraticCurveTo(fill * 2.5 - 3, 0, -5, -beam * 0.9);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = COLORS.hullDark; g.beginPath(); g.arc(-1.5, 0, 1.8, 0, Math.PI * 2); g.fill();
    // little tricolour at the stern
    var fx = -len * 0.5, wave = Math.sin(time * 6 + seed) * 1.5;
    g.fillStyle = "#24408e"; g.fillRect(fx - 4, -4 + wave * 0.3, 3, 7);
    g.fillStyle = "#f4f4f4"; g.fillRect(fx - 7, -4 + wave * 0.6, 3, 7);
    g.fillStyle = "#c8282d"; g.fillRect(fx - 10, -4 + wave, 3, 7);
  }

  // ---- shared pieces for ship drawings (bow along +x, len in px) ----

  function drawWake(g, len, beam, strength) {
    g.strokeStyle = "rgba(255,255,255," + (0.35 * (strength || 1)) + ")"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-len * 0.5, -beam * 0.3); g.lineTo(-len * 1.0, -beam * 0.9);
    g.moveTo(-len * 0.5, beam * 0.3); g.lineTo(-len * 1.0, beam * 0.9); g.stroke();
  }

  // Hull outline: rounded bow, square transom. bluff > 0.25 gives a fuller bow.
  function hullPath(g, len, beam, bluff) {
    var b = bluff || 0.25;
    g.beginPath();
    g.moveTo(len * 0.5, 0);
    g.quadraticCurveTo(len * b, -beam / 2, -len * 0.2, -beam / 2);
    g.lineTo(-len * 0.5, -beam * 0.4);
    g.lineTo(-len * 0.5, beam * 0.4);
    g.lineTo(-len * 0.2, beam / 2);
    g.quadraticCurveTo(len * b, beam / 2, len * 0.5, 0);
    g.closePath();
  }

  function drawHull(g, len, beam, color, dark, deck, bluff) {
    g.fillStyle = color; g.strokeStyle = dark; g.lineWidth = 1.5;
    hullPath(g, len, beam, bluff); g.fill(); g.stroke();
    g.fillStyle = deck;
    g.save(); g.scale(0.82, 0.68); hullPath(g, len, beam, bluff); g.restore(); g.fill();
  }

  // A square sail on a yard across the ship at x; it bellies forward as it fills.
  function squareSail(g, x, half, depth, time, seed) {
    var fill = depth * (0.75 + Math.sin(time * 2.2 + seed) * 0.25);
    g.fillStyle = COLORS.sail; g.strokeStyle = COLORS.sailShade; g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + 1, -half);
    g.quadraticCurveTo(x + fill * 2 + 1, 0, x + 1, half);
    g.lineTo(x - 2.5, half * 0.92);
    g.quadraticCurveTo(x + fill * 2 - 3, 0, x - 2.5, -half * 0.92);
    g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = "#5a3b1c"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(x, -half - 1); g.lineTo(x, half + 1); g.stroke(); // yard
    g.fillStyle = COLORS.hullDark; g.beginPath(); g.arc(x - 1, 0, 1.6, 0, Math.PI * 2); g.fill(); // mast
  }

  // A fore-and-aft sail: from the tack at x out along its boom (or lateen yard),
  // swung `swing` radians off the stern, bellied out to leeward by the wind.
  function foreAftSail(g, x, length, swing, time, seed, lateen, sail, shade) {
    var tx = lateen ? x + length * 0.3 : x;
    var ex = x - Math.cos(swing) * length, ey = Math.sin(swing) * length;
    var bx = ex - tx, by = ey, bl = Math.hypot(bx, by);
    var belly = length * (0.42 + Math.sin(time * 2 + seed) * 0.06);
    var nx = -by / bl, ny = bx / bl;
    if (ny * ey < 0) { nx = -nx; ny = -ny; } // belly to leeward, away from the hull's centreline side it swung to
    g.fillStyle = sail || COLORS.sail; g.strokeStyle = shade || COLORS.sailShade; g.lineWidth = 1;
    g.beginPath();
    g.moveTo(tx, 0);
    g.quadraticCurveTo((tx + ex) / 2 + nx * belly, ey / 2 + ny * belly, ex, ey);
    g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = "#5a3b1c"; g.lineWidth = 1.4; // boom or lateen yard
    g.beginPath(); g.moveTo(tx, 0); g.lineTo(ex, ey); g.stroke();
    g.fillStyle = COLORS.hullDark; g.beginPath(); g.arc(x, 0, 1.6, 0, Math.PI * 2); g.fill();
  }

  // Rows of gun ports along both sides.
  function gunPorts(g, len, beam, rows, color) {
    g.fillStyle = color;
    for (var r = 0; r < rows; r++) {
      var inset = beam * (0.5 - 0.12 - r * 0.1);
      for (var x = -len * 0.38; x < len * 0.3; x += 5) {
        g.fillRect(x, -inset - 1, 2.4, 2); g.fillRect(x, inset - 1, 2.4, 2);
      }
    }
  }

  function sternFlag(g, len, time, seed, scale) {
    var k = scale || 1, fx = -len * 0.5, wave = Math.sin(time * 6 + seed) * 1.5;
    g.fillStyle = "#24408e"; g.fillRect(fx - 4 * k, -4 * k + wave * 0.3, 3 * k, 7 * k);
    g.fillStyle = "#f4f4f4"; g.fillRect(fx - 7 * k, -4 * k + wave * 0.6, 3 * k, 7 * k);
    g.fillStyle = "#c8282d"; g.fillRect(fx - 10 * k, -4 * k + wave, 3 * k, 7 * k);
  }

  // Cutter: slim and quick, one tall mast with a big boom sail and a long bowsprit.
  function drawCutter(g, len, time, seed) {
    var beam = len * 0.3;
    drawWake(g, len * 1.2, beam, 1.4);
    g.strokeStyle = "#5a3b1c"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(len * 0.45, 0); g.lineTo(len * 0.8, 0); g.stroke(); // bowsprit
    drawHull(g, len, beam, "#2f5d50", "#1c3a32", "#8f6c45", 0.3);
    g.strokeStyle = "#e7dcae"; g.lineWidth = 1; // pale strake
    g.save(); g.scale(0.92, 0.9); hullPath(g, len, beam, 0.3); g.restore(); g.stroke();
    // jib, a small triangle out to the bowsprit
    g.fillStyle = COLORS.sail; g.strokeStyle = COLORS.sailShade;
    var j = Math.sin(time * 2 + seed);
    g.beginPath(); g.moveTo(len * 0.78, 0); g.lineTo(len * 0.12, beam * 0.15); g.lineTo(len * 0.12, beam * 0.75 + j); g.closePath(); g.fill(); g.stroke();
    foreAftSail(g, len * 0.1, len * 0.7, 0.32 + j * 0.04, time, seed, false);
    sternFlag(g, len, time, seed, 0.8);
  }

  // Ship of the line: long and heavy, two gun decks, three masts of square sail.
  function drawLiner(g, len, time, seed) {
    var beam = len * 0.3;
    drawWake(g, len, beam, 0.8);
    g.strokeStyle = "#5a3b1c"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(len * 0.45, 0); g.lineTo(len * 0.66, 0); g.stroke();
    drawHull(g, len, beam, "#3a2a1c", "#1d140c", "#a77b4f", 0.32);
    g.strokeStyle = "#b8862e"; g.lineWidth = 1.5; // ochre band
    g.save(); g.scale(0.95, 0.9); hullPath(g, len, beam, 0.32); g.restore(); g.stroke();
    gunPorts(g, len, beam, 1, "#1a1008");
    g.fillStyle = "#8d6440"; g.fillRect(-len * 0.46, -beam * 0.3, len * 0.18, beam * 0.6); // quarterdeck
    squareSail(g, len * 0.24, beam * 0.95, 5, time, seed);
    squareSail(g, 0, beam * 1.05, 6, time, seed + 1);
    squareSail(g, -len * 0.24, beam * 0.85, 4.5, time, seed + 2);
    sternFlag(g, len, time, seed, 1.1);
  }

  // Longboat: a small open boat pulled by oars.
  function drawLongboat(g, len, time, seed) {
    var beam = len * 0.42;
    g.strokeStyle = "rgba(255,255,255,0.3)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-len * 0.5, 0); g.lineTo(-len * 1.1, 0); g.stroke();
    var stroke = Math.sin(time * 5 + seed); // oars sweep together
    g.strokeStyle = "#cdb07a"; g.lineWidth = 1.2;
    for (var i = -1; i <= 1; i++) {
      var ox = i * len * 0.22, sweep = stroke * len * 0.18;
      g.beginPath(); g.moveTo(ox, -beam * 0.4); g.lineTo(ox - sweep, -beam * 1.35);
      g.moveTo(ox, beam * 0.4); g.lineTo(ox - sweep, beam * 1.35); g.stroke();
    }
    g.fillStyle = "#9a6a3c"; g.strokeStyle = "#4e3219"; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(0, 0, len * 0.5, beam / 2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = "#c9a06a";
    g.beginPath(); g.ellipse(0, 0, len * 0.38, beam * 0.32, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#24408e"; // sailors' caps
    for (i = -1; i <= 1; i++) { g.beginPath(); g.arc(i * len * 0.22, 0, 1.6, 0, Math.PI * 2); g.fill(); }
  }

  // Raider: a low black shallow-draft xebec with two raked lateen sails.
  function drawRaider(g, len, time, seed) {
    var beam = len * 0.28;
    drawWake(g, len, beam, 1.2);
    g.strokeStyle = "#2a1a10"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(len * 0.45, 0); g.lineTo(len * 0.72, 0); g.stroke();
    drawHull(g, len, beam, "#1e1e22", "#000", "#7d6a52", 0.18);
    g.strokeStyle = "#a8332b"; g.lineWidth = 1.2; // red rail
    g.save(); g.scale(0.92, 0.88); hullPath(g, len, beam, 0.18); g.restore(); g.stroke();
    var sw = Math.sin(time * 1.8 + seed) * 0.05;
    // Rust-red lateen sails, so a Raider never reads as a white-sailed Cutter.
    foreAftSail(g, len * 0.26, len * 0.5, 0.55 + sw, time, seed, true, "#9b3324", "#5e1a12");
    foreAftSail(g, -len * 0.12, len * 0.45, 0.6 + sw, time, seed + 1, true, "#9b3324", "#5e1a12");
    // a long black pennant
    var w = Math.sin(time * 7 + seed) * 2;
    g.fillStyle = "#111";
    g.beginPath(); g.moveTo(-len * 0.5, -3); g.lineTo(-len * 0.5 - 14, w); g.lineTo(-len * 0.5, 3); g.closePath(); g.fill();
  }

  // Flagship: a huge three-decker with gilded trim, stacked sails and a great ensign.
  function drawFlagship(g, len, time, seed) {
    var beam = len * 0.3;
    drawWake(g, len, beam, 0.9);
    g.strokeStyle = "#5a3b1c"; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(len * 0.45, 0); g.lineTo(len * 0.68, 0); g.stroke();
    drawHull(g, len, beam, "#4a1d1a", "#1e0a08", "#b08454", 0.34);
    g.strokeStyle = "#e0b74a"; g.lineWidth = 2; // gilded band
    g.save(); g.scale(0.96, 0.92); hullPath(g, len, beam, 0.34); g.restore(); g.stroke();
    gunPorts(g, len, beam, 2, "#160806");
    g.fillStyle = "#8d6440"; g.fillRect(-len * 0.47, -beam * 0.32, len * 0.22, beam * 0.64);
    g.strokeStyle = "#e0b74a"; g.lineWidth = 1; g.strokeRect(-len * 0.47, -beam * 0.32, len * 0.22, beam * 0.64);
    // stern lanterns
    var glow = 0.6 + Math.sin(time * 3 + seed) * 0.3;
    g.fillStyle = "rgba(255,210,110," + glow + ")";
    [-beam * 0.25, 0, beam * 0.25].forEach(function (y) { g.beginPath(); g.arc(-len * 0.49, y, 2, 0, Math.PI * 2); g.fill(); });
    // three masts, each with a course and a smaller topsail above it
    [[len * 0.26, 1.0], [0, 1.15], [-len * 0.24, 0.9]].forEach(function (m, i) {
      squareSail(g, m[0], beam * m[1], 7, time, seed + i);
      squareSail(g, m[0] + 7, beam * m[1] * 0.72, 4.5, time, seed + i + 0.5);
    });
    // masthead pennant and great ensign
    var w = Math.sin(time * 6 + seed);
    g.fillStyle = "#c8282d";
    g.beginPath(); g.moveTo(-1, -1); g.lineTo(-16, w * 3); g.lineTo(-1, 1.5); g.closePath(); g.fill();
    sternFlag(g, len, time, seed, 1.7);
  }

  var SHIP_DRAWERS = {
    gunboat: drawGunboat, cutter: drawCutter, liner: drawLiner,
    longboat: drawLongboat, raider: drawRaider, flagship: drawFlagship
  };

  function drawShip(g, type, x, y, angle, time, seed, extra) {
    var def = EE.enemies.ENEMY_TYPES[type];
    var len = def.size * TS;
    g.save();
    g.translate(x, y);
    g.rotate(angle + Math.sin(time * 1.7 + seed) * 0.04);
    var rock = 1 + Math.sin(time * 2.1 + seed) * 0.05;
    g.scale(1, rock * (extra && extra.squash !== undefined ? extra.squash : 1));
    (SHIP_DRAWERS[type] || drawGunboat)(g, len, time, seed);
    g.restore();
  }

  function drawHealthBar(g, e) {
    if (e.hp >= e.maxHp && !e.boss) return;
    var size = EE.enemies.ENEMY_TYPES[e.type].size;
    var w = e.boss ? 64 : Math.max(16, Math.min(40, size * 34)), x = e.x * TS - w / 2, y = e.y * TS - 10 - size * TS * 0.42;
    g.fillStyle = "rgba(43,29,14,0.75)"; g.fillRect(x - 1, y - 1, w + 2, 6);
    g.fillStyle = "#b8322a"; g.fillRect(x, y, w, 4);
    g.fillStyle = "#e8c547"; g.fillRect(x, y, w * e.hp / e.maxHp, 4);
  }

  // ---------- batteries ----------

  function drawMarines(g, tower, time, ghost) {
    var x = tower.x * TS, y = tower.y * TS;
    g.save();
    g.translate(x, y);
    if (ghost) g.globalAlpha = 0.6;
    // earthwork and sandbags
    g.fillStyle = "rgba(0,0,0,0.2)"; g.beginPath(); g.arc(2, 3, 19, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#9c7a4a"; g.beginPath(); g.arc(0, 0, 19, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#c9a66b";
    for (var i = 0; i < 10; i++) {
      var a = i / 10 * Math.PI * 2;
      g.beginPath(); g.ellipse(Math.cos(a) * 15, Math.sin(a) * 15, 5, 3.5, a + Math.PI / 2, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = "#b39462"; g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.fill();
    // three marines in red coats, facing the target
    g.rotate(tower.angle);
    [[-3, -6], [3, 0], [-3, 6]].forEach(function (p) {
      g.fillStyle = "#222"; g.fillRect(p[0] + 2, p[1] - 0.8, 9, 1.6); // musket
      g.fillStyle = "#c0262d"; g.beginPath(); g.arc(p[0], p[1], 3.6, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#f2f2f2"; g.lineWidth = 0.9;
      g.beginPath(); g.moveTo(p[0] - 2.5, p[1] - 2.5); g.lineTo(p[0] + 2.5, p[1] + 2.5);
      g.moveTo(p[0] - 2.5, p[1] + 2.5); g.lineTo(p[0] + 2.5, p[1] - 2.5); g.stroke();
      g.fillStyle = "#1a1a1a"; g.beginPath(); g.arc(p[0], p[1], 1.6, 0, Math.PI * 2); g.fill();
    });
    g.restore();
    // a small flag on a pole, fluttering
    g.save();
    g.translate(x - 13, y - 13);
    g.fillStyle = "#3b2a17"; g.beginPath(); g.arc(0, 0, 1.8, 0, Math.PI * 2); g.fill();
    var fl = Math.sin(time * 5 + tower.id) * 1.2;
    g.fillStyle = "#1f3a7a"; g.beginPath(); g.moveTo(0, -1); g.lineTo(-11, -5 + fl); g.lineTo(-11, 3 + fl); g.lineTo(0, 1); g.closePath(); g.fill();
    g.strokeStyle = "#f2f2f2"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(-11, -1 + fl); g.stroke();
    g.strokeStyle = "#c0262d"; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(-11, -1 + fl); g.stroke();
    g.restore();
  }

  // Round earthwork with a shadow, shared by the cannon batteries.
  function drawEarthwork(g, radius, fill, rim) {
    g.fillStyle = "rgba(0,0,0,0.2)"; g.beginPath(); g.arc(2, 3, radius, 0, Math.PI * 2); g.fill();
    g.fillStyle = rim; g.beginPath(); g.arc(0, 0, radius, 0, Math.PI * 2); g.fill();
    g.fillStyle = fill; g.beginPath(); g.arc(0, 0, radius - 5, 0, Math.PI * 2); g.fill();
  }

  // A cannon barrel seen from above, pointing along +x from the origin.
  function drawBarrel(g, len, back, front, color) {
    g.fillStyle = color || "#2a2a2a";
    g.beginPath();
    g.moveTo(-len * 0.25, -back); g.lineTo(len, -front); g.lineTo(len, front); g.lineTo(-len * 0.25, back);
    g.closePath(); g.fill();
    g.fillStyle = "#111"; g.fillRect(len - 2, -front - 0.8, 2.5, front * 2 + 1.6);
  }

  function drawCarronade(g, tower, time, ghost) {
    g.save(); g.translate(tower.x * TS, tower.y * TS);
    if (ghost) g.globalAlpha = 0.6;
    drawEarthwork(g, 19, "#a98b5c", "#7d6544");
    // gabions (wicker baskets) around the rim
    g.fillStyle = "#6e5532";
    for (var i = 0; i < 8; i++) {
      var a = i / 8 * Math.PI * 2 + 0.2;
      g.beginPath(); g.arc(Math.cos(a) * 15.5, Math.sin(a) * 15.5, 3.2, 0, Math.PI * 2); g.fill();
    }
    g.rotate(tower.angle);
    // sliding carriage and a short, fat carronade
    g.fillStyle = "#5a3c1e"; g.fillRect(-8, -6, 14, 12);
    drawBarrel(g, 12, 6, 5, "#262626");
    g.fillStyle = "#3c3c3c"; g.beginPath(); g.arc(-3, 0, 6.5, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  function drawChainshot(g, tower, time, ghost) {
    g.save(); g.translate(tower.x * TS, tower.y * TS);
    if (ghost) g.globalAlpha = 0.6;
    // timber platform
    g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(-15, -14, 32, 32);
    g.fillStyle = "#8a6038"; g.fillRect(-17, -17, 34, 34);
    g.strokeStyle = "#5f3f20"; g.lineWidth = 1;
    for (var i = -12; i <= 12; i += 6) { g.beginPath(); g.moveTo(-17, i); g.lineTo(17, i); g.stroke(); }
    g.strokeRect(-17, -17, 34, 34);
    g.rotate(tower.angle);
    // twin guns joined by a loop of chain
    drawBarrel(g, 14, 3.2, 2.6, "#33302c");
    g.save(); g.translate(0, -7); drawBarrel(g, 12, 3, 2.4, "#33302c"); g.restore();
    g.save(); g.translate(0, 7); drawBarrel(g, 12, 3, 2.4, "#33302c"); g.restore();
    g.strokeStyle = "#9a9a9a"; g.lineWidth = 1.2; g.setLineDash([2, 1.5]);
    g.beginPath(); g.arc(-6, 0, 7, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
    g.setLineDash([]);
    g.restore();
  }

  function drawLonggun(g, tower, time, ghost) {
    g.save(); g.translate(tower.x * TS, tower.y * TS);
    if (ghost) g.globalAlpha = 0.6;
    // stone bastion (an octagon)
    g.fillStyle = "rgba(0,0,0,0.22)";
    octagon(g, 2, 3, 20); g.fill();
    g.fillStyle = "#9b958a"; octagon(g, 0, 0, 20); g.fill();
    g.strokeStyle = "#6f6a60"; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = "#bcb6a8"; octagon(g, 0, 0, 14); g.fill();
    g.rotate(tower.angle);
    g.fillStyle = "#5a3c1e"; g.fillRect(-7, -5, 12, 10);
    drawBarrel(g, 24, 4, 2.4, "#1f2326");
    g.restore();
  }

  function octagon(g, x, y, r) {
    g.beginPath();
    for (var i = 0; i < 8; i++) {
      var a = (i + 0.5) / 8 * Math.PI * 2;
      g[i ? "lineTo" : "moveTo"](x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.closePath();
  }

  // HMS Victory at anchor: a big three-decker lying along the channel, with
  // the black-and-ochre "Nelson chequer" and gun ports down both sides.
  function drawVictory(g, tower, time, ghost) {
    var len = TS * 1.9, beam = TS * 0.55;
    g.save(); g.translate(tower.x * TS, tower.y * TS);
    if (ghost) g.globalAlpha = 0.6;
    g.rotate(tower.heading + Math.sin(time * 1.1 + tower.id) * 0.015);
    // anchor cable
    g.strokeStyle = "rgba(60,40,20,0.7)"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(len * 0.5, 0); g.lineTo(len * 0.5 + 10, 4); g.stroke();
    g.fillStyle = "rgba(0,0,0,0.2)"; hullPath(g, len, beam, 2, 3); g.fill();
    g.fillStyle = "#1c1a17"; hullPath(g, len, beam, 0, 0); g.fill();
    // ochre bands with black gun ports
    g.fillStyle = "#d9a83a";
    g.fillRect(-len * 0.4, -beam * 0.47, len * 0.75, 3); g.fillRect(-len * 0.4, beam * 0.47 - 3, len * 0.75, 3);
    g.fillStyle = "#1c1a17";
    for (var i = 0; i < 9; i++) {
      var px = -len * 0.36 + i * len * 0.08;
      g.fillRect(px, -beam * 0.47 + 0.5, 2.5, 2); g.fillRect(px, beam * 0.47 - 2.5, 2.5, 2);
    }
    // deck
    g.fillStyle = "#b48a58"; hullPath(g, len * 0.86, beam * 0.72, 0, 0); g.fill();
    // three masts with full square sails, gently filling
    var fill = 2 + Math.sin(time * 1.8 + tower.id) * 1;
    [len * 0.22, -len * 0.02, -len * 0.25].forEach(function (mx, k) {
      var h = beam * (k === 1 ? 1.05 : 0.9);
      g.fillStyle = COLORS.sail; g.strokeStyle = COLORS.sailShade; g.lineWidth = 1;
      g.beginPath();
      g.moveTo(mx + 2, -h); g.quadraticCurveTo(mx + 3 + fill * 2.5, 0, mx + 2, h);
      g.lineTo(mx - 4, h); g.quadraticCurveTo(mx - 3 + fill * 2.5, 0, mx - 4, -h);
      g.closePath(); g.fill(); g.stroke();
      g.fillStyle = COLORS.hullDark; g.beginPath(); g.arc(mx - 1, 0, 2, 0, Math.PI * 2); g.fill();
    });
    // white ensign at the stern
    var fx = -len * 0.5, wv = Math.sin(time * 5 + tower.id) * 1.4;
    g.fillStyle = "#f4f4f4"; g.fillRect(fx - 11, -5 + wv * 0.5, 10, 8);
    g.fillStyle = "#c0262d"; g.fillRect(fx - 11, -1.5 + wv * 0.5, 10, 1.6); g.fillRect(fx - 6.8, -5 + wv * 0.5, 1.6, 8);
    g.fillStyle = "#1f3a7a"; g.fillRect(fx - 11, -5 + wv * 0.5, 3.5, 3);
    g.restore();
  }

  function hullPath(g, len, beam, ox, oy) {
    g.beginPath();
    g.moveTo(ox + len * 0.5, oy);
    g.quadraticCurveTo(ox + len * 0.3, oy - beam / 2, ox - len * 0.1, oy - beam / 2);
    g.lineTo(ox - len * 0.46, oy - beam * 0.44);
    g.lineTo(ox - len * 0.46, oy + beam * 0.44);
    g.lineTo(ox - len * 0.1, oy + beam / 2);
    g.quadraticCurveTo(ox + len * 0.3, oy + beam / 2, ox + len * 0.5, oy);
    g.closePath();
  }

  // A little fireship seen from above, bow along +x. burning: flames on deck.
  function drawFireshipBoat(g, s, time, burning, seed) {
    g.fillStyle = burning ? "#2b211b" : "#3a2a1a";
    g.beginPath();
    g.moveTo(9 * s, 0); g.quadraticCurveTo(4 * s, -4 * s, -6 * s, -3.4 * s);
    g.lineTo(-6 * s, 3.4 * s); g.quadraticCurveTo(4 * s, 4 * s, 9 * s, 0);
    g.closePath(); g.fill();
    g.fillStyle = "#6a4a2a"; g.fillRect(-4 * s, -1.6 * s, 8 * s, 3.2 * s);
    if (!burning) {
      g.fillStyle = "#e9dfc4"; g.fillRect(0.5 * s, -4.5 * s, 1.6 * s, 9 * s);
      return;
    }
    for (var i = 0; i < 3; i++) {
      var fx = (-3 + i * 3) * s, f = 1 + 0.3 * Math.sin(time * 13 + i * 1.7 + seed);
      g.fillStyle = "rgba(255,110,20,0.85)";
      g.beginPath(); g.arc(fx, 0, 3.2 * s * f, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(255,220,90,0.9)";
      g.beginPath(); g.arc(fx, 0, 1.6 * s * f, 0, Math.PI * 2); g.fill();
    }
  }

  // Fireship dock: a timber quay facing the channel, a slipway with the next
  // fireship being readied, a tarred shed and pitch barrels.
  function drawFireshipDock(g, tower, time, ghost) {
    g.save(); g.translate(tower.x * TS, tower.y * TS);
    if (ghost) g.globalAlpha = 0.6;
    g.rotate(tower.heading || 0);
    var stone = tower.level >= 2;
    g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(-17, -17, 32, 36);
    g.fillStyle = stone ? "#9d968a" : "#8f6a45"; g.fillRect(-19, -19, 32, 38);
    g.strokeStyle = stone ? "#6e685e" : "#5f3f20"; g.lineWidth = 1;
    for (var i = -19; i < 13; i += 6) { g.beginPath(); g.moveTo(i, -19); g.lineTo(i, 19); g.stroke(); }
    // slipways out over the water
    var slips = tower.level >= 3 ? [-9, 9] : [0];
    var ready = tower.reload ? 1 - Math.min(1, (tower.cooldown || 0) / tower.reload) : 1;
    slips.forEach(function (z) {
      g.fillStyle = "#4e3320"; g.fillRect(10, z - 5, 14, 10);
      g.strokeStyle = "#2a1a0e";
      for (var k = 12; k < 24; k += 3) { g.beginPath(); g.moveTo(k, z - 5); g.lineTo(k, z + 5); g.stroke(); }
      if (ready > 0.1) {
        g.save(); g.translate(16 + 4 * ready, z); drawFireshipBoat(g, 0.55 + 0.45 * ready, time, false, 0); g.restore();
      }
    });
    // tarred shed at the back and pitch barrels
    g.fillStyle = "#1e1812"; g.fillRect(-18, -9, 10, 18);
    g.strokeStyle = "#3a2a1a"; g.beginPath(); g.moveTo(-13, -9); g.lineTo(-13, 9); g.stroke();
    g.fillStyle = "#4a2f17";
    [[-4, -14], [1, -14], [-4, 14], [1, 14]].slice(0, 2 + tower.level).forEach(function (b) {
      g.beginPath(); g.arc(b[0], b[1], 2.6, 0, Math.PI * 2); g.fill();
    });
    g.restore();
  }

  // Semaphore station: a hut and a tall shutter frame; the six shutters
  // flick between black and white while it relays signals.
  function drawSemaphore(g, tower, time, ghost) {
    g.save(); g.translate(tower.x * TS, tower.y * TS);
    if (ghost) g.globalAlpha = 0.6;
    var stone = tower.level >= 2;
    g.fillStyle = "rgba(0,0,0,0.22)"; octagon(g, 2, 3, 18); g.fill();
    g.fillStyle = stone ? "#9b958a" : "#9c7a4a"; octagon(g, 0, 0, 18); g.fill();
    g.strokeStyle = stone ? "#6f6a60" : "#6e5532"; g.lineWidth = 1.5; g.stroke();
    g.rotate(tower.heading || 0);
    if (tower.level >= 3) { g.fillStyle = "#bdb5a5"; g.beginPath(); g.arc(0, 0, 10, 0, Math.PI * 2); g.fill(); g.strokeStyle = "#7b7469"; g.stroke(); }
    else { g.fillStyle = stone ? "#ece7da" : "#7a5232"; g.fillRect(-11, -8, 14, 16); g.fillStyle = stone ? "#4a4f57" : "#5c3a2a"; g.fillRect(-11, -8, 14, 3); }
    // the frame, across the tower, with two columns of three shutters
    g.fillStyle = "#3a2616"; g.fillRect(2, -11, 3, 22);
    var step = Math.floor(time * 2 + (tower.id || 0) * 0.37);
    for (var i = 0; i < 6; i++) {
      var open = ((step * 2654435761 + i * 40503) >>> 7) % 3 !== 0;
      var col = i % 2, row = i >> 1;
      g.fillStyle = open ? "#f2eee2" : "#151311";
      g.fillRect(-1 + col * 7, -10 + row * 7, 5, 5);
    }
    g.restore();
  }

  var TOWER_DRAWERS = {
    marines: drawMarines, carronade: drawCarronade, chainshot: drawChainshot,
    longgun: drawLonggun, fireship: drawFireshipDock, semaphore: drawSemaphore, victory: drawVictory
  };

  // Dashed blue lines from each semaphore to the batteries it boosts.
  function drawBoostLinks(g, state, time) {
    if (!EE.game.boostLinks) return;
    var links = EE.game.boostLinks(state);
    if (!links.length) return;
    g.save();
    g.strokeStyle = "rgba(120, 170, 230, 0.55)"; g.lineWidth = 1.5; g.setLineDash([4, 5]);
    g.lineDashOffset = -time * 10;
    links.forEach(function (l) {
      g.beginPath(); g.moveTo(l.from.x * TS, l.from.y * TS); g.lineTo(l.to.x * TS, l.to.y * TS); g.stroke();
    });
    g.restore();
  }

  // Fireships under way, and flames on burning enemy ships.
  function drawFireships(g, state, time) {
    (state.fireships || []).forEach(function (f) {
      g.save(); g.translate(f.x * TS, f.y * TS); g.rotate(f.angle);
      drawFireshipBoat(g, 1.1, time, true, f.id);
      g.restore();
    });
  }
  function drawBurning(g, state, time) {
    state.enemies.forEach(function (e) {
      if (!(e.burnTimer > 0)) return;
      for (var i = 0; i < 3; i++) {
        var a = e.id * 1.3 + i * 2.1, fx = e.x * TS + Math.cos(a) * 5, fy = e.y * TS + Math.sin(a) * 4;
        var f = 1 + 0.3 * Math.sin(time * 12 + i + e.id);
        g.fillStyle = "rgba(255,110,20,0.75)"; g.beginPath(); g.arc(fx, fy - 2, 4.5 * f, 0, Math.PI * 2); g.fill();
        g.fillStyle = "rgba(255,225,100,0.85)"; g.beginPath(); g.arc(fx, fy - 3, 2 * f, 0, Math.PI * 2); g.fill();
      }
    });
  }

  function drawTower(g, tower, time, ghost) {
    (TOWER_DRAWERS[tower.type] || drawMarines)(g, tower, time, ghost);
    if (!ghost && tower.level > 1) drawLevel(g, tower);
  }

  // Brass chevrons under the battery, one per upgrade.
  function drawLevel(g, tower) {
    var x = tower.x * TS, y = tower.y * TS + 18;
    for (var i = 0; i < tower.level - 1; i++) {
      var cx = x + (i - (tower.level - 2) / 2) * 9;
      g.fillStyle = "#e8c547"; g.strokeStyle = "#5a4214"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(cx - 4, y); g.lineTo(cx, y + 4); g.lineTo(cx + 4, y); g.lineTo(cx + 4, y - 2.5); g.lineTo(cx, y + 1.5); g.lineTo(cx - 4, y - 2.5);
      g.closePath(); g.fill(); g.stroke();
    }
  }

  // Signal flags strung from a battery while England Expects flies.
  var SIGNAL_COLORS = [["#c0262d", "#f2f2f2"], ["#1f3a7a", "#f2d23c"], ["#f2d23c", "#c0262d"], ["#f2f2f2", "#1f3a7a"]];
  function drawSignalFlags(g, tower, time) {
    var x = tower.x * TS + 12, y = tower.y * TS - 14;
    g.strokeStyle = "#3b2a17"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y + 10); g.lineTo(x, y - 14); g.stroke();
    for (var i = 0; i < 3; i++) {
      var c = SIGNAL_COLORS[(i + tower.id) % SIGNAL_COLORS.length];
      var fy = y - 13 + i * 7, fl = Math.sin(time * 7 + i + tower.id) * 1.2;
      g.fillStyle = c[0]; g.fillRect(x + 1, fy + fl * 0.3, 8, 6);
      g.fillStyle = c[1]; g.fillRect(x + 1, fy + 2 + fl * 0.3, 8, 2);
    }
  }

  function drawSignalBanner(g, rd, state, time) {
    var left = state.signal.active;
    var x0 = rd.width / 2 - 150, y0 = 10;
    g.save();
    g.strokeStyle = "rgba(43,29,14,0.7)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0 + 150, y0 + 10, x0 + 300, y0); g.stroke();
    for (var i = 0; i < 12; i++) {
      var t = (i + 0.5) / 12, fx = x0 + t * 300, fy = y0 + Math.sin(t * Math.PI) * 5;
      var c = SIGNAL_COLORS[i % SIGNAL_COLORS.length], fl = Math.sin(time * 6 + i) * 1.5;
      g.fillStyle = c[0]; g.fillRect(fx - 7, fy + 1 + fl * 0.2, 14, 11);
      g.fillStyle = c[1]; g.fillRect(fx - 7, fy + 5 + fl * 0.2, 14, 3);
    }
    g.font = "bold 15px Georgia, 'Times New Roman', serif"; g.textAlign = "center";
    g.lineWidth = 3; g.strokeStyle = "rgba(43,29,14,0.85)"; g.fillStyle = "#f3d77a";
    var label = "England expects that every man will do his duty  (" + Math.ceil(left) + "s)";
    g.strokeText(label, rd.width / 2, y0 + 32); g.fillText(label, rd.width / 2, y0 + 32);
    g.restore();
  }

  function drawProjectile(g, p) {
    var x = p.x * TS, y = p.y * TS;
    switch (p.towerType) {
      case "chainshot":
        var a = Math.atan2(p.ty - p.y, p.tx - p.x) + Math.PI / 2, spin = (p.x + p.y) * 6;
        var dx = Math.cos(a + spin) * 4, dy = Math.sin(a + spin) * 4;
        g.strokeStyle = "#555"; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x - dx, y - dy); g.lineTo(x + dx, y + dy); g.stroke();
        g.fillStyle = "#1b1b1b";
        g.beginPath(); g.arc(x - dx, y - dy, 1.8, 0, Math.PI * 2); g.arc(x + dx, y + dy, 1.8, 0, Math.PI * 2); g.fill();
        break;
      case "carronade": case "victory":
        g.fillStyle = "#1b1b1b"; g.beginPath(); g.arc(x, y, 3.2, 0, Math.PI * 2); g.fill();
        break;
      case "longgun":
        g.fillStyle = "#1b1b1b"; g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill();
        break;
      default:
        g.fillStyle = "#1b1b1b"; g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
    }
  }

  function drawRange(g, x, y, range, ok) {
    g.save();
    g.fillStyle = ok ? "rgba(255, 244, 200, 0.16)" : "rgba(200, 40, 40, 0.16)";
    g.strokeStyle = ok ? "rgba(255, 244, 200, 0.8)" : "rgba(220, 60, 60, 0.8)";
    g.lineWidth = 1.5; g.setLineDash([5, 4]);
    g.beginPath(); g.arc(x * TS, y * TS, range * TS, 0, Math.PI * 2); g.fill(); g.stroke();
    g.restore();
  }

  // ---------- effects ----------

  function handleEvents(rd, events, state) {
    events.forEach(function (e) {
      switch (e.type) {
        case "fire":
          if (e.side) {
            // A broadside: a row of smoke puffs along the side of the hull.
            var nx = -Math.sin(e.heading) * e.side, ny = Math.cos(e.heading) * e.side;
            for (var k = -3; k <= 3; k++) {
              var bx = e.x + Math.cos(e.heading) * k * 0.22 + nx * 0.35, by = e.y + Math.sin(e.heading) * k * 0.22 + ny * 0.35;
              rd.effects.push({ kind: "smoke", x: bx, y: by, age: -Math.abs(k) * 0.03, life: 0.9, size: 5, dx: nx * 0.4, dy: ny * 0.4 });
              rd.effects.push({ kind: "flash", x: bx, y: by, age: 0, life: 0.1 });
            }
            break;
          }
          var reach = e.towerType === "longgun" ? 0.6 : 0.35;
          var mx = e.x + Math.cos(e.angle) * reach, my = e.y + Math.sin(e.angle) * reach;
          rd.effects.push({ kind: "smoke", x: mx, y: my, age: 0, life: 0.7, size: 5, dx: Math.cos(e.angle) * 0.3, dy: Math.sin(e.angle) * 0.3 });
          rd.effects.push({ kind: "flash", x: mx, y: my, age: 0, life: 0.08 });
          break;
        case "hit":
          rd.effects.push({ kind: "splinters", x: e.x, y: e.y, age: 0, life: 0.4, seed: Math.random() * 100 });
          break;
        case "miss":
          rd.effects.push({ kind: "splash", x: e.x, y: e.y, age: 0, life: 0.6 });
          break;
        case "sunk":
          rd.wrecks.push({ type: e.enemyType, x: e.x, y: e.y, angle: rd.shipAngles[e.enemyId] !== undefined ? rd.shipAngles[e.enemyId] : e.angle, age: 0, life: 2.2, seed: e.enemyId });
          rd.texts.push({ text: "+£" + e.reward, x: e.x, y: e.y - 0.3, age: 0, life: 1.2 });
          delete rd.shipAngles[e.enemyId];
          break;
        case "leak":
          delete rd.shipAngles[e.enemyId];
          rd.alarmAge = 0;
          var out = EE.route.routeEnds(state.map).exit;
          rd.texts.push({ text: "\u2212" + e.lives + (e.lives === 1 ? " life" : " lives"), x: out.x - 0.7, y: out.y - 0.6, age: 0, life: 1.4 });
          break;
        case "burst":
          rd.effects.push({ kind: "burst", x: e.x, y: e.y, r: e.radius, chain: e.towerType === "chainshot", age: 0, life: 0.45 });
          break;
        case "upgrade":
          rd.effects.push({ kind: "dust", x: e.x, y: e.y, age: 0, life: 0.5 });
          rd.texts.push({ text: "Level " + e.level, x: e.x, y: e.y - 0.5, age: 0, life: 1.2 });
          break;
        case "build":
          rd.effects.push({ kind: "dust", x: e.x, y: e.y, age: 0, life: 0.5 });
          break;
        case "waveStart":
          if (e.boss) { clearBanners(rd); rd.texts.push({ text: "The enemy flagship is coming!", x: state.map.cols / 2, y: 1.6, age: 0, life: 3, big: true }); }
          break;
        case "earlyWave":
          clearBanners(rd);
          rd.texts.push({ text: "Sent early! +£" + e.bonus, x: state.map.cols / 2, y: 1.2, age: 0, life: 2, big: true });
          break;
        case "waveCleared":
          clearBanners(rd);
          rd.texts.push({ text: "Wave cleared! +£" + e.bonus, x: state.map.cols / 2, y: 1.2, age: 0, life: 2, big: true });
          break;
      }
    });
  }

  function drawEffects(g, rd, dt, time) {
    rd.alarmAge += dt;
    rd.effects = rd.effects.filter(function (f) { f.age += dt; return f.age < f.life; });
    rd.effects.forEach(function (f) {
      if (f.age < 0) return;
      var t = f.age / f.life, x = f.x * TS, y = f.y * TS;
      switch (f.kind) {
        case "smoke":
          g.fillStyle = "rgba(235,235,230," + (0.7 * (1 - t)) + ")";
          for (var i = 0; i < 3; i++) {
            g.beginPath();
            g.arc(x + f.dx * TS * t + (i - 1) * 3, y + f.dy * TS * t + (i % 2) * 2, f.size + t * 8, 0, Math.PI * 2);
            g.fill();
          }
          break;
        case "flash":
          g.fillStyle = "rgba(255,220,120," + (1 - t) + ")";
          g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
          break;
        case "splash":
          g.strokeStyle = "rgba(255,255,255," + (0.9 * (1 - t)) + ")"; g.lineWidth = 1.5;
          g.beginPath(); g.arc(x, y, 3 + t * 10, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.arc(x, y, 1 + t * 5, 0, Math.PI * 2); g.stroke();
          break;
        case "splinters":
          g.fillStyle = "rgba(90,55,25," + (1 - t) + ")";
          for (var k = 0; k < 5; k++) {
            var a = f.seed + k * 1.3;
            g.fillRect(x + Math.cos(a) * t * 10, y + Math.sin(a) * t * 10, 2, 2);
          }
          break;
        case "burst":
          // Chain shot leaves a pale whirl of torn rigging; carronade shot a hot flash.
          g.fillStyle = f.chain ? "rgba(230,225,205," + (0.25 * (1 - t)) + ")" : "rgba(255,200,110," + (0.35 * (1 - t)) + ")";
          g.beginPath(); g.arc(x, y, f.r * TS * (0.4 + t * 0.6), 0, Math.PI * 2); g.fill();
          g.strokeStyle = "rgba(255,255,255," + (0.7 * (1 - t)) + ")"; g.lineWidth = 2;
          g.beginPath(); g.arc(x, y, f.r * TS * (0.5 + t * 0.5), 0, Math.PI * 2); g.stroke();
          break;
        case "dust":
          g.strokeStyle = "rgba(220,200,150," + (1 - t) + ")"; g.lineWidth = 3;
          g.beginPath(); g.arc(x, y, 10 + t * 18, 0, Math.PI * 2); g.stroke();
          break;
      }
    });
  }

  // Only one big banner at a time, so quick waves don't stack their messages.
  function clearBanners(rd) { rd.texts = rd.texts.filter(function (t) { return !t.big; }); }

  function drawWrecks(g, rd, dt, time) {
    rd.wrecks = rd.wrecks.filter(function (w) { w.age += dt; return w.age < w.life; });
    rd.wrecks.forEach(function (w) {
      var t = w.age / w.life;
      g.save();
      g.globalAlpha = Math.max(0, 1 - t);
      // tilt over onto one side and settle into the water
      drawShip(g, w.type, w.x * TS, w.y * TS, w.angle + t * 0.6, time, w.seed, { squash: Math.max(0.2, 1 - t * 0.8) });
      g.restore();
      g.strokeStyle = "rgba(255,255,255," + (0.6 * (1 - t)) + ")"; g.lineWidth = 1.5;
      g.beginPath(); g.arc(w.x * TS, w.y * TS, 8 + t * 22, 0, Math.PI * 2); g.stroke();
    });
  }

  function drawTexts(g, rd, dt) {
    rd.texts = rd.texts.filter(function (tx) { tx.age += dt; return tx.age < tx.life; });
    rd.texts.forEach(function (tx) {
      var t = tx.age / tx.life;
      g.save();
      g.globalAlpha = 1 - t * t;
      g.font = (tx.big ? "bold 22px " : "bold 14px ") + "Georgia, 'Times New Roman', serif";
      g.textAlign = "center";
      g.lineWidth = 3; g.strokeStyle = "rgba(43,29,14,0.85)"; g.fillStyle = "#f3d77a";
      var y = tx.y * TS - t * 18;
      g.strokeText(tx.text, tx.x * TS, y); g.fillText(tx.text, tx.x * TS, y);
      g.restore();
    });
  }

  // ---------- frame ----------

  // view: { buildType, hover: {c, r} | null, selectedId }
  function draw(rd, state, view, dt, time) {
    var g = rd.ctx;
    g.clearRect(0, 0, rd.width, rd.height);
    drawWater(g, rd, time);
    g.drawImage(rd.land, 0, 0, rd.width, rd.height);

    // Show where a battery may go while one is picked in the shop.
    if (view.buildType) {
      for (var r = 0; r < state.map.rows; r++) for (var c = 0; c < state.map.cols; c++) {
        if (EE.game.canPlaceOn(state, view.buildType, c, r) && !EE.game.towerAt(state, c, r)) {
          g.strokeStyle = "rgba(255,248,220,0.5)"; g.lineWidth = 1; g.setLineDash([3, 3]);
          g.strokeRect(c * TS + 3.5, r * TS + 3.5, TS - 7, TS - 7);
          g.setLineDash([]);
        }
      }
    }

    drawWrecks(g, rd, dt, time);
    drawRoute(g, rd, state, time);
    state.enemies.forEach(function (e) {
      drawShip(g, e.type, e.x * TS, e.y * TS, smoothAngle(rd, e, dt), time, e.id);
    });
    drawBurning(g, state, time);
    drawFireships(g, state, time);
    drawBoostLinks(g, state, time);
    state.towers.forEach(function (t) { drawTower(g, t, time, false); });
    var signal = state.signal && state.signal.active > 0;
    if (signal) state.towers.forEach(function (t) { drawSignalFlags(g, t, time); });

    // musket balls, round shot and chain shot
    state.projectiles.forEach(function (p) { drawProjectile(g, p); });

    drawEffects(g, rd, dt, time);
    state.enemies.forEach(function (e) { drawHealthBar(g, e); });

    var sel = view.selectedId && state.towers.find(function (t) { return t.id === view.selectedId; });
    if (sel) drawRange(g, sel.x, sel.y, sel.range, true);

    if (view.buildType && view.hover) {
      var h = view.hover;
      var ok = EE.game.canBuild(state, view.buildType, h.c, h.r).ok;
      var def = EE.towers.TOWER_TYPES[view.buildType];
      drawRange(g, h.c + 0.5, h.r + 0.5, def.range, ok);
      if (ok) {
        var heading = EE.game.channelHeading(state.map.path, h.c + 0.5, h.r + 0.5);
        if (!def.broadside) heading = EE.game.channelFacing(state.map.path, h.c + 0.5, h.r + 0.5);
        drawTower(g, { type: view.buildType, x: h.c + 0.5, y: h.r + 0.5, angle: heading, heading: heading, id: 0, level: 1 }, time, true);
      }
      g.strokeStyle = ok ? "#fff4c8" : "#e04040"; g.lineWidth = 2;
      g.strokeRect(h.c * TS + 1, h.r * TS + 1, TS - 2, TS - 2);
    }

    drawTexts(g, rd, dt);
    if (signal) drawSignalBanner(g, rd, state, time);
  }

  var api = { TILE_SIZE: TS, SHIP_DRAWERS: SHIP_DRAWERS, COLORS: COLORS, createRenderer: createRenderer, handleEvents: handleEvents, draw: draw, drawShip: drawShip, drawTower: drawTower };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).render2d = api;
  if (typeof module !== "undefined") module.exports = api;
})();
