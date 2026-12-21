// chartdesk.js: the battle select, drawn as Nelson's chart desk aboard
// HMS Victory. A mahogany desk by candlelight, an Admiralty chart of Europe
// (real coastlines from chartgeo.js), brass instruments, miniature ships
// marking the three battles, the fleet's courses in red ink and a dispatch
// with the orders for the battle in view. Browser only; screens.js opens and
// closes it, and nothing here touches the game, the title screen or saves.
(function () {
  "use strict";
  var EE = window.EE = window.EE || {};
  var GEO = EE.chartgeo;
  var SERIF = '"Baskerville", "Big Caslon", "Hoefler Text", "Libre Baskerville", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
  var SCRIPT = '"Snell Roundhand", "Apple Chancery", "Zapf Chancery", "URW Chancery L", ' + SERIF;
  var TAU = Math.PI * 2;

  // ---------- small helpers ----------

  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function hash2(x, y) { var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
  function vnoise(x, y) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, oct) { var v = 0, a = 0.5, t = 0; for (var i = 0; i < oct; i++) { v += a * vnoise(x, y); t += a; x *= 2.03; y *= 2.03; a *= 0.5; } return v / t; }
  function mk(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  // A tile of soft mottling (wraps at its edges) and one of fine grain.
  var tiles = {};
  function mottleTile() {
    if (tiles.mottle) return tiles.mottle;
    var N = 256, c = mk(N, N), g = c.getContext("2d"), img = g.createImageData(N, N), P = 8;
    function wn(x, y, p) { // value noise that wraps every p cells
      var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      function h(i, j) { return hash2(((i % p) + p) % p, ((j % p) + p) % p); }
      var a = h(xi, yi), b = h(xi + 1, yi), cc = h(xi, yi + 1), d = h(xi + 1, yi + 1);
      return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
    }
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var fx = x / N * P, fy = y / N * P;
      var n = 0.5 * wn(fx, fy, P) + 0.3 * wn(fx * 2, fy * 2, P * 2) + 0.2 * wn(fx * 4, fy * 4, P * 4);
      var k = (y * N + x) * 4, val = Math.round(clamp(n, 0, 1) * 255);
      img.data[k] = img.data[k + 1] = img.data[k + 2] = val; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return (tiles.mottle = c);
  }
  function grainTile() {
    if (tiles.grain) return tiles.grain;
    var N = 192, c = mk(N, N), g = c.getContext("2d"), img = g.createImageData(N, N), r = rng(7);
    for (var i = 0; i < N * N; i++) {
      var v = 128 + (r() - 0.5) * 120;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return (tiles.grain = c);
  }
  // Lays a tile over the canvas, scaled, with a blend mode.
  function overlayTile(g, tile, w, h, scale, alpha, op, ox, oy) {
    g.save();
    g.globalAlpha = alpha; g.globalCompositeOperation = op;
    var pat = g.createPattern(tile, "repeat");
    g.translate(ox || 0, oy || 0); g.scale(scale, scale);
    g.fillStyle = pat; g.fillRect(-(ox || 0) / scale, -(oy || 0) / scale, w / scale + 2, h / scale + 2);
    g.restore();
  }
  // A shadow of whatever path fill() draws, without the shape: the shape is
  // drawn far off the canvas and only its blurred shadow lands in view.
  function shadowOnly(g, blur, color, dx, dy, draw) {
    var OFF = 20000;
    g.save();
    g.shadowColor = color; g.shadowBlur = blur; g.shadowOffsetX = OFF + (dx || 0); g.shadowOffsetY = dy || 0;
    g.translate(-OFF, 0);
    draw();
    g.restore();
  }

  // Letters set one by one, so spacing works everywhere (Safari too).
  function spacedText(g, text, x, y, opts) {
    var size = opts.size, sp = (opts.spacing || 0) * size;
    g.save();
    g.translate(x, y); if (opts.angle) g.rotate(opts.angle * Math.PI / 180);
    g.font = (opts.italic ? "italic " : "") + (opts.weight || "") + " " + size + "px " + (opts.family || SERIF);
    g.textBaseline = "alphabetic";
    var ws = [], total = 0;
    for (var i = 0; i < text.length; i++) { var w = g.measureText(text[i]).width; ws.push(w); total += w + (i < text.length - 1 ? sp : 0); }
    var cx = opts.align === "left" ? 0 : opts.align === "right" ? -total : -total / 2, cy = opts.middle ? size * 0.35 : 0;
    if (opts.halo) {
      g.lineJoin = "round"; g.strokeStyle = opts.halo; g.lineWidth = opts.haloWidth || size * 0.28;
      var hx = cx;
      for (var j = 0; j < text.length; j++) { g.strokeText(text[j], hx, cy); hx += ws[j] + sp; }
    }
    g.fillStyle = opts.color;
    for (var k = 0; k < text.length; k++) { g.fillText(text[k], cx, cy); cx += ws[k] + sp; }
    g.restore();
    return total;
  }

  // ---------- the chart ----------

  var INK = "#3a2716", INK_SOFT = "rgba(58, 39, 22, 0.62)", SEA_INK = "rgba(34, 66, 72, 0.85)", RED_INK = "#9c2a1f";

  // Chart geometry for a sheet of paper w wide (device pixels).
  function chartFrame(w, px) {
    var pad = w * 0.019, band = w * 0.018, inset = pad + band;
    var mw = w - inset * 2, mh = mw / GEO.ASPECT;
    return { w: w, h: Math.round(mh + inset * 2), pad: pad, band: band, mx: inset, my: inset, mw: mw, mh: mh, s: mw / 1500, px: px || 1 };
  }
  function toPx(F, lon, lat) { var p = GEO.project(lon, lat); return [F.mx + p.x * F.mw, F.my + p.y * F.mh]; }

  // The paper's outline: a rectangle with soft, irregular edges and one
  // corner (top right) cut away where the separate curl sits.
  function paperOutline(F, curl) {
    var pts = [], w = F.w, h = F.h, r = rng(11), step = Math.max(4, w / 260);
    function edge(x0, y0, x1, y1, nx, ny, seed) {
      var L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / step);
      for (var i = 0; i < n; i++) {
        var t = i / n, j = (fbm(t * 9 + seed, seed, 3) - 0.5) * w * 0.006 + (r() - 0.5) * w * 0.0016;
        if (r() < 0.012) j -= w * 0.004 * r(); // small nicks
        pts.push([lerp(x0, x1, t) + nx * j, lerp(y0, y1, t) + ny * j]);
      }
    }
    var e = w * 0.004;
    edge(e, e, w - curl - e, e, 0, 1, 1);
    edge(w - curl - e, e, w - e, curl + e, 0.7, 0.7, 2);
    edge(w - e, curl + e, w - e, h - e, -1, 0, 3);
    edge(w - e, h - e, e, h - e, 0, -1, 4);
    edge(e, h - e, e, e, 1, 0, 5);
    return pts;
  }
  function tracePoly(g, pts) { g.beginPath(); pts.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.closePath(); }

  function drawPaper(g, F, outline) {
    var w = F.w, h = F.h, r = rng(5);
    g.save();
    tracePoly(g, outline); g.clip();
    var base = g.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, "#efe3c4"); base.addColorStop(0.5, "#eadbb6"); base.addColorStop(1, "#dfcb9f");
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    overlayTile(g, mottleTile(), w, h, w / 700, 0.32, "multiply");
    overlayTile(g, mottleTile(), w, h, w / 2600, 0.18, "multiply", 37, 91);
    overlayTile(g, grainTile(), w, h, Math.max(1, w / 2400), 0.07, "overlay");
    // fibres
    g.lineCap = "round";
    for (var i = 0; i < w * 0.9; i++) {
      var x = r() * w, y = r() * h, a = r() * TAU, l = (2 + r() * 9) * F.s;
      g.strokeStyle = r() < 0.5 ? "rgba(120, 88, 48, 0.07)" : "rgba(255, 250, 235, 0.12)";
      g.lineWidth = (0.4 + r() * 0.5) * F.s;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 0.6) * l * 0.6, y + Math.sin(a + 0.6) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    // foxing
    for (var f = 0; f < 46; f++) {
      var fx = r() * w, fy = r() * h, fr = (2 + r() * 9) * F.s * (r() < 0.15 ? 3 : 1);
      var fg = g.createRadialGradient(fx, fy, 0, fx, fy, fr);
      fg.addColorStop(0, "rgba(140, 92, 40, " + (0.06 + r() * 0.1) + ")"); fg.addColorStop(1, "rgba(140, 92, 40, 0)");
      g.fillStyle = fg; g.fillRect(fx - fr, fy - fr, fr * 2, fr * 2);
    }
    g.restore();
  }

  // Age at the edges, the quarter folds and a stain or two: drawn last, over the map.
  function drawWear(g, F, outline) {
    var w = F.w, h = F.h;
    g.save();
    tracePoly(g, outline); g.clip();
    // folds: a bright ridge, a dark valley and a soft shade on each side
    [[w / 2, 0, w / 2, h], [0, h / 2, w, h / 2]].forEach(function (L, k) {
      var vertical = k === 0, c = vertical ? L[0] : L[1], wd = 28 * F.s;
      var gr = vertical ? g.createLinearGradient(c - wd, 0, c + wd, 0) : g.createLinearGradient(0, c - wd, 0, c + wd);
      gr.addColorStop(0, "rgba(90, 60, 30, 0)"); gr.addColorStop(0.46, "rgba(90, 60, 30, 0.08)");
      gr.addColorStop(0.5, "rgba(255, 248, 230, 0.16)"); gr.addColorStop(0.56, "rgba(90, 60, 30, 0.05)"); gr.addColorStop(1, "rgba(90, 60, 30, 0)");
      g.fillStyle = gr;
      if (vertical) g.fillRect(c - wd, 0, wd * 2, h); else g.fillRect(0, c - wd, w, wd * 2);
      g.lineWidth = Math.max(1, 0.8 * F.s);
      g.strokeStyle = "rgba(80, 52, 26, 0.2)";
      g.beginPath();
      if (vertical) { g.moveTo(c + 0.6 * F.s, 0); g.lineTo(c + 0.6 * F.s, h); } else { g.moveTo(0, c + 0.6 * F.s); g.lineTo(w, c + 0.6 * F.s); }
      g.stroke();
      g.strokeStyle = "rgba(255, 250, 238, 0.35)";
      g.beginPath();
      if (vertical) { g.moveTo(c - 0.6 * F.s, 0); g.lineTo(c - 0.6 * F.s, h); } else { g.moveTo(0, c - 0.6 * F.s); g.lineTo(w, c - 0.6 * F.s); }
      g.stroke();
    });
    // the quarters lie at slightly different angles to the light
    [[0, 0, 0.04], [1, 0, -0.03], [0, 1, -0.05], [1, 1, 0.02]].forEach(function (q) {
      g.fillStyle = q[2] > 0 ? "rgba(255, 246, 225, " + q[2] + ")" : "rgba(70, 45, 20, " + (-q[2]) + ")";
      g.fillRect(q[0] * w / 2, q[1] * h / 2, w / 2, h / 2);
    });
    // a faint ring left by a cup, long ago
    var rx = w * 0.71, ry = h * 0.83, rr = 60 * F.s;
    g.lineWidth = 3 * F.s; g.strokeStyle = "rgba(120, 75, 30, 0.07)";
    g.beginPath(); g.arc(rx, ry, rr, 0.3, 5.6); g.stroke();
    g.lineWidth = 1.2 * F.s; g.strokeStyle = "rgba(120, 75, 30, 0.09)";
    g.beginPath(); g.arc(rx + 2 * F.s, ry - 1 * F.s, rr * 0.97, 0.1, 4.9); g.stroke();
    // darker, browned edges
    tracePoly(g, outline);
    [[90, 0.035], [44, 0.05], [20, 0.07], [8, 0.1], [3, 0.16]].forEach(function (b) {
      g.lineWidth = b[0] * F.s; g.strokeStyle = "rgba(118, 74, 30, " + b[1] + ")"; g.stroke();
    });
    g.restore();
    tracePoly(g, outline);
    g.lineWidth = Math.max(1, 0.9 * F.s); g.strokeStyle = "rgba(96, 62, 30, 0.55)"; g.stroke();
  }

  // Projected coastlines for this sheet.
  function projectedRings(F) {
    return GEO.rings.map(function (ring) {
      var a = new Float32Array(ring.length * 2), area = 0;
      for (var i = 0; i < ring.length; i++) { var p = toPx(F, ring[i][0], ring[i][1]); a[i * 2] = p[0]; a[i * 2 + 1] = p[1]; }
      for (var j = 0, n = ring.length; j < n; j++) { var k = (j + 1) % n; area += a[j * 2] * a[k * 2 + 1] - a[k * 2] * a[j * 2 + 1]; }
      return { pts: a, area: area / 2 };
    });
  }
  function landPath(g, R, dx) {
    dx = dx || 0;
    g.beginPath();
    R.forEach(function (r) {
      var a = r.pts;
      g.moveTo(a[0] + dx, a[1]);
      for (var i = 2; i < a.length; i += 2) g.lineTo(a[i] + dx, a[i + 1]);
      g.closePath();
    });
  }
  function smoothPx(F, pts, per) { return GEO.smoothCourse(pts, per || 8).map(function (p) { return toPx(F, p[0], p[1]); }); }
  function strokeLine(g, P) { g.beginPath(); P.forEach(function (p, i) { if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }); g.stroke(); }

  // A small land mask (and a blurred copy for distance from the coast).
  function makeMask(F, R) {
    var k = 0.25, c = mk(F.w * k, F.h * k), g = c.getContext("2d");
    g.scale(k, k); g.fillStyle = "#fff"; landPath(g, R); g.fill("evenodd");
    var b = mk(c.width, c.height), bg = b.getContext("2d");
    bg.filter = "none";
    for (var i = 0; i < 3; i++) { bg.globalAlpha = 0.5; bg.drawImage(c, 0, 0); }
    shadowOnly(bg, 22 * F.s * k * 4, "rgba(255,255,255,1)", 0, 0, function () { bg.drawImage(c, 0, 0); });
    var m = g.getImageData(0, 0, c.width, c.height).data, d = bg.getImageData(0, 0, b.width, b.height).data;
    return {
      land: function (x, y) { var i = (Math.floor(y * k) * c.width + Math.floor(x * k)) * 4; return x >= 0 && y >= 0 && x < F.w && y < F.h && m[i] > 127; },
      near: function (x, y) { var i = (Math.floor(y * k) * b.width + Math.floor(x * k)) * 4; return x >= 0 && y >= 0 && x < F.w && y < F.h ? d[i + 3] / 255 : 0; }
    };
  }

  // The map inside the neatline: sea, rhumbs, coast, land, relief, names.
  function drawMap(g, F, R, mask) {
    var s = F.s, r = rng(23);
    g.save();
    g.beginPath(); g.rect(F.mx, F.my, F.mw, F.mh); g.clip();

    // Sea: a thin wash of antique green-blue over the paper, deeper offshore to the west.
    var sea = g.createLinearGradient(F.mx, 0, F.mx + F.mw, 0);
    sea.addColorStop(0, "rgba(78, 128, 128, 0.30)"); sea.addColorStop(0.5, "rgba(92, 140, 134, 0.22)"); sea.addColorStop(1, "rgba(96, 140, 130, 0.2)");
    g.fillStyle = sea; g.fillRect(F.mx, F.my, F.mw, F.mh);
    overlayTile(g, mottleTile(), F.w, F.h, F.w / 1100, 0.12, "multiply", 13, 7);

    // Shoal water: a deeper tint hugging every coast.
    g.save();
    shadowOnly(g, 16 * s, "rgba(60, 112, 112, 0.34)", 0, 0, function () { g.fillStyle = "#000"; landPath(g, R); g.fill("evenodd"); });
    g.restore();

    // Rhumb lines from the two wind roses (drawn before the land covers them).
    var roses = [{ at: toPx(F, -17.6, 39.6), r: 92 * s }, { at: toPx(F, 5.4, 40.6), r: 30 * s }];
    roses.forEach(function (ro, ri) {
      for (var i = 0; i < 32; i++) {
        var a = i / 32 * TAU - Math.PI / 2, kind = i % 4 === 0 ? 0 : i % 2 === 0 ? 1 : 2;
        g.strokeStyle = kind === 0 ? "rgba(50, 36, 22, 0.34)" : kind === 1 ? "rgba(52, 96, 66, 0.3)" : "rgba(160, 64, 46, 0.26)";
        g.lineWidth = (kind === 0 ? 0.75 : 0.6) * s;
        g.beginPath(); g.moveTo(ro.at[0] + Math.cos(a) * ro.r * 0.9, ro.at[1] + Math.sin(a) * ro.r * 0.9);
        g.lineTo(ro.at[0] + Math.cos(a) * F.w * (ri ? 0.5 : 1.3), ro.at[1] + Math.sin(a) * F.w * (ri ? 0.5 : 1.3)); g.stroke();
      }
    });

    // Water-lining: fine lines following the coast outwards, wider apart offshore.
    var wl = mk(F.w, F.h), wg = wl.getContext("2d");
    var rings = [36, 26, 18.5, 12.5, 8, 4.6, 2.2];
    wg.lineJoin = "round";
    rings.forEach(function (d, i) {
      var lw = (0.55 + i * 0.04) * s;
      wg.globalCompositeOperation = "source-over";
      wg.strokeStyle = "rgba(30, 70, 76, " + (0.18 + i * 0.075) + ")";
      wg.lineWidth = (d * 2) * s + lw; landPath(wg, R); wg.stroke();
      wg.globalCompositeOperation = "destination-out";
      wg.lineWidth = (d * 2) * s - lw; landPath(wg, R); wg.stroke();
    });
    wg.globalCompositeOperation = "destination-out"; landPath(wg, R); wg.fillStyle = "#000"; wg.fill("evenodd");
    g.drawImage(wl, 0, 0);

    // Soundings in fathoms, thick near the coasts, sparse offshore.
    g.font = "italic " + (6.4 * s).toFixed(1) + "px " + SERIF; g.textAlign = "center"; g.fillStyle = "rgba(36, 60, 66, 0.62)";
    var avoid = Object.keys(GEO.SITES).map(function (id) { return toPx(F, GEO.SITES[id].piece[0], GEO.SITES[id].piece[1]); });
    for (var n = 0, tries = 0; n < 520 && tries < 9000; tries++) {
      var x = F.mx + r() * F.mw, y = F.my + r() * F.mh, v = mask.near(x, y);
      if (mask.land(x, y) || v < 0.03 || v > 0.75 || r() > v * 1.6 + 0.08) continue;
      if (avoid.some(function (p) { return Math.hypot(p[0] - x, p[1] - y) < 70 * s; })) continue;
      var depth = Math.round(4 + (1 - v) * (1 - v) * 95 + r() * 9);
      g.fillText(String(depth), x, y); n++;
    }
    g.textAlign = "left";

    // The land: warm ochre, mottled, a deeper wash along every coast.
    g.save();
    landPath(g, R); g.clip("evenodd");
    var lg = g.createLinearGradient(0, F.my, 0, F.my + F.mh);
    lg.addColorStop(0, "#e2cf9e"); lg.addColorStop(0.6, "#e6d09a"); lg.addColorStop(1, "#e8cf92");
    g.fillStyle = lg; g.fillRect(F.mx, F.my, F.mw, F.mh);
    drawPaperFibreTint(g, F);
    overlayTile(g, mottleTile(), F.w, F.h, F.w / 900, 0.26, "multiply", 51, 17);
    landPath(g, R); g.lineJoin = "round";
    [[16, "rgba(176, 120, 52, 0.12)"], [8, "rgba(176, 116, 48, 0.16)"], [3.4, "rgba(150, 96, 40, 0.22)"]].forEach(function (b) { g.lineWidth = b[0] * s; g.strokeStyle = b[1]; g.stroke(); });
    // desert stipple, Barbary to Egypt
    g.fillStyle = "rgba(120, 82, 40, 0.32)";
    for (var dots = 0, dt = 0; dots < 2600 && dt < 12000; dt++) {
      var lon = -9 + r() * 47, lat = 27.9 + r() * 4.2, pp = toPx(F, lon, lat);
      if (lat > 31.2 + (lon > 20 && lon < 26 ? 1.2 : 0) || Math.abs(lon - 31) < 0.55 + (lat > 30 ? (lat - 30) * 0.8 : 0)) continue;
      if (!mask.land(pp[0], pp[1]) || mask.near(pp[0], pp[1]) < 0.97) continue;
      g.beginPath(); g.arc(pp[0], pp[1], (0.35 + r() * 0.55) * s, 0, TAU); g.fill(); dots++;
    }
    g.restore();

    // Coast relief: short engraved strokes on the land side of every shore.
    g.lineCap = "round";
    R.forEach(function (ring) {
      var a = ring.pts, n = a.length / 2, sign = ring.area > 0 ? 1 : -1, acc = 0;
      if (Math.abs(ring.area) < 40 * s * s) return;
      for (var i = 0; i < n; i++) {
        var j = (i + 1) % n, x0 = a[i * 2], y0 = a[i * 2 + 1], x1 = a[j * 2], y1 = a[j * 2 + 1];
        var dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
        if (!L) continue;
        var nx = -dy / L * sign, ny = dx / L * sign;
        for (var t = (2.6 * s - acc); t < L; t += 2.6 * s) {
          var px = x0 + dx * t / L, py = y0 + dy * t / L, len = (1.6 + fbm(px * 0.02, py * 0.02, 2) * 4.5) * s;
          g.strokeStyle = "rgba(70, 46, 22, 0.3)"; g.lineWidth = 0.5 * s;
          g.beginPath(); g.moveTo(px + nx * 0.8 * s, py + ny * 0.8 * s); g.lineTo(px + nx * len, py + ny * len); g.stroke();
        }
        acc = (acc + L) % (2.6 * s);
      }
    });

    // Rivers, tapering towards their sources.
    g.strokeStyle = "rgba(44, 84, 90, 0.62)";
    GEO.RIVERS.forEach(function (rv) {
      var P = smoothPx(F, rv, 6);
      for (var i = 1; i < P.length; i++) {
        g.lineWidth = (0.45 + i / P.length * 0.9) * s;
        g.beginPath(); g.moveTo(P[i - 1][0], P[i - 1][1]); g.lineTo(P[i][0], P[i][1]); g.stroke();
      }
    });

    // Mountains: little hachured hills along each range, shaded to the east.
    GEO.MOUNTAINS.forEach(function (m, mi) {
      var P = smoothPx(F, m.pts, 10), step = 11.5 * s * m.s, acc = 0, rr = rng(100 + mi);
      for (var i = 1; i < P.length; i++) {
        var dx = P[i][0] - P[i - 1][0], dy = P[i][1] - P[i - 1][1], L = Math.hypot(dx, dy);
        for (var t = step - acc; t < L; t += step) {
          var rows = m.s > 0.9 ? [-1, 1] : [0];
          for (var q = 0; q < rows.length; q++) {
            var off = rows[q] * 4.2 * s * m.s + (rr() - 0.5) * 3 * s;
            var x = P[i - 1][0] + dx * t / L - dy / L * off, y = P[i - 1][1] + dy * t / L + dx / L * off;
            if (!mask.land(x, y)) continue;
            hill(g, x + (q ? 5 * s * m.s : 0), y, (9 + rr() * 4) * s * m.s, (4.2 + rr() * 2.6) * s * m.s, s);
          }
        }
        acc = (acc + L) % step;
      }
    });

    // Graticule every five degrees.
    g.strokeStyle = "rgba(60, 42, 24, 0.3)"; g.lineWidth = 0.7 * s;
    for (var lo = -25; lo <= 40; lo += 5) { var gx = toPx(F, lo, 40)[0]; g.beginPath(); g.moveTo(gx, F.my); g.lineTo(gx, F.my + F.mh); g.stroke(); }
    for (var la = 30; la <= 60; la += 5) { var gy = toPx(F, 0, la)[1]; g.beginPath(); g.moveTo(F.mx, gy); g.lineTo(F.mx + F.mw, gy); g.stroke(); }

    // The coastline itself: a fine, firm ink line.
    g.lineJoin = "round";
    landPath(g, R); g.strokeStyle = "rgba(48, 32, 18, 0.9)"; g.lineWidth = 0.95 * s; g.stroke();

    // Engraved ships in the empty ocean, and the scale of leagues.
    engravedShip(g, toPx(F, -21.2, 52.6), 1.25 * s, 1);
    engravedShip(g, toPx(F, -14.2, 33.2), 0.95 * s, -1);
    engravedShip(g, toPx(F, 22.6, 39.0), 0.55 * s, -1);
    scaleOfLeagues(g, F, -24.8, 30.2);

    // Wind roses (the big one with a fleur-de-lis).
    windRose(g, roses[0].at[0], roses[0].at[1], roses[0].r, s, true);
    windRose(g, roses[1].at[0], roses[1].at[1], roses[1].r, s, false);

    // Ports and capitals.
    GEO.PORTS.forEach(function (p) {
      var q = toPx(F, p[1], p[2]), kind = p[3];
      if (kind === "capital") {
        g.fillStyle = "rgba(156, 42, 31, 0.85)"; g.beginPath(); g.arc(q[0], q[1], 2.3 * s, 0, TAU); g.fill();
        g.strokeStyle = INK; g.lineWidth = 0.7 * s; g.beginPath(); g.arc(q[0], q[1], 3.6 * s, 0, TAU); g.stroke();
      } else if (kind === "port") {
        g.fillStyle = INK; g.beginPath(); g.arc(q[0], q[1], 1.9 * s, 0, TAU); g.fill();
        g.strokeStyle = INK; g.lineWidth = 0.6 * s; g.beginPath(); g.arc(q[0], q[1], 3.1 * s, 0, TAU); g.stroke();
      }
      var size = Math.max((kind === "capital" ? 8.6 : kind === "cape" || kind === "island" ? 7.2 : 7.8) * s, 7 * F.px), dx = 5.5 * s, dy = size * 0.35;
      var x = p[4] === "l" ? q[0] - dx : p[4] === "r" ? q[0] + dx : q[0], y = p[4] === "t" ? q[1] - 5 * s : p[4] === "b" ? q[1] + size + 3.4 * s : q[1] + dy;
      spacedText(g, kind === "capital" ? p[0].toUpperCase() : p[0], x, y, {
        size: kind === "capital" ? size * 0.86 : size, spacing: kind === "capital" ? 0.08 : 0.01, italic: kind === "cape" || kind === "island",
        align: p[4] === "l" ? "right" : p[4] === "r" ? "left" : "center", color: INK, halo: "rgba(236, 224, 192, 0.72)", haloWidth: 2.2 * s
      });
    });

    // Names of nations and seas.
    GEO.NAMES.forEach(function (t) {
      var q = toPx(F, t[1], t[2]), kind = t[5], sea = kind === "ocean" || kind === "sea" || kind === "gulf";
      spacedText(g, t[0], q[0], q[1], {
        size: Math.max(t[3] * s, (t[3] > 12 ? 11 : 7.5) * F.px), spacing: t[6], angle: t[4], italic: sea, middle: true,
        color: sea ? (kind === "gulf" ? "rgba(30, 62, 70, 0.8)" : "rgba(30, 60, 68, 0.78)") : kind === "isle" ? INK : "rgba(84, 52, 26, 0.72)",
        halo: sea ? "rgba(214, 214, 190, 0.5)" : "rgba(232, 214, 168, 0.55)", haloWidth: 2.2 * s
      });
    });

    // The battles: crossed swords in red ink and the date.
    Object.keys(GEO.SITES).forEach(function (id) {
      var st = GEO.SITES[id], q = toPx(F, st.site[0], st.site[1]);
      crossedSwords(g, q[0], q[1], 7.5 * s, s);
    });

    cartouche(g, F);
    g.restore();
  }

  function drawPaperFibreTint(g, F) {
    var r = rng(77);
    g.fillStyle = "rgba(150, 110, 50, 0.05)";
    for (var i = 0; i < 120; i++) {
      var x = F.mx + r() * F.mw, y = F.my + r() * F.mh, rad = (20 + r() * 80) * F.s;
      var gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, "rgba(170, 118, 54, 0.07)"); gr.addColorStop(1, "rgba(170, 118, 54, 0)");
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }

  function hill(g, x, y, w, h, s) {
    g.save();
    g.lineCap = "round"; g.lineJoin = "round";
    g.fillStyle = "rgba(236, 220, 176, 0.75)";
    g.beginPath(); g.moveTo(x - w / 2, y); g.quadraticCurveTo(x - w * 0.1, y - h * 1.25, x + w * 0.05, y - h); g.quadraticCurveTo(x + w * 0.25, y - h * 1.1, x + w / 2, y); g.closePath(); g.fill();
    // shade lines on the eastern flank
    g.strokeStyle = "rgba(70, 46, 22, 0.5)"; g.lineWidth = 0.45 * s;
    for (var k = 1; k <= 4; k++) {
      var t = k / 5, sx = x + w * 0.05 + (w * 0.45) * t, sy = y - h * (1 - t) * 0.95;
      g.beginPath(); g.moveTo(sx, sy + 0.4 * s); g.lineTo(sx - w * 0.12, y - 0.2 * s); g.stroke();
    }
    g.strokeStyle = "rgba(58, 38, 18, 0.85)"; g.lineWidth = 0.65 * s;
    g.beginPath(); g.moveTo(x - w / 2, y); g.quadraticCurveTo(x - w * 0.1, y - h * 1.25, x + w * 0.05, y - h); g.quadraticCurveTo(x + w * 0.25, y - h * 1.1, x + w / 2, y); g.stroke();
    g.restore();
  }

  function crossedSwords(g, x, y, r, s) {
    g.save(); g.translate(x, y);
    g.strokeStyle = RED_INK; g.fillStyle = RED_INK; g.lineCap = "round";
    [-1, 1].forEach(function (d) {
      g.save(); g.rotate(d * Math.PI / 4);
      g.lineWidth = 1.3 * s; g.beginPath(); g.moveTo(0, -r); g.lineTo(0, r * 0.62); g.stroke();
      g.lineWidth = 1.1 * s; g.beginPath(); g.moveTo(-r * 0.32, r * 0.55); g.lineTo(r * 0.32, r * 0.55); g.stroke();
      g.beginPath(); g.arc(0, r * 0.86, 1.2 * s, 0, TAU); g.fill();
      g.restore();
    });
    g.restore();
  }

  function windRose(g, x, y, R, s, grand) {
    g.save(); g.translate(x, y);
    // disc and rings
    var disc = g.createRadialGradient(0, 0, 0, 0, 0, R);
    disc.addColorStop(0, "rgba(244, 234, 206, 0.92)"); disc.addColorStop(1, "rgba(232, 218, 182, 0.88)");
    g.fillStyle = disc; g.beginPath(); g.arc(0, 0, R * 0.98, 0, TAU); g.fill();
    g.strokeStyle = INK; g.lineWidth = 1.1 * s; g.beginPath(); g.arc(0, 0, R * 0.98, 0, TAU); g.stroke();
    g.lineWidth = 0.6 * s; g.beginPath(); g.arc(0, 0, R * 0.9, 0, TAU); g.stroke();
    if (grand) {
      g.beginPath(); g.arc(0, 0, R * 0.8, 0, TAU); g.stroke();
      for (var d = 0; d < 360; d += 2) {
        var a = d * Math.PI / 180, l = d % 10 === 0 ? R * 0.1 : R * 0.05;
        g.lineWidth = (d % 10 === 0 ? 0.7 : 0.45) * s;
        g.beginPath(); g.moveTo(Math.cos(a) * R * 0.9, Math.sin(a) * R * 0.9); g.lineTo(Math.cos(a) * (R * 0.9 - l), Math.sin(a) * (R * 0.9 - l)); g.stroke();
      }
      // a band of red and teal checks between the rings
      for (var c = 0; c < 32; c++) {
        g.fillStyle = c % 2 ? "rgba(156, 42, 31, 0.55)" : "rgba(52, 92, 92, 0.45)";
        g.beginPath(); g.arc(0, 0, R * 0.8, c / 32 * TAU, (c + 1) / 32 * TAU); g.arc(0, 0, R * 0.76, (c + 1) / 32 * TAU, c / 32 * TAU, true); g.closePath(); g.fill();
      }
    }
    // the points: quarter winds, half winds, then the eight great winds
    [[1, 0.42, 0.05, "#a64a38"], [2, 0.6, 0.075, "#4f7258"], [4, 0.74, 0.1, "#3a2716"]].forEach(function (lvl) {
      for (var k = 0; k < 32; k++) {
        var lv = k % 8 === 0 ? 8 : k % 4 === 0 ? 4 : k % 2 === 0 ? 2 : 1;
        if (lv !== lvl[0]) continue;
        var a = k / 32 * TAU - Math.PI / 2, len = R * lvl[1], wid = R * lvl[2];
        for (var half = 0; half < 2; half++) {
          var side = half ? 1 : -1;
          g.beginPath(); g.moveTo(0, 0);
          g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
          g.lineTo(Math.cos(a + side * Math.PI / 2) * wid, Math.sin(a + side * Math.PI / 2) * wid);
          g.closePath();
          g.fillStyle = half ? lvl[3] : "#f3e8cc";
          g.fill(); g.strokeStyle = INK; g.lineWidth = 0.55 * s; g.stroke();
        }
      }
    });
    // the four great points again on top, longer, with N as a fleur-de-lis
    for (var q = 0; q < 4; q++) {
      var aa = q / 4 * TAU - Math.PI / 2, ln = R * (q === 0 ? 0.86 : 0.9), wd = R * 0.12;
      for (var h2 = 0; h2 < 2; h2++) {
        var sd = h2 ? 1 : -1;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(aa) * ln, Math.sin(aa) * ln);
        g.lineTo(Math.cos(aa + sd * Math.PI / 2) * wd, Math.sin(aa + sd * Math.PI / 2) * wd); g.closePath();
        g.fillStyle = h2 ? (q === 0 ? "#9c2a1f" : INK) : "#f6ecd2"; g.fill(); g.strokeStyle = INK; g.lineWidth = 0.6 * s; g.stroke();
      }
    }
    g.fillStyle = "#f3e8cc"; g.beginPath(); g.arc(0, 0, R * 0.06, 0, TAU); g.fill(); g.strokeStyle = INK; g.stroke();
    g.fillStyle = INK; g.beginPath(); g.arc(0, 0, R * 0.025, 0, TAU); g.fill();
    if (grand) {
      fleurDeLis(g, 0, -R * 1.02, R * 0.2, s);
      // a little cross for the east, as the old roses have
      g.strokeStyle = INK; g.lineWidth = 1.1 * s;
      g.beginPath(); g.moveTo(R * 1.02, -R * 0.07); g.lineTo(R * 1.02, R * 0.07); g.moveTo(R * 0.96, 0); g.lineTo(R * 1.1, 0); g.stroke();
      g.font = "italic " + (R * 0.13).toFixed(1) + "px " + SERIF; g.fillStyle = INK; g.textAlign = "center";
      g.fillText("S", 0, R * 1.13); g.fillText("W", -R * 1.1, R * 0.045);
    }
    g.restore();
  }

  function fleurDeLis(g, x, y, r, s) {
    g.save(); g.translate(x, y);
    g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = 0.6 * s;
    g.beginPath();
    g.moveTo(0, -r * 1.25);
    g.bezierCurveTo(r * 0.32, -r * 0.8, r * 0.3, -r * 0.3, 0, r * 0.15);
    g.bezierCurveTo(-r * 0.3, -r * 0.3, -r * 0.32, -r * 0.8, 0, -r * 1.25);
    g.fill();
    [-1, 1].forEach(function (d) {
      g.beginPath();
      g.moveTo(d * r * 0.12, -r * 0.05);
      g.bezierCurveTo(d * r * 0.5, -r * 0.65, d * r * 1.05, -r * 0.45, d * r * 0.85, -r * 0.05);
      g.bezierCurveTo(d * r * 0.72, r * 0.15, d * r * 0.5, r * 0.05, d * r * 0.62, -r * 0.2);
      g.bezierCurveTo(d * r * 0.4, -r * 0.2, d * r * 0.3, 0, d * r * 0.12, r * 0.2);
      g.closePath(); g.fill();
    });
    g.fillRect(-r * 0.45, r * 0.12, r * 0.9, r * 0.16);
    g.beginPath(); g.moveTo(-r * 0.12, r * 0.28); g.lineTo(0, r * 0.75); g.lineTo(r * 0.12, r * 0.28); g.fill();
    g.restore();
  }

  // A line engraving of a ship of the line under sail, with a little sea.
  function engravedShip(g, p, k, dir) {
    g.save(); g.translate(p[0], p[1]); g.scale(k * dir, k);
    g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "rgba(44, 32, 20, 0.82)"; g.fillStyle = "rgba(44, 32, 20, 0.82)";
    // hull
    g.beginPath(); g.moveTo(-34, -2); g.quadraticCurveTo(-30, 9, -14, 11); g.lineTo(20, 11); g.quadraticCurveTo(33, 8, 38, -5);
    g.lineTo(32, -3); g.quadraticCurveTo(0, 1, -30, -6); g.closePath();
    g.fillStyle = "rgba(236, 226, 196, 0.9)"; g.fill(); g.lineWidth = 0.9; g.stroke();
    g.lineWidth = 0.5;
    for (var hx = -26; hx < 30; hx += 2.2) { g.beginPath(); g.moveTo(hx, 1.5 + Math.abs(hx) * 0.02); g.lineTo(hx + 1.2, 10); g.stroke(); }
    g.fillStyle = "rgba(44, 32, 20, 0.9)";
    for (var gx = -22; gx < 26; gx += 5) { g.fillRect(gx, -1.6 + Math.abs(gx) * 0.03, 1.8, 1.4); }
    // bowsprit
    g.lineWidth = 0.8; g.beginPath(); g.moveTo(34, -4); g.lineTo(54, -14); g.stroke();
    // masts and sails
    [[-16, 40, 0.78], [3, 50, 1], [22, 42, 0.86]].forEach(function (m) {
      var x = m[0], hgt = m[1], wv = m[2];
      g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, -2); g.lineTo(x, -hgt - 6); g.stroke();
      [[0.1, 0.42, 13], [0.46, 0.72, 10], [0.75, 0.93, 7]].forEach(function (sl) {
        var y0 = -hgt * sl[1], y1 = -hgt * sl[0] - 3, w = sl[2] * wv * 1.25;
        g.beginPath(); g.moveTo(x - w, y0); g.lineTo(x + w, y0);
        g.quadraticCurveTo(x + w + 3, (y0 + y1) / 2, x + w * 0.92, y1);
        g.quadraticCurveTo(x, y1 + 2.5, x - w * 0.92, y1);
        g.quadraticCurveTo(x - w + 3, (y0 + y1) / 2, x - w, y0); g.closePath();
        g.fillStyle = "rgba(244, 236, 212, 0.95)"; g.fill(); g.lineWidth = 0.7; g.stroke();
        g.lineWidth = 0.35;
        for (var hh = 0.25; hh < 1; hh += 0.25) { var sx = x + w * (0.35 + hh * 0.6); g.beginPath(); g.moveTo(sx, y0 + 1); g.quadraticCurveTo(sx + 1.5, (y0 + y1) / 2, sx - 0.5, y1 - 0.5); g.stroke(); }
        g.lineWidth = 0.8; g.beginPath(); g.moveTo(x - w - 1, y0); g.lineTo(x + w + 1, y0); g.stroke();
      });
      g.fillStyle = "rgba(156, 42, 31, 0.9)";
      g.beginPath(); g.moveTo(x, -hgt - 6); g.quadraticCurveTo(x - 7, -hgt - 7, x - 13, -hgt - 4); g.lineTo(x, -hgt - 3); g.fill();
    });
    // jibs
    g.beginPath(); g.moveTo(26, -34); g.lineTo(52, -13); g.quadraticCurveTo(38, -12, 30, -6); g.closePath(); g.fillStyle = "rgba(244, 236, 212, 0.95)"; g.fill(); g.lineWidth = 0.7; g.stroke();
    // spanker and ensign at the stern
    g.beginPath(); g.moveTo(-17, -30); g.lineTo(-38, -8); g.lineTo(-17, -6); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "rgba(156, 42, 31, 0.85)"; g.fillRect(-46, -14, 8, 5);
    // the sea: a few engraved wave strokes
    g.lineWidth = 0.55; g.strokeStyle = "rgba(34, 66, 72, 0.7)";
    for (var wv2 = 0; wv2 < 9; wv2++) {
      var wx = -60 + wv2 * 15 + (wv2 % 2) * 5, wy = 12 + (wv2 % 3) * 3;
      g.beginPath(); g.moveTo(wx, wy); g.quadraticCurveTo(wx + 5, wy - 3, wx + 10, wy); g.stroke();
    }
    g.restore();
  }

  function scaleOfLeagues(g, F, lon, lat) {
    var s = F.s, p = toPx(F, lon, lat), pxPerDeg = (toPx(F, 0, lat - 0.5)[1] - toPx(F, 0, lat + 0.5)[1]);
    var len = pxPerDeg * 3, x = p[0], y = p[1]; // 60 marine leagues = 3 degrees of latitude
    g.save();
    spacedText(g, "Scale of Marine Leagues", x + len / 2, y - 9 * s, { size: 8 * s, italic: true, color: INK, spacing: 0.04 });
    g.strokeStyle = INK; g.lineWidth = 0.7 * s; g.strokeRect(x, y - 3.5 * s, len, 7 * s);
    for (var i = 0; i < 6; i++) { g.fillStyle = i % 2 ? "#f3e8cc" : INK; g.fillRect(x + len * i / 6, y - 3.5 * s, len / 6, 3.5 * s); g.fillStyle = i % 2 ? INK : "#f3e8cc"; g.fillRect(x + len * i / 6, y, len / 6, 3.5 * s); }
    g.strokeRect(x, y - 3.5 * s, len, 7 * s);
    g.font = (6.5 * s).toFixed(1) + "px " + SERIF; g.fillStyle = INK; g.textAlign = "center";
    for (var j = 0; j <= 6; j += 2) g.fillText(String(j * 10), x + len * j / 6, y + 11 * s);
    g.restore();
  }

  // The title piece in the empty interior of Russia, as old charts did.
  function cartouche(g, F) {
    var s = F.s, a = toPx(F, 28.9, 59.85), b = toPx(F, 41.3, 52.2);
    var x = a[0], y = a[1], w = b[0] - a[0], h = b[1] - a[1], cx = x + w / 2;
    g.save();
    // soft shadow and the sheet of the cartouche
    shadowOnly(g, 10 * s, "rgba(60, 36, 14, 0.35)", 2 * s, 3 * s, function () { g.fillStyle = "#000"; cartouchePath(g, x, y, w, h, s); g.fill(); });
    var bg = g.createLinearGradient(x, y, x + w, y + h);
    bg.addColorStop(0, "#f2e7c9"); bg.addColorStop(1, "#e6d5ac");
    g.fillStyle = bg; cartouchePath(g, x, y, w, h, s); g.fill();
    overlayTile(g, mottleTile(), F.w, F.h, F.w / 1300, 0.14, "multiply");
    g.strokeStyle = INK; g.lineWidth = 1.6 * s; cartouchePath(g, x, y, w, h, s); g.stroke();
    g.lineWidth = 0.6 * s; cartouchePath(g, x + 5 * s, y + 5 * s, w - 10 * s, h - 10 * s, s); g.stroke();
    // a cable border between the rules
    g.save(); cartouchePath(g, x + 2.5 * s, y + 2.5 * s, w - 5 * s, h - 5 * s, s); g.setLineDash([2.2 * s, 1.6 * s]); g.lineWidth = 1.5 * s; g.strokeStyle = "rgba(156, 112, 40, 0.75)"; g.stroke(); g.restore();
    // scrollwork at the sides
    [-1, 1].forEach(function (d) {
      var sx = d < 0 ? x : x + w, sy = y + h * 0.5;
      scroll(g, sx, sy, d, 14 * s, s);
    });
    // the Admiralty's fouled anchor
    fouledAnchor(g, cx, y + h * 0.2, h * 0.085, s);
    var t = y + h * 0.33;
    spacedText(g, "THE", cx, t, { size: 10 * s, spacing: 0.6, color: INK_SOFT });
    spacedText(g, "ADMIRALTY CHART", cx, t + 24 * s, { size: 19.5 * s, spacing: 0.16, color: INK, weight: "" });
    flourishRule(g, cx, t + 34 * s, w * 0.7, s);
    spacedText(g, "The Campaigns of", cx, t + 52 * s, { size: 12.5 * s, italic: true, color: INK, spacing: 0.02 });
    spacedText(g, "LORD NELSON", cx, t + 70 * s, { size: 14.5 * s, spacing: 0.3, color: "#7d2218" });
    spacedText(g, "in the Mediterranean, the Baltic & the Atlantic", cx, t + 85 * s, { size: 7.8 * s, italic: true, color: INK_SOFT, spacing: 0.02 });
    ribbon(g, cx, y + h * 0.9, w * 0.62, 15 * s, s, "1798 \u2013 1805");
    spacedText(g, "Published by Order of the Lords Commissioners of the Admiralty", cx, y + h + 10 * s, { size: 6.6 * s, italic: true, color: INK_SOFT, spacing: 0.02, halo: "rgba(232, 214, 168, 0.7)", haloWidth: 2 * s });
    g.restore();
  }
  function cartouchePath(g, x, y, w, h, s) {
    var c = Math.min(w, h) * 0.09;
    g.beginPath();
    g.moveTo(x + c, y); g.lineTo(x + w - c, y); g.arc(x + w, y, c, Math.PI, Math.PI / 2, true);
    g.lineTo(x + w, y + h - c); g.arc(x + w, y + h, c, -Math.PI / 2, Math.PI, true);
    g.lineTo(x + c, y + h); g.arc(x, y + h, c, 0, -Math.PI / 2, true);
    g.lineTo(x, y + c); g.arc(x, y, c, Math.PI / 2, 0, true);
    g.closePath();
  }
  function scroll(g, x, y, d, r, s) {
    g.save(); g.translate(x, y); g.scale(d, 1);
    g.strokeStyle = INK; g.lineWidth = 1 * s; g.fillStyle = "#efe2c0";
    [-1, 1].forEach(function (v) {
      g.beginPath(); g.moveTo(0, v * r * 0.2);
      g.bezierCurveTo(r * 0.9, v * r * 0.4, r * 1.2, v * r * 1.6, r * 0.4, v * r * 1.9);
      g.bezierCurveTo(-r * 0.2, v * r * 2.0, -r * 0.3, v * r * 1.35, r * 0.15, v * r * 1.3);
      g.stroke();
      g.beginPath(); g.arc(r * 0.3, v * r * 1.55, r * 0.22, 0, TAU); g.fill(); g.stroke();
    });
    g.beginPath(); g.ellipse(r * 0.15, 0, r * 0.32, r * 0.5, 0, 0, TAU); g.fill(); g.stroke();
    g.restore();
  }
  function flourishRule(g, cx, y, w, s) {
    g.save(); g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 0.7 * s;
    g.beginPath(); g.moveTo(cx - w / 2, y); g.quadraticCurveTo(cx - w / 4, y - 3 * s, cx - 7 * s, y); g.moveTo(cx + 7 * s, y); g.quadraticCurveTo(cx + w / 4, y - 3 * s, cx + w / 2, y); g.stroke();
    g.beginPath(); g.moveTo(cx, y - 3.4 * s); g.lineTo(cx + 4 * s, y); g.lineTo(cx, y + 3.4 * s); g.lineTo(cx - 4 * s, y); g.closePath(); g.fill();
    g.restore();
  }
  function ribbon(g, cx, y, w, h, s, text) {
    g.save();
    var tail = h * 0.9;
    g.fillStyle = "#8f2a1e"; g.strokeStyle = "#4a1610"; g.lineWidth = 0.7 * s;
    [-1, 1].forEach(function (d) {
      var ex = cx + d * w / 2;
      g.beginPath(); g.moveTo(ex - d * tail * 0.6, y - h * 0.25); g.lineTo(ex + d * tail, y - h * 0.25); g.lineTo(ex + d * tail * 0.6, y + h * 0.3); g.lineTo(ex + d * tail, y + h * 0.85); g.lineTo(ex - d * tail * 0.6, y + h * 0.85); g.closePath();
      g.fillStyle = "#6e1e15"; g.fill(); g.stroke();
    });
    g.beginPath(); g.moveTo(cx - w / 2, y - h / 2); g.quadraticCurveTo(cx, y - h * 0.8, cx + w / 2, y - h / 2); g.lineTo(cx + w / 2, y + h / 2); g.quadraticCurveTo(cx, y + h * 0.2, cx - w / 2, y + h / 2); g.closePath();
    var rg = g.createLinearGradient(0, y - h / 2, 0, y + h / 2); rg.addColorStop(0, "#b3392a"); rg.addColorStop(1, "#7e2419");
    g.fillStyle = rg; g.fill(); g.stroke();
    spacedText(g, text, cx, y + h * 0.12, { size: h * 0.62, spacing: 0.12, color: "#f6e7c2", italic: true });
    g.restore();
  }
  function fouledAnchor(g, x, y, r, s) {
    g.save(); g.translate(x, y); g.strokeStyle = INK; g.fillStyle = INK; g.lineCap = "round";
    g.lineWidth = 1.6 * s; g.beginPath(); g.moveTo(0, -r * 0.8); g.lineTo(0, r); g.stroke();
    g.lineWidth = 1.4 * s; g.beginPath(); g.moveTo(-r * 0.45, -r * 0.5); g.lineTo(r * 0.45, -r * 0.5); g.stroke();
    g.beginPath(); g.arc(0, -r * 0.92, r * 0.13, 0, TAU); g.lineWidth = 1 * s; g.stroke();
    g.lineWidth = 1.6 * s; g.beginPath(); g.arc(0, r * 0.25, r * 0.75, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    [-1, 1].forEach(function (d) { var ax = Math.cos(Math.PI * (d > 0 ? 0.15 : 0.85)) * r * 0.75, ay = r * 0.25 + Math.sin(Math.PI * 0.15) * r * 0.75; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + d * r * 0.18, ay - r * 0.28); g.lineTo(ax - d * r * 0.05, ay - r * 0.12); g.closePath(); g.fill(); });
    // the fouling cable
    g.strokeStyle = "rgba(122, 42, 26, 0.9)"; g.lineWidth = 0.9 * s;
    g.beginPath(); g.moveTo(r * 0.12, -r * 0.92); g.bezierCurveTo(r * 0.9, -r * 0.7, -r * 0.8, -r * 0.1, r * 0.25, r * 0.3); g.bezierCurveTo(r * 0.7, r * 0.5, r * 0.4, r * 0.9, -r * 0.3, r * 0.75); g.stroke();
    // a naval crown above
    g.translate(0, -r * 1.35); g.fillStyle = "rgba(156, 112, 40, 0.95)"; g.strokeStyle = INK; g.lineWidth = 0.6 * s;
    g.beginPath(); g.moveTo(-r * 0.5, r * 0.18); g.lineTo(r * 0.5, r * 0.18); g.lineTo(r * 0.56, -r * 0.08); g.lineTo(-r * 0.56, -r * 0.08); g.closePath(); g.fill(); g.stroke();
    for (var i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * r * 0.22, -r * 0.08); g.lineTo(i * r * 0.22 + (i % 2 ? 0 : 0), -r * (i % 2 ? 0.28 : 0.42)); g.stroke(); if (i % 2 === 0) { g.beginPath(); g.arc(i * r * 0.22, -r * 0.46, r * 0.06, 0, TAU); g.fill(); g.stroke(); } else { g.beginPath(); g.moveTo(i * r * 0.22 - r * 0.08, -r * 0.24); g.lineTo(i * r * 0.22, -r * 0.36); g.lineTo(i * r * 0.22 + r * 0.08, -r * 0.24); g.stroke(); } }
    g.restore();
  }

  // The border: a degree scale in black and white with the figures.
  function drawBorder(g, F) {
    var s = F.s, x0 = F.mx, y0 = F.my, x1 = F.mx + F.mw, y1 = F.my + F.mh, b = F.band;
    g.save();
    g.strokeStyle = INK; g.fillStyle = INK;
    g.lineWidth = 2.2 * s; g.strokeRect(x0 - b, y0 - b, F.mw + 2 * b, F.mh + 2 * b);
    g.lineWidth = 0.8 * s; g.strokeRect(x0 - b + 3.5 * s, y0 - b + 3.5 * s, F.mw + 2 * b - 7 * s, F.mh + 2 * b - 7 * s);
    g.lineWidth = 1.1 * s; g.strokeRect(x0, y0, F.mw, F.mh);
    var z = b * 0.24; // zebra band just outside the neatline
    g.lineWidth = 0.6 * s; g.strokeRect(x0 - z, y0 - z, F.mw + 2 * z, F.mh + 2 * z);
    var V = GEO.VIEW;
    for (var lon = Math.ceil(V.lon0); lon < V.lon1; lon++) {
      if ((lon & 1) === 0) continue;
      var a = toPx(F, lon, 40)[0], c = toPx(F, lon + 1, 40)[0];
      g.fillRect(a, y0 - z, c - a, z); g.fillRect(a, y1, c - a, z);
    }
    for (var lat = Math.ceil(V.lat1); lat < V.lat0; lat++) {
      if ((lat & 1) === 0) continue;
      var t = toPx(F, 0, lat + 1)[1], u = toPx(F, 0, Math.min(lat, V.lat0))[1];
      g.fillRect(x0 - z, t, z, u - t); g.fillRect(x1, t, z, u - t);
    }
    // figures every five degrees
    g.font = "italic " + (b * 0.42).toFixed(1) + "px " + SERIF; g.textAlign = "center"; g.textBaseline = "middle";
    for (var lo = -25; lo <= 40; lo += 5) {
      var px = toPx(F, lo, 40)[0], lbl = Math.abs(lo) + "\u00b0" + (lo < 0 ? " W" : lo > 0 ? " E" : "");
      g.fillText(lbl, px, y0 - b * 0.62); g.fillText(lbl, px, y1 + b * 0.62);
      g.lineWidth = 0.8 * s; g.beginPath(); g.moveTo(px, y0 - z); g.lineTo(px, y0 - b * 0.34); g.moveTo(px, y1 + z); g.lineTo(px, y1 + b * 0.34); g.stroke();
    }
    for (var la = 30; la <= 60; la += 5) {
      var py = toPx(F, 0, la)[1];
      [[x0 - b * 0.62, -90], [x1 + b * 0.62, 90]].forEach(function (e) { g.save(); g.translate(e[0], py); g.rotate(e[1] * Math.PI / 180); g.fillText(la + "\u00b0 N", 0, 0); g.restore(); });
      g.beginPath(); g.moveTo(x0 - z, py); g.lineTo(x0 - b * 0.34, py); g.moveTo(x1 + z, py); g.lineTo(x1 + b * 0.34, py); g.stroke();
    }
    // corner ornaments
    [[x0 - b, y0 - b], [x1, y0 - b], [x0 - b, y1], [x1, y1]].forEach(function (c) {
      g.fillStyle = "#efe2c0"; g.fillRect(c[0], c[1], b, b); g.strokeRect(c[0], c[1], b, b);
      g.save(); g.translate(c[0] + b / 2, c[1] + b / 2);
      for (var i = 0; i < 8; i++) {
        var aa = i / 8 * TAU, l = i % 2 ? b * 0.22 : b * 0.38;
        g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(aa - 0.25) * b * 0.08, Math.sin(aa - 0.25) * b * 0.08); g.lineTo(Math.cos(aa) * l, Math.sin(aa) * l); g.lineTo(Math.cos(aa + 0.25) * b * 0.08, Math.sin(aa + 0.25) * b * 0.08); g.closePath();
        g.fillStyle = i % 2 ? "#9c2a1f" : INK; g.fill();
      }
      g.restore();
    });
    g.restore();
  }

  // The whole sheet (paper, map, border, wear) at a given width in device pixels.
  function renderChartSheet(w, px) {
    var F = chartFrame(w, px), c = mk(F.w, F.h), g = c.getContext("2d");
    var curl = Math.round(w * 0.03);
    var outline = paperOutline(F, curl);
    var R = projectedRings(F), mask = makeMask(F, R);
    drawPaper(g, F, outline);
    drawMap(g, F, R, mask);
    drawBorder(g, F);
    drawWear(g, F, outline);
    return { canvas: c, frame: F, outline: outline, curl: curl };
  }

  // ---------- desk and instruments ----------

  // Mahogany: planks of figured grain, darkened and polished.
  function renderDesk(w, h) {
    var lw = Math.ceil(w / 2), lh = Math.ceil(h / 2), lo = mk(lw, lh), lg = lo.getContext("2d");
    var img = lg.createImageData(lw, lh), D = img.data, planks = 4, ph = lh / planks;
    for (var y = 0; y < lh; y++) {
      var pk = Math.floor(y / ph), py = y - pk * ph, seed = pk * 17.3;
      for (var x = 0; x < lw; x++) {
        var u = x / lw, warp = fbm(u * 3 + seed, py / ph * 1.5 + seed, 3);
        var band = Math.sin((py / ph * 9 + warp * 7 + u * 1.3 + seed) * Math.PI);
        var fine = vnoise(u * 600 + seed * 3, py * 0.9);
        var figure = fbm(u * 14 + seed, py / ph * 2.2, 2);
        var v = 0.5 + band * 0.22 + (fine - 0.5) * 0.18 + (figure - 0.5) * 0.35;
        var edge = Math.min(py, ph - py) < 1.2 ? 0.35 : 1;
        var k = (y * lw + x) * 4;
        D[k] = clamp((74 + v * 70) * edge, 0, 255);
        D[k + 1] = clamp((30 + v * 30) * edge, 0, 255);
        D[k + 2] = clamp((18 + v * 18) * edge, 0, 255);
        D[k + 3] = 255;
      }
    }
    lg.putImageData(img, 0, 0);
    var c = mk(w, h), g = c.getContext("2d");
    g.imageSmoothingEnabled = true; g.drawImage(lo, 0, 0, w, h);
    // fine pores along the grain at full size
    var r = rng(3);
    g.lineCap = "round";
    for (var i = 0; i < w * h / 900; i++) {
      var x0 = r() * w, y0 = r() * h, l = 6 + r() * 40;
      g.strokeStyle = r() < 0.6 ? "rgba(20, 6, 2, 0.22)" : "rgba(170, 90, 50, 0.08)";
      g.lineWidth = 0.6 + r() * 0.6;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + l, y0 + (r() - 0.5) * 1.5); g.stroke();
    }
    // plank seams
    for (var p = 1; p < planks; p++) {
      var sy = p * h / planks;
      g.fillStyle = "rgba(8, 2, 0, 0.7)"; g.fillRect(0, sy - 1.5, w, 2.4);
      g.fillStyle = "rgba(200, 120, 70, 0.12)"; g.fillRect(0, sy + 1, w, 1);
    }
    overlayTile(g, mottleTile(), w, h, w / 500, 0.25, "multiply");
    return c;
  }

  function brassStops(gr, dark) {
    gr.addColorStop(0, dark ? "#3c260a" : "#5a3d12");
    gr.addColorStop(0.18, "#a77c2e"); gr.addColorStop(0.34, "#f4d88e"); gr.addColorStop(0.42, "#fff2c4");
    gr.addColorStop(0.55, "#c89a42"); gr.addColorStop(0.8, "#7a5418"); gr.addColorStop(1, dark ? "#2e1c06" : "#4a3010");
    return gr;
  }
  // A cylinder along x, lit from above: a vertical gradient across its width.
  function cylinder(g, x0, x1, cy, d, kind) {
    var gr = g.createLinearGradient(0, cy - d / 2, 0, cy + d / 2);
    if (kind === "brass") brassStops(gr);
    else if (kind === "leather") { gr.addColorStop(0, "#2a140a"); gr.addColorStop(0.25, "#6e3a1c"); gr.addColorStop(0.38, "#9a5a2e"); gr.addColorStop(0.55, "#552a12"); gr.addColorStop(1, "#1a0a04"); }
    else if (kind === "paper") { gr.addColorStop(0, "#8a7350"); gr.addColorStop(0.3, "#efe2c2"); gr.addColorStop(0.45, "#fbf2da"); gr.addColorStop(0.75, "#c9b38a"); gr.addColorStop(1, "#6a5438"); }
    else { gr.addColorStop(0, "#111"); gr.addColorStop(0.35, "#444"); gr.addColorStop(1, "#000"); }
    g.fillStyle = gr; g.fillRect(x0, cy - d / 2, x1 - x0, d);
  }
  function ring(g, x, cy, d, wdt) { cylinder(g, x - wdt / 2, x + wdt / 2, cy, d, "brass"); g.fillStyle = "rgba(30, 16, 4, 0.5)"; g.fillRect(x + wdt / 2 - 1, cy - d / 2, 1.2, d); }

  // Each instrument: a body canvas and a soft shadow canvas of its shape.
  function prop(w, h, draw) {
    var body = mk(w, h), g = body.getContext("2d");
    draw(g, w, h);
    var pad = Math.round(Math.max(w, h) * 0.08), sh = mk(w + pad * 2, h + pad * 2), sg = sh.getContext("2d");
    shadowOnly(sg, pad * 0.55, "rgba(0, 0, 0, 0.9)", 0, 0, function () { sg.drawImage(body, pad, pad); });
    return { body: body, shadow: sh, pad: pad };
  }

  function drawTelescope(g, w, h) {
    var cy = h / 2, d = h * 0.9;
    cylinder(g, 0, w * 0.5, cy, d, "leather");
    // stitching and the leather's grain
    g.strokeStyle = "rgba(230, 190, 130, 0.35)"; g.lineWidth = Math.max(1, h * 0.02); g.setLineDash([h * 0.06, h * 0.05]);
    g.beginPath(); g.moveTo(0, cy + d * 0.22); g.lineTo(w * 0.5, cy + d * 0.22); g.stroke(); g.setLineDash([]);
    overlayTile(g, grainTile(), w * 0.5, h, 0.5, 0.12, "overlay");
    cylinder(g, w * 0.5, w * 0.72, cy, d * 0.74, "brass");
    cylinder(g, w * 0.72, w * 0.88, cy, d * 0.6, "brass");
    cylinder(g, w * 0.88, w * 0.985, cy, d * 0.46, "brass");
    ring(g, w * 0.03, cy, d, h * 0.12); ring(g, w * 0.5, cy, d * 0.98, h * 0.16);
    ring(g, w * 0.72, cy, d * 0.8, h * 0.1); ring(g, w * 0.88, cy, d * 0.66, h * 0.09); ring(g, w * 0.985, cy, d * 0.52, h * 0.06);
    // engraved maker's line on the first draw
    g.font = "italic " + (h * 0.13).toFixed(1) + "px " + SERIF; g.fillStyle = "rgba(60, 36, 8, 0.55)";
    g.fillText("Dollond \u00b7 London", w * 0.55, cy + h * 0.2);
    // the eyepiece's glass
    g.fillStyle = "#1a1612"; g.beginPath(); g.ellipse(w * 0.992, cy, h * 0.04, d * 0.17, 0, 0, TAU); g.fill();
  }

  function drawCompass(g, w) {
    var c = w / 2, R = w * 0.48;
    // box of the case: brass bowl with a knurled rim
    var gr = g.createRadialGradient(c + R * 0.35, c - R * 0.35, R * 0.1, c, c, R);
    gr.addColorStop(0, "#fff0b8"); gr.addColorStop(0.35, "#d8ae55"); gr.addColorStop(0.75, "#8a6020"); gr.addColorStop(1, "#3a2408");
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, R, 0, TAU); g.fill();
    g.strokeStyle = "rgba(50, 30, 6, 0.6)"; g.lineWidth = Math.max(1, R * 0.008);
    for (var i = 0; i < 180; i++) { var a = i / 180 * TAU; g.beginPath(); g.moveTo(c + Math.cos(a) * R * 0.94, c + Math.sin(a) * R * 0.94); g.lineTo(c + Math.cos(a) * R, c + Math.sin(a) * R); g.stroke(); }
    var gr2 = g.createLinearGradient(c - R, c - R, c + R, c + R); brassStops(gr2, true);
    g.fillStyle = gr2; g.beginPath(); g.arc(c, c, R * 0.88, 0, TAU); g.fill();
    g.fillStyle = "#2a1a08"; g.beginPath(); g.arc(c, c, R * 0.8, 0, TAU); g.fill();
    // the card
    var card = g.createRadialGradient(c, c, 0, c, c, R * 0.78);
    card.addColorStop(0, "#f6ecd2"); card.addColorStop(1, "#d9c497");
    g.fillStyle = card; g.beginPath(); g.arc(c, c, R * 0.78, 0, TAU); g.fill();
    g.strokeStyle = INK; g.lineWidth = R * 0.008;
    for (var d = 0; d < 360; d += 5) { var aa = d * Math.PI / 180; var l = d % 30 === 0 ? 0.09 : 0.045; g.beginPath(); g.moveTo(c + Math.cos(aa) * R * 0.76, c + Math.sin(aa) * R * 0.76); g.lineTo(c + Math.cos(aa) * R * (0.76 - l), c + Math.sin(aa) * R * (0.76 - l)); g.stroke(); }
    g.font = "italic " + (R * 0.07).toFixed(1) + "px " + SERIF; g.fillStyle = INK; g.textAlign = "center"; g.textBaseline = "middle";
    for (var n = 30; n < 360; n += 30) { if (n % 90 === 0) continue; var an = n * Math.PI / 180 - Math.PI / 2; g.fillText(String(n), c + Math.cos(an) * R * 0.6, c + Math.sin(an) * R * 0.6); }
    windRose(g, c, c, R * 0.5, R * 0.006, false);
    g.font = (R * 0.11).toFixed(1) + "px " + SERIF;
    [["N", 0], ["E", 90], ["S", 180], ["W", 270]].forEach(function (q) { var a2 = q[1] * Math.PI / 180 - Math.PI / 2; g.fillStyle = q[0] === "N" ? "#8e2418" : INK; g.fillText(q[0], c + Math.cos(a2) * R * 0.62, c + Math.sin(a2) * R * 0.62); });
    // the needle, a little off north
    g.save(); g.translate(c, c); g.rotate(-0.12);
    var nl = R * 0.66, nw = R * 0.055;
    g.shadowColor = "rgba(0,0,0,0.45)"; g.shadowBlur = R * 0.03; g.shadowOffsetX = -R * 0.02; g.shadowOffsetY = R * 0.03;
    g.fillStyle = "#26303a"; g.beginPath(); g.moveTo(0, -nl); g.lineTo(nw, 0); g.lineTo(0, nl); g.lineTo(-nw, 0); g.closePath(); g.fill();
    g.shadowColor = "transparent";
    g.fillStyle = "#8e2418"; g.beginPath(); g.moveTo(0, -nl); g.lineTo(nw, 0); g.lineTo(-nw, 0); g.closePath(); g.fill();
    g.fillStyle = "rgba(255,255,255,0.25)"; g.beginPath(); g.moveTo(0, -nl); g.lineTo(nw, 0); g.lineTo(0, 0); g.closePath(); g.fill();
    var cap = g.createRadialGradient(-R * 0.01, -R * 0.01, 0, 0, 0, R * 0.05); brassStops(cap);
    g.fillStyle = cap; g.beginPath(); g.arc(0, 0, R * 0.05, 0, TAU); g.fill();
    g.restore();
    // glass: a sheen and the candle's reflection
    var gl = g.createLinearGradient(c - R, c - R, c + R, c + R);
    gl.addColorStop(0, "rgba(255,255,255,0.0)"); gl.addColorStop(0.45, "rgba(255,255,255,0.05)"); gl.addColorStop(0.6, "rgba(255,255,255,0.16)"); gl.addColorStop(0.7, "rgba(255,255,255,0.02)");
    g.fillStyle = gl; g.beginPath(); g.arc(c, c, R * 0.8, 0, TAU); g.fill();
    g.fillStyle = "rgba(255, 236, 190, 0.55)"; g.beginPath(); g.ellipse(c + R * 0.42, c - R * 0.4, R * 0.1, R * 0.045, -0.8, 0, TAU); g.fill();
    g.strokeStyle = "rgba(255, 245, 220, 0.5)"; g.lineWidth = R * 0.015; g.beginPath(); g.arc(c, c, R * 0.74, -1.3, -0.2); g.stroke();
  }

  function drawDividers(g, w, h) {
    var hx = w * 0.5, hy = h * 0.09, spread = w * 0.42;
    g.lineCap = "round";
    [-1, 1].forEach(function (s) {
      var tx = hx + s * spread, ty = h * 0.98;
      // tapering brass leg with a steel point
      var ang = Math.atan2(ty - hy, tx - hx), len = Math.hypot(tx - hx, ty - hy);
      g.save(); g.translate(hx, hy); g.rotate(ang);
      var gr = g.createLinearGradient(0, -h * 0.03, 0, h * 0.03); brassStops(gr);
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(0, -w * 0.05); g.lineTo(len * 0.8, -w * 0.018); g.lineTo(len * 0.8, w * 0.018); g.lineTo(0, w * 0.05); g.closePath(); g.fill();
      var st = g.createLinearGradient(0, -w * 0.02, 0, w * 0.02); st.addColorStop(0, "#4a5058"); st.addColorStop(0.4, "#e8eef2"); st.addColorStop(1, "#30343a");
      g.fillStyle = st; g.beginPath(); g.moveTo(len * 0.79, -w * 0.017); g.lineTo(len, 0); g.lineTo(len * 0.79, w * 0.017); g.closePath(); g.fill();
      g.restore();
    });
    var cap = g.createRadialGradient(hx + w * 0.03, hy - w * 0.03, 0, hx, hy, w * 0.11); brassStops(cap);
    g.fillStyle = cap; g.beginPath(); g.arc(hx, hy, w * 0.1, 0, TAU); g.fill();
    g.fillStyle = "#3a2408"; g.beginPath(); g.arc(hx, hy, w * 0.025, 0, TAU); g.fill();
  }

  // The chamberstick: dish, candle (a good way burnt down), drips, wick.
  function drawCandle(g, w, h) {
    var cx = w * 0.5, dy = h * 0.78, dr = w * 0.46;
    // finger ring
    g.strokeStyle = "#6a4510"; g.lineWidth = w * 0.05;
    g.beginPath(); g.ellipse(cx - dr * 1.0, dy + dr * 0.06, dr * 0.2, dr * 0.13, 0, 0, TAU); g.stroke();
    var rg = g.createLinearGradient(0, dy - dr * 0.2, 0, dy + dr * 0.25); brassStops(rg);
    g.strokeStyle = rg; g.lineWidth = w * 0.03; g.stroke();
    // dish
    var dg = g.createRadialGradient(cx + dr * 0.3, dy - dr * 0.2, dr * 0.05, cx, dy, dr);
    dg.addColorStop(0, "#fff0b8"); dg.addColorStop(0.3, "#d6aa50"); dg.addColorStop(0.75, "#8a5e1e"); dg.addColorStop(1, "#3a2408");
    g.fillStyle = dg; g.beginPath(); g.ellipse(cx, dy, dr, dr * 0.42, 0, 0, TAU); g.fill();
    g.fillStyle = "rgba(40, 22, 4, 0.35)"; g.beginPath(); g.ellipse(cx, dy + dr * 0.03, dr * 0.8, dr * 0.32, 0, 0, TAU); g.fill();
    var dg2 = g.createRadialGradient(cx + dr * 0.2, dy - dr * 0.1, 0, cx, dy, dr * 0.8);
    dg2.addColorStop(0, "#f8dc8e"); dg2.addColorStop(0.6, "#a9792c"); dg2.addColorStop(1, "#5a3c10");
    g.fillStyle = dg2; g.beginPath(); g.ellipse(cx, dy + dr * 0.02, dr * 0.76, dr * 0.3, 0, 0, TAU); g.fill();
    // a puddle of old wax in the dish
    g.fillStyle = "rgba(244, 234, 210, 0.92)"; g.beginPath(); g.ellipse(cx + dr * 0.1, dy + dr * 0.05, dr * 0.34, dr * 0.13, 0.1, 0, TAU); g.fill();
    // socket
    var sg = g.createLinearGradient(cx - w * 0.12, 0, cx + w * 0.12, 0); brassStops(sg);
    g.fillStyle = sg; g.fillRect(cx - w * 0.12, dy - h * 0.06, w * 0.24, h * 0.06);
    g.beginPath(); g.ellipse(cx, dy, w * 0.12, w * 0.04, 0, 0, TAU); g.fill();
    // the candle
    var top = h * 0.2, cw = w * 0.17;
    var cg = g.createLinearGradient(cx - cw / 2, 0, cx + cw / 2, 0);
    cg.addColorStop(0, "#b9a684"); cg.addColorStop(0.3, "#efe4c8"); cg.addColorStop(0.55, "#fff8e6"); cg.addColorStop(0.8, "#e9dcbc"); cg.addColorStop(1, "#a99470");
    g.fillStyle = cg; g.fillRect(cx - cw / 2, top, cw, dy - h * 0.05 - top);
    // warm glow down from the flame
    var glow = g.createLinearGradient(0, top, 0, top + h * 0.25);
    glow.addColorStop(0, "rgba(255, 190, 90, 0.55)"); glow.addColorStop(1, "rgba(255, 190, 90, 0)");
    g.fillStyle = glow; g.fillRect(cx - cw / 2, top, cw, h * 0.25);
    // drips
    var r = rng(41);
    for (var i = 0; i < 6; i++) {
      var x = cx - cw / 2 + r() * cw, len = h * (0.05 + r() * 0.22), wd = cw * (0.1 + r() * 0.12);
      g.fillStyle = "rgba(250, 242, 222, 0.95)";
      g.beginPath(); g.moveTo(x - wd / 2, top); g.lineTo(x - wd * 0.4, top + len); g.arc(x, top + len, wd * 0.45, Math.PI, 0, true); g.lineTo(x + wd / 2, top); g.closePath(); g.fill();
      g.fillStyle = "rgba(120, 100, 70, 0.2)"; g.fillRect(x + wd * 0.25, top, wd * 0.15, len);
    }
    // the hollow top with its pool of wax
    g.fillStyle = "#e8dcbc"; g.beginPath(); g.ellipse(cx, top, cw / 2, cw * 0.18, 0, 0, TAU); g.fill();
    g.fillStyle = "rgba(255, 220, 150, 0.9)"; g.beginPath(); g.ellipse(cx, top + cw * 0.02, cw * 0.36, cw * 0.11, 0, 0, TAU); g.fill();
    g.strokeStyle = "#1a1008"; g.lineWidth = Math.max(1.2, w * 0.012); g.beginPath(); g.moveTo(cx, top); g.quadraticCurveTo(cx + w * 0.006, top - h * 0.03, cx - w * 0.008, top - h * 0.045); g.stroke();
  }

  // A heavy cut-glass inkwell with a brass collar and its lid thrown back.
  function drawInkwell(g, w) {
    var c = w / 2, R = w * 0.4, cy = c + w * 0.05;
    // the glass body: ink dark inside, the cut facets catching light
    var body = g.createRadialGradient(c - R * 0.2, cy + R * 0.2, R * 0.2, c, cy, R);
    body.addColorStop(0, "rgba(16, 20, 34, 0.95)"); body.addColorStop(0.62, "rgba(30, 40, 52, 0.92)");
    body.addColorStop(0.85, "rgba(150, 170, 170, 0.75)"); body.addColorStop(1, "rgba(230, 240, 235, 0.9)");
    g.fillStyle = body; g.beginPath(); g.arc(c, cy, R, 0, TAU); g.fill();
    g.strokeStyle = "rgba(255, 255, 255, 0.22)"; g.lineWidth = Math.max(1, R * 0.015);
    for (var i = 0; i < 12; i++) { var a = i / 12 * TAU; g.beginPath(); g.moveTo(c + Math.cos(a) * R * 0.5, cy + Math.sin(a) * R * 0.5); g.lineTo(c + Math.cos(a) * R * 0.98, cy + Math.sin(a) * R * 0.98); g.stroke(); }
    g.strokeStyle = "rgba(255, 246, 220, 0.75)"; g.lineWidth = R * 0.05;
    g.beginPath(); g.arc(c, cy, R * 0.93, -1.25, -0.25); g.stroke();
    g.strokeStyle = "rgba(255, 220, 160, 0.35)"; g.lineWidth = R * 0.03;
    g.beginPath(); g.arc(c, cy, R * 0.8, 2.0, 2.9); g.stroke();
    // brass collar and the ink in the neck
    var col = g.createLinearGradient(c - R * 0.4, cy - R * 0.4, c + R * 0.4, cy + R * 0.4); brassStops(col);
    g.fillStyle = col; g.beginPath(); g.arc(c, cy, R * 0.4, 0, TAU); g.fill();
    var ink = g.createRadialGradient(c + R * 0.05, cy - R * 0.05, 0, c, cy, R * 0.28);
    ink.addColorStop(0, "#151a2c"); ink.addColorStop(0.8, "#05060c"); ink.addColorStop(1, "#000");
    g.fillStyle = ink; g.beginPath(); g.arc(c, cy, R * 0.28, 0, TAU); g.fill();
    g.fillStyle = "rgba(255, 228, 180, 0.7)"; g.beginPath(); g.ellipse(c + R * 0.1, cy - R * 0.1, R * 0.07, R * 0.03, -0.7, 0, TAU); g.fill();
    // the lid, open on its hinge
    var hx = c + R * 0.3, hy = cy - R * 0.32;
    g.fillStyle = "#4a3008"; g.fillRect(hx - R * 0.06, hy - R * 0.06, R * 0.12, R * 0.12);
    var lid = g.createRadialGradient(hx + R * 0.35, hy - R * 0.45, R * 0.02, hx + R * 0.3, hy - R * 0.38, R * 0.38); brassStops(lid);
    g.fillStyle = lid; g.beginPath(); g.ellipse(hx + R * 0.3, hy - R * 0.38, R * 0.36, R * 0.22, -0.65, 0, TAU); g.fill();
    g.strokeStyle = "rgba(60, 36, 4, 0.6)"; g.lineWidth = R * 0.02; g.stroke();
  }
  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  // A goose quill: a pale shaft with vanes of fine barbs, darker at the tip.
  function drawQuill(g, w, h) {
    var r = rng(9), cy = h * 0.55;
    function shaftY(x) { return cy - Math.sin(x / w * Math.PI) * h * 0.12; }
    g.lineCap = "round";
    for (var x = w * 0.28; x < w * 0.99; x += Math.max(1, w * 0.0035)) {
      var t = (x - w * 0.28) / (w * 0.71), y = shaftY(x);
      var top = h * 0.42 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.55) * (1 - Math.pow(t, 6)) + h * 0.03;
      var bot = h * 0.2 * Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.6) * (1 - Math.pow(t, 5)) + h * 0.02;
      var shade = t > 0.85 ? 0.6 : 1, gap = r() < 0.03;
      if (gap) continue;
      g.strokeStyle = "rgba(" + Math.round(236 * shade) + "," + Math.round(228 * shade) + "," + Math.round(210 * shade) + ",0.9)";
      g.lineWidth = Math.max(0.8, w * 0.0025);
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + w * 0.02, y - top * 0.6, x + w * 0.05, y - top); g.stroke();
      g.strokeStyle = "rgba(" + Math.round(200 * shade) + "," + Math.round(190 * shade) + "," + Math.round(172 * shade) + ",0.9)";
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + w * 0.02, y + bot * 0.6, x + w * 0.045, y + bot); g.stroke();
    }
    // the shaft and the cut nib
    g.strokeStyle = "#f4ecd8"; g.lineWidth = Math.max(1.5, h * 0.035);
    g.beginPath(); g.moveTo(w * 0.04, shaftY(w * 0.04)); for (var xx = w * 0.04; xx <= w; xx += w * 0.02) g.lineTo(xx, shaftY(xx)); g.stroke();
    g.strokeStyle = "rgba(150, 130, 100, 0.6)"; g.lineWidth = Math.max(0.6, h * 0.01);
    g.beginPath(); g.moveTo(w * 0.04, shaftY(w * 0.04) + h * 0.012); for (var x2 = w * 0.04; x2 <= w; x2 += w * 0.02) g.lineTo(x2, shaftY(x2) + h * 0.012); g.stroke();
    g.fillStyle = "#1a1410"; g.beginPath(); g.moveTo(0, shaftY(0)); g.lineTo(w * 0.05, shaftY(w * 0.05) - h * 0.02); g.lineTo(w * 0.05, shaftY(w * 0.05) + h * 0.02); g.closePath(); g.fill();
  }

  // The spare chart, rolled and tied with a red tape; its end shows the spiral.
  function drawScroll(g, w, h) {
    var cy = h / 2, d = h * 0.86;
    cylinder(g, 0, w - d * 0.2, cy, d, "paper");
    overlayTile(g, mottleTile(), w, h, 0.6, 0.2, "multiply");
    // a glimpse of the chart printed on it
    g.strokeStyle = "rgba(70, 50, 30, 0.25)"; g.lineWidth = 1;
    for (var x = w * 0.08; x < w * 0.9; x += w * 0.09) { g.beginPath(); g.moveTo(x, cy - d / 2); g.lineTo(x + d * 0.08, cy + d / 2); g.stroke(); }
    // tape
    g.fillStyle = "#8c2318"; g.fillRect(w * 0.62, cy - d / 2, h * 0.14, d);
    g.fillStyle = "rgba(255,255,255,0.15)"; g.fillRect(w * 0.62, cy - d * 0.3, h * 0.14, d * 0.12);
    // the end
    var ex = w - d * 0.22;
    var eg = g.createRadialGradient(ex, cy, 0, ex, cy, d / 2);
    eg.addColorStop(0, "#5a4530"); eg.addColorStop(0.2, "#d8c59c"); eg.addColorStop(1, "#b39a6c");
    g.fillStyle = eg; g.beginPath(); g.ellipse(ex, cy, d * 0.2, d / 2, 0, 0, TAU); g.fill();
    g.strokeStyle = "rgba(90, 66, 40, 0.7)"; g.lineWidth = 1;
    g.beginPath();
    for (var a = 0; a < TAU * 5; a += 0.1) { var rr = d * 0.06 + a / (TAU * 5) * d * 0.42; var px = ex + Math.cos(a) * rr * 0.4, py = cy + Math.sin(a) * rr; if (a) g.lineTo(px, py); else g.moveTo(px, py); }
    g.stroke();
  }

  // The red wax seal: an uneven pool of wax, a raised rim and the fouled anchor.
  function drawSeal(g, w, opts) {
    var c = w / 2, R = w * 0.4, r = rng(opts && opts.seed || 3), grey = opts && opts.grey;
    var base = grey ? [120, 100, 92] : [150, 26, 20];
    g.save();
    g.beginPath();
    for (var i = 0; i <= 40; i++) { var a = i / 40 * TAU, rr = R * (1.08 + (r() - 0.5) * 0.12 + Math.sin(a * 3) * 0.03); if (i) g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); else g.moveTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); }
    g.closePath();
    var gr = g.createRadialGradient(c - R * 0.3, c - R * 0.35, R * 0.1, c, c, R * 1.2);
    gr.addColorStop(0, "rgb(" + (base[0] + 70) + "," + (base[1] + 40) + "," + (base[2] + 34) + ")");
    gr.addColorStop(0.5, "rgb(" + base.join(",") + ")"); gr.addColorStop(1, "rgb(" + Math.round(base[0] * 0.45) + "," + Math.round(base[1] * 0.45) + "," + Math.round(base[2] * 0.45) + ")");
    g.fillStyle = gr; g.fill();
    // the stamped disc
    g.strokeStyle = "rgba(0,0,0,0.35)"; g.lineWidth = R * 0.08; g.beginPath(); g.arc(c + R * 0.02, c + R * 0.03, R * 0.74, 0, TAU); g.stroke();
    g.strokeStyle = "rgba(255, 190, 170, 0.35)"; g.lineWidth = R * 0.05; g.beginPath(); g.arc(c - R * 0.02, c - R * 0.02, R * 0.74, 0, TAU); g.stroke();
    g.fillStyle = "rgba(0,0,0,0.12)"; g.beginPath(); g.arc(c, c, R * 0.7, 0, TAU); g.fill();
    // anchor in relief: a dark offset under a lighter face
    [[R * 0.025, "rgba(40, 0, 0, 0.55)"], [-R * 0.02, "rgba(255, 170, 150, 0.45)"]].forEach(function (L) {
      g.save(); g.translate(c + L[0], c + L[0]); g.strokeStyle = L[1]; g.lineWidth = R * 0.075; g.lineCap = "round";
      g.beginPath(); g.moveTo(0, -R * 0.42); g.lineTo(0, R * 0.42); g.moveTo(-R * 0.2, -R * 0.26); g.lineTo(R * 0.2, -R * 0.26); g.stroke();
      g.beginPath(); g.arc(0, R * 0.05, R * 0.36, Math.PI * 0.2, Math.PI * 0.8); g.stroke();
      g.beginPath(); g.arc(0, -R * 0.5, R * 0.08, 0, TAU); g.stroke();
      g.restore();
    });
    // dots around the rim
    g.fillStyle = "rgba(255, 180, 160, 0.3)";
    for (var k = 0; k < 24; k++) { var aa = k / 24 * TAU; g.beginPath(); g.arc(c + Math.cos(aa) * R * 0.6, c + Math.sin(aa) * R * 0.6, R * 0.025, 0, TAU); g.fill(); }
    // gloss
    g.fillStyle = "rgba(255, 235, 220, 0.35)"; g.beginPath(); g.ellipse(c - R * 0.4, c - R * 0.5, R * 0.22, R * 0.08, -0.6, 0, TAU); g.fill();
    g.restore();
  }

  // The Naval Gold Medal on its white and blue ribbon, for the campaign stars.
  function drawMedal(g, w, h) {
    var cx = w / 2, rw = w * 0.5;
    g.fillStyle = "#f2efe6"; g.beginPath(); g.moveTo(cx - rw / 2, 0); g.lineTo(cx + rw / 2, 0); g.lineTo(cx + rw / 2, h * 0.48); g.lineTo(cx, h * 0.56); g.lineTo(cx - rw / 2, h * 0.48); g.closePath(); g.fill();
    g.fillStyle = "#1f3a7a"; g.fillRect(cx - rw / 2, 0, rw * 0.2, h * 0.48); g.fillRect(cx + rw / 2 - rw * 0.2, 0, rw * 0.2, h * 0.48);
    g.fillStyle = "rgba(0,0,0,0.15)"; g.fillRect(cx - rw / 2, h * 0.4, rw, h * 0.08);
    var R = w * 0.33, cy = h - R - 2;
    var gr = g.createRadialGradient(cx + R * 0.3, cy - R * 0.35, R * 0.05, cx, cy, R);
    gr.addColorStop(0, "#fff4c4"); gr.addColorStop(0.35, "#e7c164"); gr.addColorStop(0.8, "#9c6e1e"); gr.addColorStop(1, "#5a3a08");
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    g.strokeStyle = "rgba(90, 58, 8, 0.8)"; g.lineWidth = Math.max(1, R * 0.06); g.beginPath(); g.arc(cx, cy, R * 0.8, 0, TAU); g.stroke();
    // a tiny Britannia: just her shield and spear, in relief
    g.strokeStyle = "rgba(110, 70, 10, 0.85)"; g.lineWidth = Math.max(1, R * 0.07);
    g.beginPath(); g.moveTo(cx + R * 0.3, cy - R * 0.55); g.lineTo(cx + R * 0.1, cy + R * 0.5); g.stroke();
    g.beginPath(); g.arc(cx - R * 0.12, cy + R * 0.18, R * 0.26, 0, TAU); g.stroke();
    g.fillStyle = "#c9961e"; g.fillRect(cx - R * 0.15, 0, R * 0.3, h * 0.04);
  }

  // ---------- the miniature ships (Three.js, rendered once to images) ----------

  function seaTopTexture(THREE) {
    var c = mk(256, 128), g = c.getContext("2d");
    var gr = g.createRadialGradient(128, 64, 10, 128, 64, 140);
    gr.addColorStop(0, "#3e6a66"); gr.addColorStop(1, "#1d3a3a");
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
    var r = rng(5);
    g.strokeStyle = "rgba(220, 235, 225, 0.35)"; g.lineWidth = 1.4;
    for (var i = 0; i < 40; i++) { var x = r() * 256, y = r() * 128; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 6, y - 3, x + 12, y); g.stroke(); }
    // bow wave and wake (the ship sails towards +x, which is the right of this texture)
    g.fillStyle = "rgba(240, 248, 240, 0.65)";
    g.beginPath(); g.ellipse(214, 64, 22, 30, 0, -1.2, 1.2); g.lineTo(196, 64); g.fill();
    g.strokeStyle = "rgba(240, 248, 240, 0.45)"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(40, 52); g.quadraticCurveTo(10, 44, 0, 30); g.moveTo(40, 76); g.quadraticCurveTo(10, 84, 0, 98); g.stroke();
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  function hullTexture(THREE, decks, painted) {
    var c = mk(512, 128), g = c.getContext("2d");
    if (!painted) { g.fillStyle = "#9aa0a3"; g.fillRect(0, 0, 512, 128); var t0 = new THREE.CanvasTexture(c); return t0; }
    g.fillStyle = "#17120e"; g.fillRect(0, 0, 512, 128);
    // v = 0 at the waterline, 1 at the rail; the Nelson chequer: ochre bands, black port lids
    var rows = decks === 3 ? [0.3, 0.52, 0.74] : [0.36, 0.64];
    rows.forEach(function (v) {
      var y = (1 - v) * 128, bh = 128 * (decks === 3 ? 0.12 : 0.15);
      g.fillStyle = "#d9a64a"; g.fillRect(0, y - bh / 2, 512, bh);
      g.fillStyle = "#120e0a";
      for (var x = 40; x < 470; x += decks === 3 ? 26 : 30) g.fillRect(x, y - bh * 0.36, bh * 0.75, bh * 0.72);
    });
    g.fillStyle = "#4a2a16"; g.fillRect(0, 0, 512, 6); // the rail
    g.fillStyle = "#6a6a60"; g.fillRect(0, 122, 512, 6); // a line of copper's tarnish at the waterline
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  // A waterline model of a ship of the line on an oval plinth. Bow towards +x.
  function buildPiece(THREE, opts) {
    var grand = !!opts.grand, painted = opts.state !== "locked";
    var L = grand ? 2.25 : 2.0, B = grand ? 0.62 : 0.54, D = grand ? 0.42 : 0.34;
    var root = new THREE.Group();
    var pewter = new THREE.MeshStandardMaterial({ color: 0x8c8f8c, metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide });
    function M(params) { return painted ? new THREE.MeshStandardMaterial(params) : pewter; }

    // plinth: polished mahogany, a brass band, a painted sea on top
    var baseH = 0.15, bx = L * 0.6, bz = B * 1.38;
    var wood = M({ color: 0x4a1e0e, roughness: 0.35, metalness: 0.05 });
    var base = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.06, baseH, 64), wood);
    base.scale.set(bx, 1, bz); base.position.y = baseH / 2; root.add(base);
    var band = new THREE.Mesh(new THREE.CylinderGeometry(1.012, 1.012, baseH * 0.26, 64, 1, true),
      painted ? new THREE.MeshStandardMaterial({ color: opts.state === "won" ? 0xf0c050 : 0xc89a48, metalness: 0.45, roughness: 0.3 }) : pewter);
    band.scale.set(bx, 1, bz); band.position.y = baseH * 0.72; root.add(band);
    var top = new THREE.Mesh(new THREE.CircleGeometry(1, 64), painted ? new THREE.MeshStandardMaterial({ map: seaTopTexture(THREE), roughness: 0.55 }) : pewter);
    top.rotation.x = -Math.PI / 2; top.scale.set(bx * 0.97, bz * 0.97, 1); top.position.y = baseH + 0.002; root.add(top);

    // hull from cross-sections
    var N = 28, K = 6, pos = [], uv = [], idx = [];
    function halfBeam(u) {
      if (u < 0.25) return B / 2 * (0.8 + 0.2 * Math.sin(u / 0.25 * Math.PI / 2));
      if (u < 0.62) return B / 2;
      var t = (u - 0.62) / 0.38; return B / 2 * Math.sqrt(Math.max(0, 1 - t * t * t * 0.98 - t * 0.02));
    }
    function sheer(u) { return D * (1 + 0.12 * Math.pow(u - 0.45, 2) * 4); }
    for (var i = 0; i <= N; i++) {
      var u = i / N, x = -L / 2 + u * L, hb = halfBeam(u), hh = sheer(u);
      for (var k = 0; k <= K; k++) {
        var v = k / K, prof = 0.9 + 0.12 * Math.sin(v * Math.PI * 0.9) - 0.1 * v;
        pos.push(x, baseH + v * hh, hb * prof); uv.push(u, v);
      }
    }
    var row = K + 1, count = pos.length / 3;
    for (var j = 0; j < count; j++) { pos.push(pos[j * 3], pos[j * 3 + 1], -pos[j * 3 + 2]); uv.push(uv[j * 2], uv[j * 2 + 1]); }
    for (var a = 0; a < N; a++) for (var b = 0; b < K; b++) {
      var p0 = a * row + b, p1 = (a + 1) * row + b;
      idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1);
      idx.push(count + p0, count + p0 + 1, count + p1, count + p1, count + p0 + 1, count + p1 + 1);
    }
    var hg = new THREE.BufferGeometry();
    hg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    hg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    hg.setIndex(idx); hg.computeVertexNormals();
    var hullMat = M({ map: hullTexture(THREE, grand ? 3 : 2, true), roughness: 0.45, side: THREE.DoubleSide });
    root.add(new THREE.Mesh(hg, hullMat));
    // deck
    var shape = new THREE.Shape();
    for (var d = 0; d <= N; d++) { var ud = d / N, xd = -L / 2 + ud * L, zd = halfBeam(ud) * 0.9; if (d) shape.lineTo(xd, zd); else shape.moveTo(xd, zd); }
    for (var e = N; e >= 0; e--) { var ue = e / N; shape.lineTo(-L / 2 + ue * L, -halfBeam(ue) * 0.9); }
    var deck = new THREE.Mesh(new THREE.ShapeGeometry(shape), M({ color: 0xb08a5a, roughness: 0.8, side: THREE.DoubleSide }));
    deck.rotation.x = Math.PI / 2; deck.position.y = baseH + D * 0.97; root.add(deck);
    // stern: a flat transom with gallery windows suggested by the hull colour
    var stern = new THREE.Mesh(new THREE.PlaneGeometry(B * 0.8, D * 1.1), M({ color: 0x2a1e14, roughness: 0.6, side: THREE.DoubleSide }));
    stern.rotation.y = Math.PI / 2; stern.position.set(-L / 2 + 0.005, baseH + D * 0.55, 0); root.add(stern);

    // masts, yards and sails
    var spar = M({ color: 0x6a4424, roughness: 0.7 });
    var sailMat = M({ color: 0xefe6cf, roughness: 0.9, side: THREE.DoubleSide });
    var masts = [[-L * 0.26, 1.55], [L * 0.04, 1.85], [L * 0.3, 1.65]].map(function (m) { return [m[0], m[1] * (grand ? 1.08 : 1)]; });
    function cyl(r0, r1, h, mat) { return new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, 8), mat); }
    masts.forEach(function (m, mi) {
      var mx = m[0], H = m[1], deckY = baseH + D;
      var mast = cyl(0.018, 0.028, H, spar); mast.position.set(mx, deckY + H / 2, 0); root.add(mast);
      var levels = [[0.12, 0.44, 0.92], [0.47, 0.74, 0.72], [0.76, 0.93, 0.5]];
      levels.forEach(function (lv) {
        var y0 = deckY + H * lv[0], y1 = deckY + H * lv[1], wTop = B * 1.25 * lv[2] * (mi === 0 ? 0.9 : 1), wBot = wTop * 1.12;
        var yard = cyl(0.01, 0.01, wTop * 1.1, spar); yard.rotation.x = Math.PI / 2; yard.position.set(mx, y1, 0); yard.rotation.y = 0.25; root.add(yard);
        // a sail as a curved sheet: bellied forwards (+x)
        var sg = new THREE.PlaneGeometry(1, 1, 8, 6), P = sg.attributes.position;
        for (var q = 0; q < P.count; q++) {
          var sx = P.getX(q), sy = P.getY(q) + 0.5, z = sx * lerp(wBot, wTop, sy), belly = Math.sin((sx + 0.5) * Math.PI) * Math.sin(sy * Math.PI * 0.9 + 0.2) * 0.09;
          P.setXYZ(q, belly, y0 + sy * (y1 - y0), z);
        }
        sg.computeVertexNormals();
        var sail = new THREE.Mesh(sg, sailMat); sail.position.x = mx + 0.02; sail.rotation.y = 0.25;
        sail.position.z = 0; root.add(sail);
      });
      if (mi === 1) {
        var pen = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.05), M({ color: 0xb02a1e, roughness: 0.8, side: THREE.DoubleSide }));
        pen.position.set(mx - 0.21, deckY + H + 0.02, 0); root.add(pen);
      }
    });
    // bowsprit and jibs
    var bs = cyl(0.012, 0.02, L * 0.42, spar); bs.rotation.z = Math.PI / 2 - 0.35; bs.position.set(L / 2 + L * 0.14, baseH + D * 1.15, 0); root.add(bs);
    var jg = new THREE.BufferGeometry(), fx = masts[2][0], ty = baseH + D + masts[2][1] * 0.66;
    jg.setAttribute("position", new THREE.Float32BufferAttribute([fx + 0.03, ty, 0, L / 2 + L * 0.32, baseH + D * 1.32, 0, fx + 0.12, baseH + D * 1.25, 0,
      fx + 0.03, ty * 0.9, 0.001, L / 2 + L * 0.22, baseH + D * 1.25, 0.001, fx + 0.12, baseH + D * 1.2, 0.001], 3));
    jg.computeVertexNormals();
    root.add(new THREE.Mesh(jg, sailMat));
    // ensign at the stern
    var ens = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.17), M({ color: opts.state === "won" ? 0xf0ece0 : 0xa82418, roughness: 0.8, side: THREE.DoubleSide }));
    ens.position.set(-L / 2 - 0.16, baseH + D + 0.42, 0); root.add(ens);
    if (opts.state === "won") {
      var cross = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.035), M({ color: 0xb02a1e, side: THREE.DoubleSide }));
      cross.position.set(-L / 2 - 0.16, baseH + D + 0.42, 0.002); root.add(cross);
      var cross2 = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 0.17), M({ color: 0xb02a1e, side: THREE.DoubleSide }));
      cross2.position.set(-L / 2 - 0.16, baseH + D + 0.42, 0.003); root.add(cross2);
    }
    var staff = cyl(0.006, 0.006, 0.5, spar); staff.position.set(-L / 2 - 0.02, baseH + D + 0.25, 0); staff.rotation.z = 0.4; root.add(staff);
    root.traverse(function (o) { if (o.isMesh) { o.castShadow = true; } });
    return { root: root, radius: L * 0.7 };
  }

  // Renders each battle's piece (and its shadow on the chart) into images.
  // Returns { id: { piece, shadow, ax, ay } } with the anchor (the plinth's
  // centre on the chart) as a fraction of the image, or null without WebGL.
  function renderPieces(list, px) {
    var THREE = window.THREE;
    if (!THREE || !EE.render || (EE.render.want3d && !EE.render.want3d())) return null;
    var renderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    } catch (e) { return null; }
    var out = {};
    try {
      renderer.setPixelRatio(1);
      renderer.setClearColor(0x000000, 0);
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if ("outputColorSpace" in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
      list.forEach(function (b) {
        var st = GEO.SITES[b.id] || {}, grand = !!st.grand, size = Math.round(px * (grand ? 1.22 : 1));
        renderer.setSize(size, size, false);
        var scene = new THREE.Scene();
        var state = !b.unlocked ? "locked" : b.stars > 0 ? "won" : "open";
        var built = buildPiece(THREE, { grand: grand, state: state });
        built.root.rotation.y = -2.25; // bow towards the viewer's left, sails three-quarters on
        scene.add(built.root);
        scene.add(new THREE.HemisphereLight(0xffe8c0, 0x3a2010, 1.1));
        var key = new THREE.DirectionalLight(0xffd29a, 3.2);
        key.position.set(5, 7, 0.6); key.castShadow = true;
        key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; key.shadow.bias = -0.0008;
        var sc = key.shadow.camera; sc.left = -4; sc.right = 4; sc.top = 4; sc.bottom = -4; sc.near = 0.5; sc.far = 20;
        scene.add(key); scene.add(key.target);
        var fill = new THREE.DirectionalLight(0xffe6c0, 1.1); fill.position.set(-1, 3, 6); scene.add(fill);
        var rim = new THREE.DirectionalLight(0x9fb4d0, 0.6); rim.position.set(-4, 3, -3); scene.add(rim);
        var plane = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: 0.5 }));
        plane.rotation.x = -Math.PI / 2; plane.receiveShadow = true; scene.add(plane);
        // looking down from the south (towards -z) at about 50 degrees
        var cam = new THREE.PerspectiveCamera(24, 1, 0.1, 60), dist = 8.2;
        cam.position.set(0, Math.sin(0.9) * dist, Math.cos(0.9) * dist); cam.lookAt(-0.35, 0.55, 0);
        cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        var anchor = new THREE.Vector3(0, 0, 0).project(cam);
        var mats = [];
        built.root.traverse(function (o) { if (o.isMesh) mats.push(o.material); });
        // pass 1: the shadow alone
        mats.forEach(function (m) { m.colorWrite = false; m.depthWrite = false; });
        renderer.render(scene, cam);
        var shadow = mk(size, size); shadow.getContext("2d").drawImage(renderer.domElement, 0, 0);
        // pass 2: the piece alone
        mats.forEach(function (m) { m.colorWrite = true; m.depthWrite = true; });
        plane.visible = false;
        renderer.render(scene, cam);
        var piece = mk(size, size); piece.getContext("2d").drawImage(renderer.domElement, 0, 0);
        out[b.id] = { piece: piece, shadow: shadow, ax: (anchor.x + 1) / 2, ay: (1 - anchor.y) / 2, size: size };
        scene.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
        });
        key.shadow.map && key.shadow.map.dispose();
      });
    } catch (e2) {
      out = null;
    }
    renderer.dispose();
    if (renderer.forceContextLoss) renderer.forceContextLoss();
    return out;
  }

  // Without WebGL: a brass medallion with the battle's numeral.
  function fallbackPiece(b, px) {
    var st = GEO.SITES[b.id] || {}, size = Math.round(px * (st.grand ? 1.22 : 1)), c = mk(size, size), g = c.getContext("2d");
    var R = size * (st.grand ? 0.2 : 0.18), cx = size / 2, cy = size / 2;
    var gr = g.createRadialGradient(cx + R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R); brassStops(gr);
    if (!b.unlocked) { gr = g.createRadialGradient(cx + R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R); gr.addColorStop(0, "#e2e4e4"); gr.addColorStop(0.5, "#8e9396"); gr.addColorStop(1, "#3a3e40"); }
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    g.strokeStyle = "rgba(40, 24, 6, 0.6)"; g.lineWidth = R * 0.06; g.beginPath(); g.arc(cx, cy, R * 0.82, 0, TAU); g.stroke();
    spacedText(g, st.numeral || "", cx, cy, { size: R * 0.8, color: "rgba(50, 30, 6, 0.85)", middle: true });
    var sh = mk(size, size), sg = sh.getContext("2d");
    shadowOnly(sg, size * 0.06, "rgba(0,0,0,0.6)", -size * 0.04, size * 0.05, function () { sg.beginPath(); sg.arc(cx, cy, R, 0, TAU); sg.fill(); });
    return { piece: c, shadow: sh, ax: 0.5, ay: 0.5 + R * 0.9 / size, size: size };
  }

  // ---------- the scene: layout, markers, routes, dispatch, light ----------

  var ORDINALS = ["First", "Second", "Third", "Fourth", "Fifth"];
  var LONG_DATES = { nile: "1 August 1798", copenhagen: "2 April 1801", trafalgar: "21 October 1805" };
  var STAR_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8l3.05 6.6 7.2.8-5.37 4.9 1.5 7.1L12 17.6l-6.38 3.6 1.5-7.1L1.75 9.2l7.2-.8z"/></svg>';
  function starsRow(n) { var s = ""; for (var i = 0; i < 3; i++) s += '<span class="cd-star' + (i < n ? " on" : "") + '">' + STAR_SVG + "</span>"; return s; }
  function $(id) { return document.getElementById(id); }
  function esc(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }

  var S = null; // the open scene's state

  function reducedMotion() { try { return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } }

  function computeLayout(W, H) {
    var U = Math.min(W / 1600, H / 900), wide = W / H >= 1.28;
    var Fn = chartFrame(1000), aspect = Fn.h / Fn.w, L = { W: W, H: H, U: U, wide: wide };
    if (wide) {
      var col = clamp(W * 0.235, 290, 430), maxH = H * 0.86, availW = W - col - W * 0.045;
      var cw = Math.min(availW, maxH / aspect), ch = cw * aspect;
      L.chart = { x: Math.max(W * 0.028, (W - col - cw) * 0.55), y: Math.max(H * 0.075, (H - ch) / 2 + H * 0.015), w: cw, h: ch };
      var dx = L.chart.x + cw - 26 * U, dw = Math.min(col + 8 * U, W - dx - 18 * U);
      L.dispatch = { x: dx, y: H * 0.2, w: dw, maxH: H * 0.66 };
    } else {
      var cw2 = W * 0.95, ch2 = cw2 * aspect, top = Math.max(54, H * 0.07);
      if (ch2 > H * 0.6) { ch2 = H * 0.6; cw2 = ch2 / aspect; }
      L.chart = { x: (W - cw2) / 2, y: top, w: cw2, h: ch2 };
      L.dispatch = { x: W * 0.04, y: top + ch2 + 10, w: W * 0.92, maxH: H - (top + ch2 + 14) };
    }
    return L;
  }

  function buildSceneDom(root) {
    root.innerHTML =
      '<canvas class="cd-wood" aria-hidden="true"></canvas>' +
      '<div class="cd-scene">' +
        '<div class="cd-layer cd-under" aria-hidden="true"></div>' +
        '<div class="cd-sheet">' +
          '<div class="cd-sheet-shadow" aria-hidden="true"></div>' +
          '<canvas class="cd-chart" aria-hidden="true"></canvas>' +
          '<canvas class="cd-curl" aria-hidden="true"></canvas>' +
          '<canvas class="cd-routes" aria-hidden="true"></canvas>' +
          '<div class="cd-markers" role="group" aria-label="Battles of the campaign"></div>' +
        '</div>' +
        '<div class="cd-layer cd-over" aria-hidden="true"></div>' +
        '<aside class="cd-dispatch" aria-live="polite">' +
          '<canvas class="cd-dispatch-paper" aria-hidden="true"></canvas>' +
          '<div class="cd-dispatch-body">' +
            '<div class="cd-d-head">On His Majesty\u2019s Service</div>' +
            '<div class="cd-d-from">Admiralty Office, Whitehall</div>' +
            '<div class="cd-d-campaign"></div>' +
            '<h2 class="cd-d-name"></h2>' +
            '<div class="cd-d-place"></div>' +
            '<div class="cd-d-rule" aria-hidden="true"><span></span></div>' +
            '<p class="cd-d-note"></p>' +
            '<div class="cd-d-stars"></div>' +
            '<div class="cd-d-status"></div>' +
            '<button class="cd-seal-btn"><canvas class="cd-seal" aria-hidden="true"></canvas><span class="cd-seal-label"></span></button>' +
            '<div class="cd-d-sign">By Command of their Lordships</div>' +
          '</div>' +
        '</aside>' +
        '<div class="cd-flame" aria-hidden="true"><i></i><b></b></div>' +
      '</div>' +
      '<div class="cd-glow" aria-hidden="true"></div>' +
      '<canvas class="cd-dust" aria-hidden="true"></canvas>' +
      '<div class="cd-vignette" aria-hidden="true"></div>' +
      '<nav class="cd-nav" aria-label="Chart desk">' +
        '<button class="cd-plaque" data-action="to-title" >' + EE.hudart.icon("arrow") + '<span>Back</span></button>' +
        '<button class="cd-plaque" data-action="sandbox-open">' + EE.hudart.icon("cannons") + '<span>Sandbox</span></button>' +
      '</nav>' +
      '<div class="cd-tally"><canvas class="cd-medal" aria-hidden="true"></canvas><div><span id="total-stars" class="cd-tally-n"></span><span class="cd-tally-cap">Campaign stars</span></div></div>' +
      '<div class="cd-curtain" aria-hidden="true"></div>';
  }

  function el(cls) { return S.root.querySelector("." + cls); }
  function place(node, x, y, w, h) { node.style.left = x + "px"; node.style.top = y + "px"; if (w != null) node.style.width = w + "px"; if (h != null) node.style.height = h + "px"; }

  // Puts an instrument on the desk: shadow (cast away from the candle) and body.
  function addProp(layer, p, x, y, w, h, rot, depth) {
    var wrap = document.createElement("div");
    wrap.className = "cd-prop";
    place(wrap, x, y, w, h);
    wrap.style.transform = "rotate(" + rot + "deg)";
    var sh = p.shadow, body = p.body, k = w / body.width;
    sh.className = "cd-prop-shadow"; body.className = "cd-prop-body";
    sh.style.width = (sh.width * k) + "px"; sh.style.height = (sh.height * k) + "px";
    sh.style.left = (-p.pad * k) + "px"; sh.style.top = (-p.pad * k) + "px";
    body.style.width = w + "px"; body.style.height = h + "px";
    wrap.appendChild(sh); wrap.appendChild(body);
    layer.appendChild(wrap);
    S.props.push({ wrap: wrap, shadow: sh, x: x + w / 2, y: y + h / 2, depth: depth || 1, rot: rot });
    return wrap;
  }

  function layoutScene() {
    var W = window.innerWidth, H = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var L = S.layout = computeLayout(W, H), U = L.U;
    S.props = [];
    // desk
    var wood = el("cd-wood"), wd = Math.min(dpr, 1.5);
    var desk = renderDesk(Math.round(W * wd), Math.round(H * wd));
    wood.width = desk.width; wood.height = desk.height; wood.getContext("2d").drawImage(desk, 0, 0);
    // chart
    var sheet = el("cd-sheet"), C = L.chart;
    place(sheet, C.x, C.y, C.w, C.h);
    var sheetPx = Math.round(C.w * dpr), chart = renderChartSheet(sheetPx, dpr);
    S.frame = chart.frame; S.dpr = dpr; S.cssScale = C.w / chart.frame.w;
    var cc = el("cd-chart"); cc.width = chart.canvas.width; cc.height = chart.canvas.height; cc.getContext("2d").drawImage(chart.canvas, 0, 0);
    var rc = el("cd-routes"); rc.width = cc.width; rc.height = cc.height;
    drawCurl(el("cd-curl"), chart, C.w);
    // the candle: top right, its light falls across the chart
    var under = el("cd-under"), over = el("cd-over");
    under.innerHTML = ""; over.innerHTML = "";
    var cw = 150 * U, ch = 250 * U, cx = L.wide ? W - cw - 40 * U : W - cw - 6 * U, cy = 34 * U;
    if (!L.wide) { cw *= 0.7; ch *= 0.7; cx = W - cw - 4; cy = -ch * 0.3; }
    S.light = { x: cx + cw * 0.5, y: cy + ch * 0.2 - ch * 0.07 };
    var candle = prop(Math.round(cw * dpr), Math.round(ch * dpr), drawCandle);
    addProp(over, candle, cx, cy, cw, ch, 0, 0.6);
    S.root.style.setProperty("--lx", S.light.x + "px"); S.root.style.setProperty("--ly", S.light.y + "px");
    var fl = el("cd-flame"); place(fl, S.light.x - 14 * U, S.light.y - 48 * U, 28 * U, 52 * U);
    if (L.wide) {
      // rolled spare chart, under the main sheet's top left corner
      var sw = 560 * U, sh = 96 * U;
      addProp(under, prop(Math.round(sw * dpr), Math.round(sh * dpr), drawScroll), C.x - 300 * U, C.y + 40 * U, sw, sh, -58, 1.1);
      // telescope across the bottom left corner, running off the desk
      var tw = 640 * U, th = 58 * U;
      addProp(over, prop(Math.round(tw * dpr), Math.round(th * dpr), drawTelescope), C.x - 330 * U, H - 120 * U, tw, th, -16, 1.6);
      // compass, half off the bottom edge
      var cd = 230 * U;
      addProp(over, prop(Math.round(cd * dpr), Math.round(cd * dpr), drawCompass), C.x + C.w * 0.43, C.y + C.h - 70 * U, cd, cd, 0, 0.9);
      // dividers resting by the scale of leagues
      var dw = 92 * U, dh = 230 * U;
      addProp(over, prop(Math.round(dw * dpr), Math.round(dh * dpr), drawDividers), C.x + C.w * 0.12, C.y + C.h * 0.07, dw, dh, -62, 0.5);
      // ink and quill, bottom right
      var iw = 150 * U;
      addProp(over, prop(Math.round(iw * dpr), Math.round(iw * dpr), drawInkwell), W - iw - 30 * U, H - iw + 10 * U, iw, iw, 6, 0.9);
      var qw = 420 * U, qh = 90 * U;
      addProp(over, prop(Math.round(qw * dpr), Math.round(qh * dpr), drawQuill), W - qw - 70 * U, H - qh - 70 * U, qw, qh, -22, 0.5);
    }
    // the dispatch
    var D = el("cd-dispatch"); place(D, L.dispatch.x, L.dispatch.y, L.dispatch.w, null);
    D.style.maxHeight = L.dispatch.maxH + "px";
    D.classList.toggle("narrow", !L.wide);
    D.style.setProperty("--u", U);
    var seal = el("cd-seal"), sp = Math.round(86 * U * dpr); seal.width = seal.height = sp;
    S.root.style.setProperty("--u", U);
    // the medal by the star tally
    var md = el("cd-medal"); md.width = Math.round(44 * U * dpr); md.height = Math.round(76 * U * dpr);
    drawMedal(md.getContext("2d"), md.width, md.height);
    var tally = el("cd-tally");
    if (L.wide) place(tally, L.dispatch.x + 24 * U, 18 * U); else place(tally, W - 220, 8);
    // markers
    buildMarkers();
    drawDispatchPaper();
    setFocus(S.focus || defaultFocus(), true);
    drawRoutes();
  }

  function drawCurl(canvas, chart, cssW) {
    var k = chart.canvas.width / cssW, c = chart.curl, size = c * 1.6;
    canvas.width = Math.round(size); canvas.height = Math.round(size);
    canvas.style.width = (size / k) + "px"; canvas.style.height = (size / k) + "px";
    canvas.style.left = ((chart.frame.w - size) / k) + "px"; canvas.style.top = "0px";
    var g = canvas.getContext("2d"), o = size - c; // the fold runs from (o, 0) to (size, c)
    // shadow of the lifted flap on the paper below
    shadowOnly(g, c * 0.25, "rgba(40, 24, 8, 0.45)", -c * 0.06, c * 0.1, function () {
      g.beginPath(); g.moveTo(o, 0); g.lineTo(size, c); g.quadraticCurveTo(o + c * 0.15, c * 0.95, o - c * 0.08, c * 1.05); g.closePath(); g.fill();
    });
    // the back of the paper, curling towards the viewer
    g.beginPath(); g.moveTo(o, 0); g.lineTo(size, c); g.quadraticCurveTo(o + c * 0.25, c * 0.85, o - c * 0.02, c * 0.98); g.quadraticCurveTo(o + c * 0.05, c * 0.4, o, 0); g.closePath();
    var gr = g.createLinearGradient(o + c * 0.6, c * 0.4, o, c);
    gr.addColorStop(0, "#a8916a"); gr.addColorStop(0.45, "#e2d4b0"); gr.addColorStop(1, "#c4b088");
    g.fillStyle = gr; g.fill();
    g.strokeStyle = "rgba(96, 62, 30, 0.5)"; g.lineWidth = 1; g.stroke();
  }

  function defaultFocus() {
    var list = EE.controls.battleList(), pick = null;
    list.forEach(function (b) { if (!pick && b.unlocked && !b.stars) pick = b.id; });
    if (!pick) list.forEach(function (b) { if (b.unlocked) pick = b.id; });
    return pick || (list[0] && list[0].id);
  }

  function chartCss(lon, lat) { var p = toPx(S.frame, lon, lat); return [p[0] * S.cssScale, p[1] * S.cssScale]; }

  function buildMarkers() {
    var box = el("cd-markers"), list = EE.controls.battleList(), C = S.layout.chart, total = 0;
    box.innerHTML = "";
    var pieceCss = C.w * 0.1, imgs = renderPieces(list, Math.round(pieceCss * S.dpr * 1.25));
    S.list = list; S.markers = {};
    list.forEach(function (b, k) {
      total += b.stars;
      var st = GEO.SITES[b.id] || { piece: [0, 40], label: "below", numeral: String(k + 1) };
      var img = (imgs && imgs[b.id]) || fallbackPiece(b, Math.round(pieceCss * S.dpr * 1.25));
      var size = img.size / S.dpr / 1.25, at = chartCss(st.piece[0], st.piece[1]);
      var state = !b.available || !b.unlocked ? "locked" : b.stars > 0 ? "won" : "open";
      var m = document.createElement("button");
      m.type = "button";
      m.className = "cd-marker is-" + state + " label-" + st.label + (st.grand ? " is-grand" : "");
      m.dataset.id = b.id;
      m.style.left = at[0] + "px"; m.style.top = at[1] + "px";
      m.style.setProperty("--size", size + "px");
      m.style.setProperty("--delay", (0.95 + k * 0.22) + "s");
      m.setAttribute("aria-label", (st.numeral || k + 1) + ". " + b.name + ", " + (b.place || st.place || "") + ", " + (b.year || "") +
        (state === "locked" ? ". Locked" : ". " + b.stars + " of 3 stars"));
      m.innerHTML = '<span class="cd-anchor"><span class="cd-ring" aria-hidden="true"></span><span class="cd-piece-wrap" aria-hidden="true"></span>' +
        '<span class="cd-label"><span class="cd-num">' + esc(st.numeral || k + 1) + '</span><span class="cd-name">' + esc(b.name) + '</span>' +
        '<span class="cd-year">' + esc(b.year || "") + '</span><span class="cd-stars">' + (state === "locked" ? "" : starsRow(b.stars)) + '</span></span></span>';
      var wrap = m.querySelector(".cd-piece-wrap");
      [img.shadow, img.piece].forEach(function (cv, i) {
        var c2 = mk(cv.width, cv.height); c2.getContext("2d").drawImage(cv, 0, 0);
        c2.className = i ? "cd-piece" : "cd-piece-shadow";
        c2.style.width = c2.style.height = size + "px";
        c2.style.left = (-img.ax * size) + "px"; c2.style.top = (-img.ay * size) + "px";
        wrap.appendChild(c2);
      });
      m.addEventListener("pointerenter", function (ev) { if (ev.pointerType !== "touch") { setFocus(b.id); m.classList.add("is-hover"); } });
      m.addEventListener("pointerleave", function () { m.classList.remove("is-hover"); drawRoutes(); });
      m.addEventListener("focus", function () { setFocus(b.id); m.classList.add("is-hover"); });
      m.addEventListener("blur", function () { m.classList.remove("is-hover"); drawRoutes(); });
      m.addEventListener("pointerdown", function (ev) { S.lastPointer = ev.pointerType; });
      m.addEventListener("click", function () {
        var touch = S.lastPointer === "touch", was = S.focus;
        setFocus(b.id);
        if (touch && was !== b.id) return; // first tap shows the orders
        if (state === "locked") { m.classList.remove("shake"); void m.offsetWidth; m.classList.add("shake"); return; }
        if (EE.audio && EE.audio.play) EE.audio.play("click");
        S.app.startBattle(b.id);
      });
      box.appendChild(m);
      S.markers[b.id] = m;
    });
    $("total-stars").innerHTML = '<b>' + total + '</b><span> of ' + list.length * 3 + '</span>';
  }

  function setFocus(id, quiet) {
    if (!S || !id) return;
    var changed = S.focus !== id;
    S.focus = id;
    var list = S.list || EE.controls.battleList(), k = -1;
    list.forEach(function (b, i) { if (b.id === id) k = i; });
    var b = list[k]; if (!b) return;
    var st = GEO.SITES[id] || {}, state = !b.available || !b.unlocked ? "locked" : b.stars > 0 ? "won" : "open";
    Object.keys(S.markers || {}).forEach(function (mid) { S.markers[mid].classList.toggle("is-focus", mid === id); });
    var D = el("cd-dispatch");
    D.classList.toggle("is-locked", state === "locked");
    el("cd-d-campaign").textContent = "The " + (ORDINALS[k] || k + 1) + " Campaign";
    el("cd-d-name").textContent = b.name;
    el("cd-d-place").textContent = (b.place || st.place || "") + (LONG_DATES[id] ? " \u00b7 " + LONG_DATES[id] : b.year ? " \u00b7 " + b.year : "");
    el("cd-d-note").textContent = b.note || "";
    el("cd-d-stars").innerHTML = state === "locked" ? "" : starsRow(b.stars);
    var prev = list[k - 1];
    el("cd-d-status").textContent = !b.available ? "Uncharted waters: these orders are not yet written."
      : state === "locked" ? "Sealed orders. Win " + (prev ? prev.name : "the last battle") + " to open them."
      : b.stars >= 3 ? "A famous victory, with full honours." : b.stars ? "Victory won. " + (3 - b.stars) + " more star" + (3 - b.stars > 1 ? "s" : "") + " to be had."
      : "Not yet fought. The fleet awaits your signal.";
    var btn = el("cd-seal-btn");
    btn.disabled = state === "locked";
    if (state === "locked") btn.removeAttribute("data-battle"); else btn.dataset.battle = id;
    el("cd-seal-label").textContent = state === "locked" ? "Sealed" : b.stars ? "Fight Again" : "Engage the Enemy";
    btn.setAttribute("aria-label", (state === "locked" ? "Locked: " : (b.stars ? "Fight again at " : "Engage the enemy at ")) + b.name);
    var seal = el("cd-seal"); seal.getContext("2d").clearRect(0, 0, seal.width, seal.height);
    drawSeal(seal.getContext("2d"), seal.width, { grey: state === "locked", seed: k + 2 });
    if (changed && !quiet) { D.classList.remove("cd-swap"); void D.offsetWidth; D.classList.add("cd-swap"); }
    drawRoutes();
  }

  function drawDispatchPaper() {
    var D = el("cd-dispatch");
    paintDispatch(el("cd-dispatch-paper"), D.offsetWidth, D.offsetHeight, S.dpr);
  }

  // A dispatch: aged paper with a worn edge, folded in three (and once down
  // the middle, for a wide sheet). The Sandbox document is on it too.
  function paintDispatch(cv, w, h, k, wide) {
    cv.width = Math.round(Math.max(10, w) * k); cv.height = Math.round(Math.max(10, h) * k);
    var g = cv.getContext("2d"), F = { w: cv.width, h: cv.height };
    var out = [], r = rng(31), step = 6 * k;
    function edge(x0, y0, x1, y1, nx, ny) { var n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step); for (var i = 0; i < n; i++) { var t = i / n, j = (r() - 0.5) * 1.6 * k; out.push([lerp(x0, x1, t) + nx * j, lerp(y0, y1, t) + ny * j]); } }
    var e = 2 * k; edge(e, e, F.w - e, e, 0, 1); edge(F.w - e, e, F.w - e, F.h - e, 1, 0); edge(F.w - e, F.h - e, e, F.h - e, 0, 1); edge(e, F.h - e, e, e, 1, 0);
    g.save(); tracePoly(g, out); g.clip();
    var base = g.createLinearGradient(0, 0, F.w, F.h); base.addColorStop(0, "#f4ead0"); base.addColorStop(1, "#e3d2a8");
    g.fillStyle = base; g.fillRect(0, 0, F.w, F.h);
    overlayTile(g, mottleTile(), F.w, F.h, F.w / 500, 0.25, "multiply");
    overlayTile(g, grainTile(), F.w, F.h, k, 0.06, "overlay");
    // the dispatch was folded in three
    [F.h / 3, F.h * 2 / 3].forEach(function (y) {
      var gr = g.createLinearGradient(0, y - 18 * k, 0, y + 18 * k);
      gr.addColorStop(0, "rgba(90,60,30,0)"); gr.addColorStop(0.48, "rgba(90,60,30,0.1)"); gr.addColorStop(0.52, "rgba(255,250,235,0.35)"); gr.addColorStop(1, "rgba(90,60,30,0)");
      g.fillStyle = gr; g.fillRect(0, y - 18 * k, F.w, 36 * k);
    });
    if (wide) {
      var m = F.w / 2, gm = g.createLinearGradient(m - 18 * k, 0, m + 18 * k, 0);
      gm.addColorStop(0, "rgba(90,60,30,0)"); gm.addColorStop(0.48, "rgba(90,60,30,0.1)"); gm.addColorStop(0.52, "rgba(255,250,235,0.35)"); gm.addColorStop(1, "rgba(90,60,30,0)");
      g.fillStyle = gm; g.fillRect(m - 18 * k, 0, 36 * k, F.h);
    }
    tracePoly(g, out);
    [[40, 0.04], [16, 0.07], [5, 0.12]].forEach(function (b) { g.lineWidth = b[0] * k; g.strokeStyle = "rgba(118, 74, 30, " + b[1] + ")"; g.stroke(); });
    g.restore();
  }

  // The courses between battles, drawn in red ink. A course to a battle not
  // yet open is pencilled faintly. progress (0..1) reveals them as if inked now.
  function drawRoutes() {
    if (!S || !S.frame) return;
    var cv = el("cd-routes"), g = cv.getContext("2d"), F = S.frame, s = F.s, prog = S.routeProgress == null ? 1 : S.routeProgress;
    g.clearRect(0, 0, cv.width, cv.height);
    var list = S.list || [], hover = null;
    Object.keys(S.markers || {}).forEach(function (id) { if (S.markers[id].classList.contains("is-hover")) hover = id; });
    var focus = hover || S.focus;
    var paths = GEO.ROUTES.map(function (rt) { return smoothPx(F, rt.points, 14); });
    var lens = paths.map(function (P) { var L = 0; for (var i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return L; });
    var all = lens.reduce(function (a, b) { return a + b; }, 0), budget = prog * all;
    GEO.ROUTES.forEach(function (rt, ri) {
      var P = paths[ri], to = list.filter(function (b) { return b.id === rt.to; })[0];
      var open = to && to.unlocked, lit = focus === rt.to || focus === rt.from;
      var myBudget = Math.max(0, Math.min(lens[ri], budget)); budget -= lens[ri];
      if (myBudget <= 0) return;
      // cut the path at the budget
      var Q = [P[0]], acc = 0;
      for (var i = 1; i < P.length; i++) {
        var d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
        if (acc + d >= myBudget) { var t = (myBudget - acc) / d; Q.push([lerp(P[i - 1][0], P[i][0], t), lerp(P[i - 1][1], P[i][1], t)]); break; }
        Q.push(P[i]); acc += d;
      }
      g.save(); g.lineCap = "round"; g.lineJoin = "round";
      if (open) {
        if (lit) { g.strokeStyle = "rgba(255, 196, 96, 0.35)"; g.lineWidth = 7 * s; strokeLine(g, Q); }
        g.strokeStyle = "rgba(150, 34, 24, 0.16)"; g.lineWidth = 4 * s; strokeLine(g, Q);
        g.setLineDash([8 * s, 5.5 * s]); g.strokeStyle = lit ? "rgba(150, 26, 16, 0.98)" : "rgba(150, 34, 24, 0.78)"; g.lineWidth = (lit ? 2.3 : 1.7) * s; strokeLine(g, Q);
      } else {
        g.setLineDash([3 * s, 6 * s]); g.strokeStyle = lit ? "rgba(70, 58, 46, 0.75)" : "rgba(70, 58, 46, 0.45)"; g.lineWidth = 1.2 * s; strokeLine(g, Q);
      }
      g.setLineDash([]);
      // arrows along the way, and a small fix mark now and then
      var every = 150 * s, next = every * 0.6, run = 0, n = 0;
      for (var j = 1; j < Q.length; j++) {
        var dx = Q[j][0] - Q[j - 1][0], dy = Q[j][1] - Q[j - 1][1], dl = Math.hypot(dx, dy);
        run += dl;
        if (run >= next && dl > 0) {
          next += every; n++;
          var a = Math.atan2(dy, dx);
          g.save(); g.translate(Q[j][0], Q[j][1]); g.rotate(a);
          if (n % 3 === 0) {
            g.strokeStyle = open ? "rgba(150, 34, 24, 0.85)" : "rgba(70, 58, 46, 0.5)"; g.lineWidth = 0.9 * s;
            g.beginPath(); g.arc(0, 0, 3.6 * s, 0, TAU); g.stroke();
            g.fillStyle = g.strokeStyle; g.beginPath(); g.arc(0, 0, 1 * s, 0, TAU); g.fill();
          } else {
            g.fillStyle = open ? (lit ? "rgba(150, 26, 16, 1)" : "rgba(150, 34, 24, 0.85)") : "rgba(70, 58, 46, 0.5)";
            g.beginPath(); g.moveTo(5.5 * s, 0); g.lineTo(-3.5 * s, -3.6 * s); g.lineTo(-1.2 * s, 0); g.lineTo(-3.5 * s, 3.6 * s); g.closePath(); g.fill();
          }
          g.restore();
        }
      }
      g.restore();
    });
  }

  // ---------- life: candle, light, shadows, dust, glints ----------

  function startLoop() {
    var dust = el("cd-dust"), glow = el("cd-glow"), dg = dust.getContext("2d"), r = rng(99);
    dust.width = Math.round(S.layout.W / 2); dust.height = Math.round(S.layout.H / 2);
    var motes = [];
    for (var i = 0; i < 46; i++) motes.push({ x: r(), y: r(), z: 0.3 + r() * 0.7, vx: (r() - 0.5) * 0.004, vy: (r() - 0.6) * 0.003, ph: r() * TAU });
    var t0 = performance.now(), last = t0, nextGlint = t0 + 2500, intro = reducedMotion() ? 0 : 1;
    S.routeProgress = intro ? 0 : 1;
    function frame(now) {
      if (!S || !S.running) return;
      var t = (now - t0) / 1000, dt = Math.min(0.05, (now - last) / 1000); last = now;
      // the flame's flicker: two noises and a rare gutter
      var f = 0.82 + 0.12 * vnoise(t * 7.3, 1.7) + 0.06 * vnoise(t * 19, 4.1);
      glow.style.opacity = f.toFixed(3);
      var jx = (vnoise(t * 3.1, 9) - 0.5) * 2, jy = (vnoise(t * 2.7, 3) - 0.5) * 1.2;
      glow.style.transform = "translate(" + jx.toFixed(2) + "px," + jy.toFixed(2) + "px) scale(" + (0.98 + f * 0.03).toFixed(3) + ")";
      // shadows lean away from the candle and breathe with it
      var U = S.layout.U;
      S.props.forEach(function (p) {
        var dx = p.x - S.light.x, dy = p.y - S.light.y, d = Math.max(1, Math.hypot(dx, dy)), len = (6 + p.depth * 10) * U * (1.08 - f * 0.1);
        var ox = dx / d * len + jx * 0.6, oy = dy / d * len + jy * 0.6, a = -p.rot * Math.PI / 180;
        var rx = ox * Math.cos(a) - oy * Math.sin(a), ry = ox * Math.sin(a) + oy * Math.cos(a);
        p.shadow.style.transform = "translate(" + rx.toFixed(1) + "px," + ry.toFixed(1) + "px)";
        p.shadow.style.opacity = (0.5 + 0.1 * (1.1 - f)).toFixed(3);
      });
      el("cd-sheet-shadow").style.transform = "translate(" + (-14 * U + jx).toFixed(1) + "px," + (16 * U + jy).toFixed(1) + "px)";
      // dust in the light
      dg.clearRect(0, 0, dust.width, dust.height);
      var lx = S.light.x / 2, ly = S.light.y / 2;
      motes.forEach(function (m) {
        m.x += m.vx * dt * 6 + Math.sin(t * 0.3 + m.ph) * 0.00008; m.y += m.vy * dt * 6;
        if (m.x < 0) m.x += 1; if (m.x > 1) m.x -= 1; if (m.y < 0) m.y += 1; if (m.y > 1) m.y -= 1;
        var x = m.x * dust.width, y = m.y * dust.height, dl = Math.hypot(x - lx, y - ly) / (dust.width * 0.7);
        var a2 = Math.max(0, 1 - dl) * (0.35 + 0.35 * Math.sin(t * 1.3 + m.ph)) * m.z;
        if (a2 < 0.02) return;
        dg.fillStyle = "rgba(255, 228, 170, " + a2.toFixed(3) + ")";
        dg.beginPath(); dg.arc(x, y, 0.6 + m.z * 0.9, 0, TAU); dg.fill();
      });
      // a glint on the brass now and then
      if (now > nextGlint && S.props.length) {
        nextGlint = now + 3500 + Math.random() * 4500;
        var p = S.props[1 + Math.floor(Math.random() * (S.props.length - 1))] || S.props[0];
        var gl = document.createElement("span"); gl.className = "cd-glint";
        gl.style.left = (20 + Math.random() * 60) + "%"; gl.style.top = (25 + Math.random() * 50) + "%";
        p.wrap.appendChild(gl);
        setTimeout(function () { if (gl.parentNode) gl.parentNode.removeChild(gl); }, 1400);
      }
      // the courses are inked in after the scene settles
      if (S.routeProgress < 1) {
        var rp = clamp((t - 1.35) / 2.2, 0, 1); rp = rp * rp * (3 - 2 * rp);
        if (rp !== S.routeProgress) { S.routeProgress = rp; drawRoutes(); }
      }
      S.raf = requestAnimationFrame(frame);
    }
    S.running = true;
    S.raf = requestAnimationFrame(frame);
  }

  var resizeTimer = null;
  function onResize() {
    if (!S) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { if (S) { layoutScene(); var d = el("cd-dust"); d.width = Math.round(S.layout.W / 2); d.height = Math.round(S.layout.H / 2); } }, 180);
  }

  // ---------- open and close ----------

  function open(app) {
    var root = $("chart-desk");
    if (!root) return;
    if (S) close();
    S = { app: app, root: root, props: [], focus: null };
    buildSceneDom(root);
    EE.tooltips.prune();
    EE.tooltips.attach(root.querySelector('[data-action="to-title"]'), function () { return { title: "Back to the title", key: "Esc" }; }, "below");
    EE.tooltips.attach(root.querySelector('[data-action="sandbox-open"]'), function () { return { title: "Sandbox", text: "Try every battery and upgrade freely, on any map." }; }, "below");
    root.classList.remove("cd-entered");
    root.classList.toggle("cd-still", reducedMotion());
    layoutScene();
    void root.offsetWidth;
    root.classList.add("cd-entered");
    startLoop();
    window.addEventListener("resize", onResize);
  }

  function close() {
    if (!S) return;
    S.running = false;
    if (S.raf) cancelAnimationFrame(S.raf);
    window.removeEventListener("resize", onResize);
    clearTimeout(resizeTimer);
    var root = S.root;
    S = null;
    // drop every canvas so its memory goes now, not at the next visit
    Array.prototype.forEach.call(root.querySelectorAll("canvas"), function (c) { c.width = c.height = 0; });
    root.innerHTML = "";
    root.classList.remove("cd-entered");
  }

  // Refresh the stars and locks (after a battle) without the entrance again.
  function refresh() { if (S) { buildMarkers(); setFocus(S.focus, true); } }

  EE.chartdesk = { open: open, close: close, refresh: refresh, isOpen: function () { return !!S; }, renderChartSheet: renderChartSheet, paintDispatch: paintDispatch };
})();
