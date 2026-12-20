// render.js: draws the battle on the canvas. Reads game state, never changes it.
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
      effects: [], wrecks: [], texts: [], shipAngles: {}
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

  var SHIP_DRAWERS = { gunboat: drawGunboat };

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
    if (e.hp >= e.maxHp) return;
    var w = 28, x = e.x * TS - w / 2, y = e.y * TS - 26;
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

  var TOWER_DRAWERS = { marines: drawMarines };

  function drawTower(g, tower, time, ghost) {
    (TOWER_DRAWERS[tower.type] || drawMarines)(g, tower, time, ghost);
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
          var mx = e.x + Math.cos(e.angle) * 0.35, my = e.y + Math.sin(e.angle) * 0.35;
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
          break;
        case "build":
          rd.effects.push({ kind: "dust", x: e.x, y: e.y, age: 0, life: 0.5 });
          break;
        case "waveCleared":
          rd.texts.push({ text: "Wave cleared! +£" + e.bonus, x: state.map.cols / 2, y: 1.2, age: 0, life: 2, big: true });
          break;
      }
    });
  }

  function drawEffects(g, rd, dt, time) {
    rd.effects = rd.effects.filter(function (f) { f.age += dt; return f.age < f.life; });
    rd.effects.forEach(function (f) {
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
        case "dust":
          g.strokeStyle = "rgba(220,200,150," + (1 - t) + ")"; g.lineWidth = 3;
          g.beginPath(); g.arc(x, y, 10 + t * 18, 0, Math.PI * 2); g.stroke();
          break;
      }
    });
  }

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
        if (EE.map.isBuildable(state.map, c, r) && !EE.game.towerAt(state, c, r)) {
          g.strokeStyle = "rgba(255,248,220,0.5)"; g.lineWidth = 1; g.setLineDash([3, 3]);
          g.strokeRect(c * TS + 3.5, r * TS + 3.5, TS - 7, TS - 7);
          g.setLineDash([]);
        }
      }
    }

    drawWrecks(g, rd, dt, time);
    state.enemies.forEach(function (e) {
      drawShip(g, e.type, e.x * TS, e.y * TS, smoothAngle(rd, e, dt), time, e.id);
    });
    state.towers.forEach(function (t) { drawTower(g, t, time, false); });

    // musket balls and round shot
    g.fillStyle = "#1b1b1b";
    state.projectiles.forEach(function (p) {
      g.beginPath(); g.arc(p.x * TS, p.y * TS, 2, 0, Math.PI * 2); g.fill();
    });

    drawEffects(g, rd, dt, time);
    state.enemies.forEach(function (e) { drawHealthBar(g, e); });

    var sel = view.selectedId && state.towers.find(function (t) { return t.id === view.selectedId; });
    if (sel) drawRange(g, sel.x, sel.y, sel.range, true);

    if (view.buildType && view.hover) {
      var h = view.hover;
      var ok = EE.game.canBuild(state, view.buildType, h.c, h.r).ok;
      var def = EE.towers.TOWER_TYPES[view.buildType];
      drawRange(g, h.c + 0.5, h.r + 0.5, def.range, ok);
      if (ok) drawTower(g, { type: view.buildType, x: h.c + 0.5, y: h.r + 0.5, angle: -Math.PI / 2, id: 0 }, time, true);
      g.strokeStyle = ok ? "#fff4c8" : "#e04040"; g.lineWidth = 2;
      g.strokeRect(h.c * TS + 1, h.r * TS + 1, TS - 2, TS - 2);
    }

    drawTexts(g, rd, dt);
  }

  var api = { TILE_SIZE: TS, COLORS: COLORS, createRenderer: createRenderer, handleEvents: handleEvents, draw: draw, drawShip: drawShip, drawTower: drawTower };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).render = api;
  if (typeof module !== "undefined") module.exports = api;
})();
