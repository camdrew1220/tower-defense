// hulls3d.js: the ships of the battle as geometry: every enemy type and HMS
// Victory. Each is described by a spec (hull lines, painted bands, gun decks,
// castles, masts and sails, fittings) and built once into a few merged
// geometries, which every ship of that type shares.
//   parts(type, nation) -> { spec, solid, fine, sails, flags, rope, masts, ... }
//     solid  hull, guns, masts; fine: small deck fittings, hidden when far off
//     masts  where each may break, for ships3d's damage and sinking
// Hulls face +x with the waterline at y = 0. Browser only.
(function () {
  "use strict";
  if (typeof THREE === "undefined") return;
  var EE = window.EE, K = EE.modelkit3d, Kit = K.Kit, KIND = K.KIND, FLAG = K.FLAG;

  var SPAR = 0x5a3d22, DARK = 0x33241a, IRON = 0x1c1d20, GOLD = 0xe0ae42, ROPE = 0x8a744e, GLASS = 0xffe2a0;
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function mix(a, b, t) { return a + (b - a) * t; }

  // ---------------- hull lines ----------------

  // t runs stern (0) to bow (1); s runs keel (0) to rail (1).
  function lines(h) {
    var L = h.len, B = h.beam / 2;
    function plan(t, s) {
      if (t < 0.5) { var st = h.stern * (0.35 + 0.65 * Math.pow(s, 0.7)); return st + (1 - st) * Math.sin(t * Math.PI); }
      return Math.pow(Math.cos((t - 0.5) * Math.PI), mix(h.fine + 0.5, h.fine, s)); // finer below, fuller above
    }
    function section(s) { return Math.pow(Math.sin(Math.min(1, s * 1.08) * Math.PI / 2), h.full || 0.55) * (1 - h.tumble * Math.max(0, (s - 0.62) / 0.38)); }
    function top(t) { return h.free + h.sheer * Math.pow(2 * t - 1, 2) + Math.max(0, t - 0.8) * h.bowRise; }
    function x(t, s) { return (t - 0.5) * L + (s === undefined ? 0 : (h.rake || 0.05) * Math.pow(s, 1.4) * Math.pow(clamp01((t - 0.75) / 0.25), 2) - (h.counter || 0) * Math.max(0, s - 0.4) * clamp01(1 - t / 0.12)); }
    function y(t, s) { return -h.draft + (h.draft + top(t)) * s; }
    function z(t, s) { return B * plan(t, s) * section(s); }
    function sAt(t, yy) { return clamp01((yy + h.draft) / (h.draft + top(t))); }
    // Height of the castles (raised decks) above the rail at t.
    function castle(t) { var c = 0; (h.castles || []).forEach(function (k) { if (t > k[0] && t < k[1]) c += k[2]; }); return c; }
    function deckY(t) { var c = castle(t); return top(t) + c - (c ? h.rail || 0.02 : h.bulwark); }
    return { plan: plan, top: top, x: x, y: y, z: z, sAt: sAt, castle: castle, deckY: deckY, tOf: function (xx) { return clamp01(xx / L + 0.5); } };
  }

  function buildHull(kit, h) {
    var S = lines(h), T = [0, 0.05, 0.13, 0.24, 0.36, 0.5, 0.62, 0.72, 0.8, 0.87, 0.93, 0.97, 1], i, j;
    (h.castles || []).forEach(function (k) { [k[0], k[1]].forEach(function (t) { if (t > 0.01 && t < 0.99) T.push(t); }); });
    T = T.sort(function (a, b) { return a - b; }).filter(function (t, i) { return !i || t - T[i - 1] > 0.004; });
    var sw = h.draft / (h.draft + h.free), rows = [0, sw * 0.35, sw * 0.7, sw], bands = h.bands || [];
    var marks = []; bands.forEach(function (b) { marks.push(b[0], b[1]); }); marks.push(1);
    marks.sort(function (a, b) { return a - b; }).forEach(function (f) { var s = sw + (1 - sw) * f; if (s > rows[rows.length - 1] + 0.008) rows.push(s); });
    function colourAt(s) {
      if (s < sw) return h.bottom;
      var f = (s - sw) / (1 - sw);
      for (var i = 0; i < bands.length; i++) if (f >= bands[i][0] && f <= bands[i][1]) return bands[i][2];
      return h.colour;
    }
    var hull = [], hullC = [], deck = [], deckC = [], in_ = [], inC = [];
    function quad(list, cols, a, b, c, d, col) { list.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]); cols.push(col, col); }
    function P(t, s, side) { return [S.x(t, s), S.y(t, s), side * S.z(t, s)]; }
    function rail(t, c, side) { var z = S.z(t, 1) * (1 - 0.35 * c / h.beam); return [S.x(t, 1), S.top(t) + c, side * z]; } // top of a castle's side
    for (i = 0; i < T.length - 1; i++) {
      var t0 = T[i], t1 = T[i + 1], c = S.castle((t0 + t1) / 2);
      [1, -1].forEach(function (sd) {
        for (j = 0; j < rows.length - 1; j++) quad(hull, hullC, P(t0, rows[j], sd), P(t1, rows[j], sd), P(t1, rows[j + 1], sd), P(t0, rows[j + 1], sd), colourAt((rows[j] + rows[j + 1]) / 2));
        if (c) quad(hull, hullC, P(t0, 1, sd), P(t1, 1, sd), rail(t1, c, sd), rail(t0, c, sd), h.castleColour || h.colour);
      });
      // deck, and a bulkhead wherever its level steps
      var dy = c ? S.top(t0) + c - (h.rail || 0.02) : S.top(t0) - h.bulwark, dy1 = c ? S.top(t1) + c - (h.rail || 0.02) : S.top(t1) - h.bulwark;
      var w0 = c ? S.z(t0, 1) * 0.99 : S.z(t0, S.sAt(t0, dy)), w1 = c ? S.z(t1, 1) * 0.99 : S.z(t1, S.sAt(t1, dy1)), x0 = S.x(t0, 1), x1 = S.x(t1, 1);
      quad(deck, deckC, [x0, dy, w0], [x1, dy1, w1], [x1, dy1, -w1], [x0, dy, -w0], h.deck);
      if (i) {
        var cp = S.castle((T[i - 1] + t0) / 2), low = Math.min(cp, c), high = Math.max(cp, c);
        if (high - low > 0.005) {
          var yl = S.top(t0) + (low ? low - (h.rail || 0.02) : -h.bulwark), yh = S.top(t0) + high - (h.rail || 0.02), zz = S.z(t0, 1) * 0.98, xx = S.x(t0, 1), n = 4;
          quad(in_, inC, [xx, yl, zz], [xx, yl, -zz], [xx, yh, -zz], [xx, yh, zz], h.bulkhead || 0x9a6a3c);
          kit.tagged({ kind: KIND.plain }, function () {
            for (var d = 0; d < n; d++) this.box(0x3a2718, xx + (cp > c ? 0.003 : -0.003), mix(yl, yh, 0.45), (d - (n - 1) / 2) * zz * 0.42, 0.004, (yh - yl) * 0.62, zz * 0.2);
          });
        }
      }
    }
    // The flat stern, up to the taffrail.
    var ct = S.castle(0.01), crown = h.crown || 0, tr = [];
    for (j = 0; j < rows.length; j++) tr.push([S.x(0, rows[j]), S.y(0, rows[j]), S.z(0, rows[j])]);
    if (ct) { var r0 = rail(0, ct, 1); tr.push(r0); }
    for (j = 0; j < tr.length - 1; j++) quad(hull, hullC, [tr[j][0], tr[j][1], tr[j][2]], [tr[j + 1][0], tr[j + 1][1], tr[j + 1][2]], [tr[j + 1][0], tr[j + 1][1], -tr[j + 1][2]], [tr[j][0], tr[j][1], -tr[j][2]], h.transom || h.colour);
    var tt = tr[tr.length - 1];
    if (crown) for (i = 0; i < 6; i++) { // an arched taffrail
      var u0 = i / 6 * 2 - 1, u1 = (i + 1) / 6 * 2 - 1;
      quad(hull, hullC, [tt[0], tt[1], u0 * tt[2]], [tt[0], tt[1], u1 * tt[2]], [tt[0] - 0.004, tt[1] + crown * (1 - u1 * u1), u1 * tt[2]], [tt[0] - 0.004, tt[1] + crown * (1 - u0 * u0), u0 * tt[2]], h.transom || h.colour);
    }
    kit.tagged({ kind: KIND.hull }, function () { this.tris(hull, hullC); });
    kit.tagged({ kind: KIND.deck }, function () { this.tris(deck, deckC); this.tris(in_, inC); });
    // Dark ribs inside at midships: what shows if her back breaks.
    var ry = S.top(0.5) - h.bulwark - 0.004, rh = ry + h.draft * 0.6;
    [1, -1].forEach(function (f) { kit.tagged({ half: f }, function () { this.box(0x1a120c, f * 0.004, ry - rh / 2, 0, 0.004, rh, h.beam * 0.78); }); });
    // Rail caps, main wale, stem and keel, rudder.
    var rr = h.railR || 0.006;
    for (i = 0; i < T.length - 1; i++) [1, -1].forEach(function (sd) {
      var c = S.castle((T[i] + T[i + 1]) / 2), a = c ? rail(T[i], c, sd) : P(T[i], 1, sd), b = c ? rail(T[i + 1], c, sd) : P(T[i + 1], 1, sd);
      kit.spar(h.railColour || 0x8a5a30, a, b, rr, rr, 4);
      if (h.trim && c) kit.spar(h.trim, P(T[i], 1, sd), P(T[i + 1], 1, sd), rr * 0.7, rr * 0.7, 3);
      if (h.wale) { var s = sw + (1 - sw) * h.wale; kit.spar(h.waleColour || 0x1a1512, P(T[i], s, sd), P(T[i + 1], s, sd), rr * 0.9, rr * 0.9, 4); }
    });
    var stem = []; for (i = 0; i <= 5; i++) stem.push([S.x(1, i / 5) + 0.004, S.y(1, i / 5), 0]);
    for (i = 0; i < 5; i++) kit.spar(h.stem || 0x4a3220, stem[i], stem[i + 1], rr * 1.5, rr * 1.5, 4);
    kit.box(h.bottom, -h.len * 0.02, -h.draft - 0.006, 0, h.len * 0.86, 0.018, 0.014);
    kit.box(h.stem || 0x4a3220, S.x(0) - 0.016, (S.top(0) * 0.3 - h.draft) / 2, 0, 0.028, h.draft + S.top(0) * 0.3, 0.012);
    return S;
  }

  // Rows of gunports: a black port, a raised lid with a red lining, a muzzle.
  function buildPorts(kit, fine, S, h) {
    (h.ports || []).forEach(function (row) {
      for (var i = 0; i < row.n; i++) {
        var t = mix(row.from, row.to, row.n === 1 ? 0.5 : i / (row.n - 1)), castle = row.castle ? S.castle(t) : 0;
        var y = castle ? S.top(t) + castle * 0.45 : S.top(t) - S.top(0.5) + row.y, s = castle ? 1 : S.sAt(t, y);
        var z = S.z(t, s), z2 = S.z(t + 0.02, s), x = S.x(t), yaw = Math.atan2(z - z2, 0.02 * h.len), w = h.portW;
        [1, -1].forEach(function (sd) {
          kit.box(0x120d0a, x, y, sd * (z + 0.001), w, w * 0.9, 0.008, sd * yaw);
          kit.tagged({ kind: KIND.metal, id: 1 }, function () { this.spar(IRON, [x, y - w * 0.05, sd * (z - 0.004)], [x, y - w * 0.02, sd * (z + (h.gunOut || 0.028))], w * 0.24, w * 0.21, 5); });
          if (h.lids) fine.tagged({ kind: KIND.trim, id: 0.35 + 0.6 * K.rand(i, sd * 7 + Math.round(row.y * 99)) }, function () {
            this.box(h.lids, x, y + w * 0.58, sd * (z + w * 0.24), w, 0.004, w * 0.55, sd * yaw, sd * 0.5);
          });
        });
      }
    });
  }

  // Stern galleries: rows of lit windows between gilded pillars, with balconies.
  function gallery(kit, fine, S, h, o) {
    var gold = o.gold || GOLD;
    o.rows.forEach(function (r) {
      var s = S.sAt(0, r.y), over = r.y > S.top(0), zz = (over ? S.z(0, 1) * 0.97 : S.z(0, s)) * 0.92, x = S.x(0, over ? 1 : s) - 0.006;
      for (var i = 0; i < r.n; i++) {
        var z = ((i + 0.5) / r.n * 2 - 1) * zz;
        kit.tagged({ glow: 1 }, function () { this.box(0xd9b878, x, r.y, z, 0.006, r.h, zz * 2 / r.n * 0.62); });
        fine.box(0x3a2718, x - 0.003, r.y, z, 0.003, r.h, 0.0035); fine.box(0x3a2718, x - 0.003, r.y, z, 0.003, 0.0035, zz * 2 / r.n * 0.62);
      }
      kit.tagged({ kind: KIND.brass }, function () {
        for (var i = 0; i <= r.n; i++) this.box(gold, x - 0.003, r.y, (i / r.n * 2 - 1) * zz, 0.008, r.h * 1.15, 0.008);
        this.box(gold, x - 0.004, r.y - r.h * 0.66, 0, 0.016, 0.01, zz * 2.06);
        this.box(gold, x - 0.004, r.y + r.h * 0.66, 0, 0.012, 0.008, zz * 2.06);
        if (r.balcony) { // a walk with a balustrade
          this.box(gold, x - 0.028, r.y - r.h * 0.6, 0, 0.05, 0.007, zz * 1.8);
          for (var b = 0; b <= 8; b++) this.box(gold, x - 0.05, r.y - r.h * 0.35, (b / 8 * 2 - 1) * zz * 0.88, 0.004, r.h * 0.45, 0.005);
          this.box(gold, x - 0.05, r.y - r.h * 0.12, 0, 0.007, 0.006, zz * 1.8);
        }
      });
      if (r.quarter) [1, -1].forEach(function (sd) { // and round the ship's quarter
        var t = 0.055, z = S.z(t, over ? 1 : S.sAt(t, r.y));
        kit.box(h.colour, S.x(t), r.y, sd * (z + 0.008), r.quarter, r.h * 1.5, 0.03);
        kit.tagged({ glow: 1 }, function () { for (var q = -1; q <= 1; q++) this.box(0xd9b878, S.x(t) + q * r.quarter * 0.3, r.y, sd * (z + 0.024), r.quarter * 0.2, r.h * 0.95, 0.004); });
        kit.tagged({ kind: KIND.brass }, function () { this.box(gold, S.x(t), r.y - r.h * 0.8, sd * (z + 0.012), r.quarter * 1.1, 0.008, 0.036); this.box(gold, S.x(t), r.y + r.h * 0.8, sd * (z + 0.012), r.quarter * 1.1, 0.008, 0.036); });
      });
    });
    if (h.crown) kit.tagged({ kind: KIND.brass }, function () { // carved work along the taffrail
      var y = S.top(0) + S.castle(0.01), z = S.z(0, 1) * 0.97, x = S.x(0, 1) - 0.006, n = 8;
      for (var i = 0; i < n; i++) {
        var u0 = i / n * 2 - 1, u1 = (i + 1) / n * 2 - 1;
        this.spar(gold, [x, y + h.crown * (1 - u0 * u0), u0 * z], [x, y + h.crown * (1 - u1 * u1), u1 * z], 0.007, 0.007, 4);
      }
      this.ball(gold, x, y + h.crown * 0.55, 0, h.crown * 0.32, 6);
    });
  }

  function lantern(kit, x, y, z, s) {
    kit.tagged({ kind: KIND.brass }, function () { this.cyl(GOLD, x, y - 0.026 * s, z, 0.004 * s, 0.018 * s, 4); this.cyl(GOLD, x, y + 0.02 * s, z, 0.015 * s, 0.012 * s, 6, 0.2); });
    kit.tagged({ glow: 1 }, function () { this.cyl(GLASS, x, y - 0.01 * s, z, 0.011 * s, 0.03 * s, 6, 1.15); });
  }

  // ---------------- deck fittings ----------------

  function boat(kit, x, y, z, len, colour, ry) { // a ship's boat, open, on its chocks
    var w = len * 0.3, h = len * 0.2;
    kit.box(colour, x, y + h / 2, z + w * 0.42, len * 0.72, h, 0.006, ry); kit.box(colour, x, y + h / 2, z - w * 0.42, len * 0.72, h, 0.006, ry);
    kit.box(0x6b4a2c, x, y + h * 0.2, z, len * 0.72, 0.006, w * 0.8, ry);
    [1, -1].forEach(function (s) { kit.spar(colour, [x + len * 0.36, y + h * 0.5, z + s * w * 0.42], [x + len * 0.52, y + h * 0.75, z], h * 0.45, h * 0.4, 4); });
    kit.box(colour, x - len * 0.36, y + h * 0.5, z, 0.006, h, w * 0.85, ry);
    [-0.15, 0.1].forEach(function (f) { kit.box(0xb58a58, x + len * f, y + h * 0.75, z, 0.012, 0.004, w * 0.82, ry); });
  }
  function hatch(kit, x, y, w, d) { kit.box(0x6b4526, x, y + 0.004, 0, w, 0.012, d); kit.box(0x20160e, x, y + 0.009, 0, w * 0.8, 0.006, d * 0.8); for (var i = -1; i <= 1; i++) kit.box(0x8a5e36, x + i * w * 0.24, y + 0.012, 0, 0.004, 0.004, d * 0.8); }
  function barrel(kit, x, y, z, r) { kit.cyl(0x7a4f2a, x, y, z, r, r * 2.1, 7, 0.86); kit.cyl(0x26221d, x, y + r * 0.6, z, r * 1.04, r * 0.18, 7); kit.cyl(0x26221d, x, y + r * 1.4, z, r * 1.0, r * 0.18, 7); }
  function deckGun(kit, x, y, z, s, sd) { // on a small red carriage, looking out over the side
    kit.box(0x8a3a24, x, y + 0.008 * s, z, 0.018 * s, 0.012 * s, 0.034 * s);
    kit.tagged({ kind: KIND.metal }, function () { this.spar(IRON, [x, y + 0.018 * s, z - sd * 0.016 * s], [x, y + 0.021 * s, z + sd * 0.034 * s], 0.0075 * s, 0.0055 * s, 6); });
  }

  // ---------------- masts and sails ----------------

  // A square sail across the ship, braced round so it shows its face from
  // above, bellied out forward with an arched foot.
  function squareSail(x, y0, y1, w0, w1, brace) {
    var c = Math.cos(brace), s = Math.sin(brace), belly = 0.2 * w0, lean = (y1 - y0) * 0.16;
    return K.sheet(function (u, v) {
      var a = (0.5 - u) * mix(w0, w1, v), f = belly * Math.sin(Math.PI * mix(0.06, 0.94, u)) * (0.3 + 0.7 * Math.sin(Math.PI * mix(0.12, 0.97, v))) + 0.012 - lean * (v - 0.5);
      return [x + f * c + a * s, mix(y0, y1, v) + (1 - v) * 0.1 * (y1 - y0) * Math.sin(Math.PI * u), a * c - f * s];
    }, 6, 4);
  }
  // A fore-and-aft sail between four corners, bellied to one side.
  function foreAft(a, b, c, d, belly) { // a clew, b tack, c peak, d throat
    return K.sheet(function (u, v) {
      var p = [0, 0, 0];
      for (var k = 0; k < 3; k++) p[k] = mix(mix(a[k], b[k], u), mix(c[k], d[k], u), v);
      p[2] += belly * Math.sin(Math.PI * Math.pow(u, 0.85)) * (0.25 + 0.75 * Math.sin(Math.PI * mix(0.1, 0.92, v)));
      return p;
    }, 5, 4);
  }

  function buildRig(B, S, sp) {
    var kit = B.kit, h = sp.hull, sails = B.sails, sailN = 0, bow = [S.x(1, 1), S.top(1) - 0.004, 0], end = null, tops = [], R = sp.r || 0.014;
    var steeve = sp.steeve || 0.36;
    function addSail(g, m, ref, w, shade) {
      var id = (++sailN * 0.137) % 1, c = Math.round(255 * (shade || 1) * (0.94 + 0.06 * K.rand(sailN, 5)));
      sails.tag = { mast: m, half: B.halfOf(m), glow: w, ref: ref, id: id };
      sails.push(g, (c << 16) | (c << 8) | Math.round(c * 0.985));
    }
    if (sp.bowsprit) {
      end = [bow[0] + sp.bowsprit * Math.cos(steeve), bow[1] + sp.bowsprit * Math.sin(steeve), 0];
      kit.spar(SPAR, [bow[0] - 0.05, bow[1] - 0.02, 0], [mix(bow[0], end[0], 0.6), mix(bow[1], end[1], 0.6), 0], R * 0.95, R * 0.7, 6);
      kit.spar(SPAR, [mix(bow[0], end[0], 0.5), mix(bow[1], end[1], 0.5) + R * 0.7, 0], [end[0], end[1] + R * 0.6, 0], R * 0.5, R * 0.3, 5);
      B.lines.push({ a: end, b: [bow[0] - 0.01, 0.02, 0] });
    }
    sp.masts.forEach(function (m, mi) {
      var no = mi + 1, base = S.deckY(S.tOf(m.x)), rake = m.rake || 0.03, r = m.r || R, brace = m.brace === undefined ? 0.5 : m.brace;
      var at = function (f) { return [m.x - rake * m.h * f, base + m.h * f, 0]; };
      var j1 = m.joint || 0.44, j2 = 0.74, two = !!m.rig;
      B.masts.push({ x: m.x, base: base, h: m.h, breaks: [base, base + m.h * (two ? j1 : 0.42), base + m.h * (two ? j2 : 0.42)] });
      var ropes = function (a, b, ref) { B.lines.push({ a: a, b: b, mast: no, ref: ref }); };
      var half = B.halfOf(no);
      kit.tagged({ mast: no, half: half, ref: base }, function () {
        this.spar(SPAR, [m.x, base - 0.03, 0], at(two ? j1 + 0.05 : 0.45), r, r * 0.86, 7);
        if (two) [0.12, 0.24].forEach(function (f) { var p = at(f); kit.cyl(0x2a1c12, p[0], p[1], 0, r * 1.08, 0.012, 7); });
      });
      kit.tagged({ mast: no, half: half, ref: base + m.h * (two ? j1 : 0.42) }, function () {
        this.spar(SPAR, at(two ? j1 : 0.42), at(two ? j2 + 0.03 : 1), r * 0.72, r * (two ? 0.5 : 0.36), 6);
        if (two) { var p = at(j1); this.box(0x6b4a2a, p[0] + 0.006, p[1], 0, r * 5, 0.01, r * 8.5); } // the fighting top
      });
      if (two) kit.tagged({ mast: no, half: half, ref: base + m.h * j2 }, function () { this.spar(SPAR, at(j2), at(1), r * 0.45, r * 0.24, 5); var q = at(j2); this.box(0x6b4a2a, q[0], q[1], 0, r * 2.4, 0.007, r * 4.4); });
      var tip = at(1); tops.push(tip);
      kit.tagged({ mast: no, half: half, ref: base + m.h * (two ? j2 : 0.42), kind: KIND.brass }, function () { this.ball(GOLD, tip[0], tip[1] + 0.004, 0, r * 0.5, 5); });

      if (m.rig) {
        var w0 = h.beam * m.width;
        m.tiers = m.tiers || [[0.13, 0.4, 1], [0.44, 0.71, 0.84], [0.75, 0.92, 0.6]];
        m.tiers.forEach(function (t, ti) {
          var lo = at(t[0]), hi = at(t[1]), wb = w0 * t[2], wt = wb * 0.84, ref = t[0] < j1 - 0.02 ? base : t[0] < j2 - 0.02 ? base + m.h * j1 : base + m.h * j2;
          addSail(squareSail(hi[0], lo[1], hi[1], wb, wt, brace), no, ref, wb, 1 - ti * 0.015);
          var c = Math.cos(brace), s = Math.sin(brace), e = wt / 2 + 0.022, yx = hi[0] + 0.012 - (hi[1] - lo[1]) * 0.08;
          kit.tagged({ mast: no, half: half, ref: ref }, function () {
            this.spar(0x3b281a, [yx, hi[1] + 0.006, 0], [yx + e * s, hi[1] + 0.006, e * c], r * 0.42, r * 0.2, 5);
            this.spar(0x3b281a, [yx, hi[1] + 0.006, 0], [yx - e * s, hi[1] + 0.006, -e * c], r * 0.42, r * 0.2, 5);
          });
          [1, -1].forEach(function (sd) { var up = at(Math.min(1, t[1] + 0.1)); ropes([yx + sd * e * s, hi[1] + 0.006, sd * e * c], up, ref); }); // lifts
        });
        // Shrouds with a few ratlines, to the ship's side.
        var topP = at(j1), y0 = S.top(S.tOf(m.x)) + S.castle(S.tOf(m.x));
        [1, -1].forEach(function (sd) {
          var foot = [];
          for (var k = 0; k < 4; k++) { var fx = m.x - 0.045 * h.len * (k - 0.6), ft = S.tOf(fx); foot.push([fx, y0, sd * S.z(ft, 1) * 1.02]); ropes([topP[0], topP[1], sd * r * 3], foot[k], base); }
          for (var q = 1; q < 6; q++) ropes(lerp3(foot[0], [topP[0], topP[1], sd * r * 3], q / 6), lerp3(foot[3], [topP[0], topP[1], sd * r * 3], q / 6), base);
          ropes([at(j2)[0], at(j2)[1], sd * r], [topP[0], topP[1], sd * r * 4], base + m.h * j1);
        });
      } else [1, -1].forEach(function (sd) {
        for (var k = 0; k < 2; k++) { var fx = m.x - 0.03 - k * 0.045; ropes([at(0.72)[0], at(0.72)[1], 0], [fx, S.top(S.tOf(fx)), sd * S.z(S.tOf(fx), 1)], base); }
      });

      if (m.gaff) { // fore-and-aft: boom along the foot, gaff at the head
        var g = m.gaff, f0 = at(g.foot), f1 = at(g.throat), aft = -r * 0.8, sway = g.len * (g.out === undefined ? 0.34 : g.out);
        var tack = [f0[0] + aft, f0[1], 0], throat = [f1[0] + aft, f1[1], 0], clew = [tack[0] - g.len, tack[1] + 0.012, sway], peak = [throat[0] - g.len * 0.72, throat[1] + g.rise, sway * 0.86];
        addSail(foreAft(clew, tack, peak, throat, g.len * 0.2), no, base, g.len * 0.8, g.shade);
        kit.tagged({ mast: no, half: half, ref: base }, function () { this.spar(0x3b281a, throat, lerp3(throat, peak, 1.06), r * 0.45, r * 0.25, 5); this.spar(0x3b281a, tack, lerp3(tack, clew, 1.06), r * 0.5, r * 0.32, 5); });
        ropes(peak, at(0.96), base);
        if (g.top) addSail(foreAft(lerp3(throat, peak, 0.98), [throat[0], throat[1] + 0.012, 0], at(0.97), at(0.98), 0.03), no, base + m.h * 0.42, g.len * 0.5, 1);
      }
      if (m.lug) { // a gunboat's lugsail, hung slantwise across the mast
        var l = m.lug, b0 = at(0.16), b1 = at(0.86), so = l * 0.26;
        addSail(foreAft([b0[0] - l * 0.62, b0[1] + 0.015, so], [b0[0] + l * 0.36, b0[1], -so * 0.4], [b1[0] - l * 0.5, b1[1] + 0.07, so * 0.8], [b1[0] + l * 0.3, b1[1] - 0.07, -so * 0.3], l * 0.22), no, base, l * 0.8, 1);
        kit.tagged({ mast: no, half: half, ref: base }, function () { this.spar(0x3b281a, [b1[0] + l * 0.34, b1[1] - 0.078, -so * 0.34], [b1[0] - l * 0.54, b1[1] + 0.076, so * 0.86], r * 0.5, r * 0.35, 5); });
      }
      if (end) (m.jibs || []).forEach(function (j, ji) { // headsails, set out to leeward
        var head = at(j[0]), tk = lerp3(bow, end, j[1]), cl = [mix(m.x, tk[0], j[2] || 0.22), base + 0.045 + ji * 0.012, 0.07 + ji * 0.012];
        addSail(foreAft(cl, tk, [head[0], head[1], 0], [head[0] + 0.004, head[1] + 0.002, 0], 0.055), no, base, 0.14, 1);
        ropes(tk, head, base);
      });
      (m.flags || []).forEach(function (f) { B.flags.push({ row: f[0], at: [tip[0], tip[1] - 0.004 - (f[4] || 0), 0], w: f[1], h: f[2], taper: f[3], mast: no }); });
    });
    for (var i = 0; i < tops.length; i++) { // stays, each mast forward
      var fwd = i === 0 ? (end || bow) : [sp.masts[i - 1].x, S.deckY(S.tOf(sp.masts[i - 1].x)) + sp.masts[i - 1].h * 0.42, 0];
      B.lines.push({ a: lerp3([sp.masts[i].x, B.masts[i].base, 0], tops[i], 0.74), b: fwd, mast: i + 1, ref: B.masts[i].breaks[1] });
    }
    if (sp.ensign) { // the national colours, on a staff over the stern
      var st = sp.ensign, sy = S.top(0) + S.castle(0.01) + (h.crown || 0) * 0.8, sx = S.x(0, 1), tipE = [sx - 0.05, sy + st[1] * 1.7, 0];
      kit.tagged({ half: -1 }, function () { this.spar(SPAR, [sx + 0.006, sy - 0.015, 0], tipE, 0.0055, 0.004, 5); });
      kit.tagged({ half: -1, kind: KIND.brass }, function () { this.ball(GOLD, tipE[0], tipE[1], 0, 0.008, 5); });
      B.flags.push({ row: FLAG.ensign, at: [tipE[0], tipE[1] - 0.004, 0], w: st[0], h: st[1], taper: 0 });
    }
  }
  function lerp3(a, b, t) { return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]; }

  // ---------------- the fleet ----------------

  // How each navy paints its line-of-battle ships.
  var PAINT = {
    france: { side: 0x201b18, band: 0xd9a63c, castle: 0x201b18, lids: 0xb0402a, flag: 0x1d2a4c, flagBand: 0xe3b44c, transom: 0x2c3a66 },
    denmark: { side: 0x2a201a, band: 0xe6cf92, castle: 0x5a2018, lids: 0xa8231e, flag: 0x5e1a18, flagBand: 0xead9a4, transom: 0x7a1f1c },
    spain: { side: 0x231a17, band: 0xb23a28, castle: 0x231a17, lids: 0xe0b34a, flag: 0x7a1d1c, flagBand: 0xe6b440, transom: 0x8c2420 }
  };

  function spec(type, nation, size) {
    var k = size, P = PAINT[nation] || PAINT.france;
    switch (type) {
      case "gunboat": return {
        hull: { len: k.len, beam: k.beam, free: 0.066, draft: 0.05, sheer: 0.03, stern: 0.74, tumble: 0, bowRise: 0.1, bulwark: 0.03, fine: 0.62, full: 0.5, rake: 0.05,
          colour: 0x8a5a30, bottom: 0x3f2c1c, deck: 0xc59a66, transom: 0x6b4424, bands: [[0.5, 0.82, 0x3a2a1e]], railColour: 0xb98a52, railR: 0.008, stem: 0x4a3220 },
        r: 0.013, masts: [{ x: -0.03, h: 0.47, lug: 0.42, rake: 0.02, flags: [[FLAG.pennant, 0.13, 0.03, 0.8]] }], ensign: [0.13, 0.085],
        extra: function (kit, fine, S) {
          // one great gun on a slide in the bows, and her crew
          kit.box(0x6e4524, 0.15, 0.052, 0, 0.17, 0.018, 0.075); kit.box(0x8a3a24, 0.14, 0.072, 0, 0.11, 0.026, 0.055);
          kit.tagged({ kind: KIND.metal }, function () { this.spar(IRON, [0.075, 0.098, 0], [0.31, 0.108, 0], 0.027, 0.018, 9); this.spar(IRON, [0.3, 0.1076, 0], [0.318, 0.1084, 0], 0.023, 0.023, 9); this.ball(IRON, 0.07, 0.098, 0, 0.014, 6); });
          fine.man(0.06, 0.04, 0.062, 0.1, { coat: 0x3b5a96, legs: 0xe3dcc8, hat: 0x7a1f1c, ry: -0.5, pose: "haul" });
          fine.man(-0.2, 0.05, 0.0, 0.105, { coat: 0x2a3f74, legs: 0xe3dcc8, hat: 0x17181c, ry: 0 });
          fine.tagged({ kind: KIND.trim, id: 0.62 }, function () { barrel(this, -0.12, 0.04, -0.05, 0.016); for (var i = 0; i < 3; i++) this.ball(IRON, 0.02 + i * 0.018, 0.048, -0.06, 0.008, 5); });
          for (var i = 0; i < 4; i++) [1, -1].forEach(function (s) { // sweeps shipped along her sides
            kit.tagged({ kind: KIND.trim, id: 0.42 + 0.5 * K.rand(i, s + 9) }, function () { this.spar(0xd2a86c, [-0.17 + i * 0.095, S.top(0.4) + 0.006, s * 0.1], [-0.235 + i * 0.095, -0.004, s * 0.235], 0.0045, 0.0045, 4); this.box(0xd2a86c, -0.238 + i * 0.095, -0.002, s * 0.24, 0.016, 0.004, 0.04, 0, s * 0.3); });
          });
          lantern(kit, S.x(0) + 0.015, S.top(0) + 0.035, 0.05, 0.9);
        }
      };
      case "cutter": return {
        hull: { len: k.len * 1.04, beam: k.beam * 0.94, free: 0.056, draft: 0.05, sheer: 0.026, stern: 0.6, tumble: 0, bowRise: 0.06, bulwark: 0.022, fine: 0.95, full: 0.62, rake: 0.05, counter: 0.05,
          colour: 0xb07a40, bottom: 0x232019, deck: 0xd2a970, transom: 0x7d5228, bands: [[0.0, 0.28, 0x1f1c1a], [0.62, 0.9, 0x24406e]], railColour: 0xe9dcb8, railR: 0.0055, ports: [{ y: 0.03, n: 4, from: 0.26, to: 0.66 }], portW: 0.018, gunOut: 0.018 },
        r: 0.0115, steeve: 0.17, bowsprit: 0.34,
        masts: [{ x: 0.06, h: 0.62, rake: 0.05, gaff: { foot: 0.09, throat: 0.6, len: 0.36, rise: 0.14, top: true }, jibs: [[0.94, 1, 0.3], [0.72, 0.55, 0.3], [0.5, 0.08, 0.25]], flags: [[FLAG.pennant, 0.22, 0.028, 0.85]] }],
        ensign: [0.12, 0.08],
        extra: function (kit, fine, S) {
          fine.man(-0.17, 0.035, 0.02, 0.09, { coat: 0x2a3f74, hat: 0x17181c });
          fine.man(0.13, 0.035, -0.02, 0.085, { coat: 0xe4ddc9, legs: 0x3a4f80, hat: 0x7a1f1c, pose: "haul" });
          fine.tagged({ kind: KIND.trim, id: 0.55 }, function () { hatch(this, -0.06, 0.036, 0.05, 0.05); });
          lantern(kit, S.x(0) + 0.0, S.top(0) + 0.035, 0, 0.9);
        }
      };
      case "raider": return {
        hull: { len: k.len * 1.05, beam: k.beam, free: 0.052, draft: 0.036, sheer: 0.026, stern: 0.5, tumble: 0.05, bowRise: 0.08, bulwark: 0.02, fine: 1.0, full: 0.6, rake: 0.1, counter: 0.07,
          colour: 0x1a1614, bottom: 0x5a1c14, deck: 0x9a6c40, transom: 0x8c2a1c, bands: [[0.46, 0.74, 0xc8432b]], railColour: 0x2a221d, railR: 0.006, ports: [{ y: 0.03, n: 5, from: 0.2, to: 0.7 }], portW: 0.02, gunOut: 0.022 },
        r: 0.012, steeve: 0.2, bowsprit: 0.33,
        masts: [
          { x: 0.15, h: 0.52, rake: 0.17, gaff: { foot: 0.1, throat: 0.62, len: 0.23, rise: 0.1, out: 0.3 }, jibs: [[0.9, 1, 0.3], [0.66, 0.4, 0.3]] },
          { x: -0.12, h: 0.6, rake: 0.17, gaff: { foot: 0.1, throat: 0.62, len: 0.33, rise: 0.12, out: 0.36, top: true }, flags: [[FLAG.pennant, 0.46, 0.04, 0.85]] }
        ],
        ensign: [0.14, 0.09],
        extra: function (kit, fine, S) {
          kit.tagged({ kind: KIND.metal }, function () { this.spar(IRON, [0.0, 0.062, 0], [0.12, 0.068, 0], 0.013, 0.009, 7); this.cyl(IRON, 0.03, 0.035, 0, 0.022, 0.018, 7); }); // a pivot gun amidships
          kit.tagged({ kind: KIND.brass }, function () { this.add(K.shapes.ball(5), GOLD, S.x(1, 1) + 0.03, S.top(1) - 0.012, 0, 0.026, 0.012, 0.012, 0, 0, 0.3); });
          fine.man(-0.24, 0.045, 0, 0.1, { coat: 0x201c1a, legs: 0xb8a888, hat: 0xc8432b });
          fine.man(0.05, 0.036, 0.045, 0.09, { coat: 0xe4ddc9, legs: 0x4a3a2c, hat: 0xc8432b, pose: "haul" });
          lantern(kit, S.x(0) + 0.0, S.top(0) + 0.035, 0, 1);
        }
      };
      case "liner": return {
        hull: { len: k.len, beam: k.beam, free: 0.15, draft: 0.085, sheer: 0.03, stern: 0.74, tumble: 0.16, bowRise: 0.08, bulwark: 0.045, rail: 0.016, fine: 0.5, full: 0.42, rake: 0.05, counter: 0.03,
          colour: P.side, bottom: 0xa4603a, deck: 0xcfa068, transom: P.transom, castleColour: P.castle, bulkhead: 0xb98a52, crown: 0.022, trim: P.band, railColour: 0xc79a58, wale: 0.52,
          castles: [[0, 0.4, 0.034], [0, 0.16, 0.03], [0.77, 1, 0.03]],
          bands: [[0.14, 0.44, P.band], [0.6, 0.88, P.band]],
          ports: [{ y: 0.044, n: 11, from: 0.1, to: 0.84 }, { y: 0.112, n: 11, from: 0.12, to: 0.86 }, { y: 0, n: 4, from: 0.17, to: 0.37, castle: true }], portW: 0.027, lids: P.lids },
        r: 0.0165, steeve: 0.4, bowsprit: 0.3,
        masts: [
          { x: 0.26, h: 0.72, rig: "square", width: 1.55, jibs: [[0.82, 1, 0.3], [0.62, 0.55, 0.3]] },
          { x: -0.05, h: 0.82, rig: "square", width: 1.72, flags: [[FLAG.pennant, 0.34, 0.03, 0.8]] },
          { x: -0.33, h: 0.6, rig: "square", width: 1.2, tiers: [[0.45, 0.71, 1], [0.75, 0.92, 0.72]], gaff: { foot: 0.1, throat: 0.38, len: 0.24, rise: 0.09 } }
        ],
        ensign: [0.21, 0.135],
        extra: function (kit, fine, S, h) {
          gallery(kit, fine, S, h, { rows: [{ y: 0.115, h: 0.024, n: 6, quarter: 0.075 }, { y: 0.16, h: 0.024, n: 6, balcony: true, quarter: 0.07 }] });
          [-1, 0, 1].forEach(function (i) { lantern(kit, S.x(0, 1) - 0.004, S.top(0) + 0.115 - Math.abs(i) * 0.012, i * 0.06, 1.15); });
          fleetFittings(kit, fine, S, h, 1);
          kit.tagged({ kind: KIND.brass }, function () { this.add(K.shapes.ball(6), GOLD, S.x(1, 1) + 0.035, S.top(1) - 0.04, 0, 0.026, 0.034, 0.016, 0, 0, -0.5); });
        }
      };
      case "flagship": return {
        hull: { len: k.len, beam: k.beam, free: 0.205, draft: 0.1, sheer: 0.036, stern: 0.78, tumble: 0.17, bowRise: 0.08, bulwark: 0.05, rail: 0.018, fine: 0.46, full: 0.4, rake: 0.06, counter: 0.045,
          colour: P.flag, bottom: 0xb06a3c, deck: 0xd6a970, transom: P.transom, castleColour: P.flag, bulkhead: 0xc7974f, crown: 0.04, trim: GOLD, railColour: GOLD, wale: 0.36, waleColour: GOLD, railR: 0.0075,
          castles: [[0, 0.42, 0.04], [0, 0.18, 0.036], [0.76, 1, 0.036]],
          bands: [[0.1, 0.3, P.flagBand], [0.41, 0.61, P.flagBand], [0.72, 0.92, P.flagBand]],
          ports: [{ y: 0.043, n: 13, from: 0.09, to: 0.85 }, { y: 0.106, n: 13, from: 0.1, to: 0.86 }, { y: 0.168, n: 12, from: 0.12, to: 0.86 }, { y: 0, n: 5, from: 0.16, to: 0.39, castle: true }], portW: 0.028, lids: P.lids },
        r: 0.0205, steeve: 0.42, bowsprit: 0.38,
        masts: [
          { x: 0.35, h: 0.92, rig: "square", width: 1.55, tiers: [[0.12, 0.39, 1], [0.43, 0.66, 0.86], [0.7, 0.85, 0.64], [0.88, 0.97, 0.44]], jibs: [[0.84, 1, 0.3], [0.66, 0.62, 0.3], [0.46, 0.3, 0.3]], flags: [[FLAG.command, 0.2, 0.13, 0]] },
          { x: -0.05, h: 1.04, rig: "square", width: 1.72, tiers: [[0.12, 0.39, 1], [0.43, 0.66, 0.86], [0.7, 0.85, 0.64], [0.88, 0.97, 0.44]], flags: [[FLAG.command, 0.28, 0.18, 0], [FLAG.pennant, 0.55, 0.035, 0.85, 0.2]] },
          { x: -0.43, h: 0.76, rig: "square", width: 1.24, tiers: [[0.44, 0.67, 1], [0.7, 0.86, 0.74], [0.88, 0.97, 0.5]], gaff: { foot: 0.1, throat: 0.38, len: 0.29, rise: 0.11 }, flags: [[FLAG.pennant, 0.4, 0.032, 0.85]] }
        ],
        ensign: [0.3, 0.19],
        extra: function (kit, fine, S, h) {
          gallery(kit, fine, S, h, { rows: [{ y: 0.115, h: 0.026, n: 7, quarter: 0.09 }, { y: 0.17, h: 0.028, n: 7, balcony: true, quarter: 0.09 }, { y: 0.225, h: 0.026, n: 7, balcony: true, quarter: 0.08 }] });
          [-1.5, -0.5, 0.5, 1.5].forEach(function (i) { lantern(kit, S.x(0, 1) - 0.006, S.top(0) + 0.145 - Math.abs(i) * 0.012, i * 0.06, 1.5); });
          fleetFittings(kit, fine, S, h, 1.2);
          kit.tagged({ kind: KIND.brass }, function () { // a gilded figurehead and scrolls along the head
            var x = S.x(1, 1), y = S.top(1);
            this.add(K.shapes.ball(7), GOLD, x + 0.05, y - 0.05, 0, 0.034, 0.05, 0.022, 0, 0, -0.5); this.ball(GOLD, x + 0.082, y - 0.004, 0, 0.018, 6);
            [1, -1].forEach(function (s) { this.spar(GOLD, [x + 0.05, y - 0.07, s * 0.01], [S.x(0.93), y - 0.05, s * S.z(0.93, 0.8)], 0.007, 0.007, 4); this.spar(GOLD, [x + 0.05, y - 0.03, s * 0.01], [S.x(0.94), y - 0.015, s * S.z(0.94, 1)], 0.006, 0.006, 4); }, this);
          });
        }
      };
      case "longboat": return {
        hull: { len: k.len * 1.12, beam: k.beam * 1.08, free: 0.044, draft: 0.026, sheer: 0.022, stern: 0.6, tumble: 0, bowRise: 0.08, bulwark: 0.03, fine: 0.72, full: 0.6, rake: 0.025,
          colour: 0xe9dfc6, bottom: 0x5a4028, deck: 0x8a6238, transom: 0x2f4f8a, bands: [[0.62, 0.9, 0x2f4f8a]], railColour: 0x9a6a38, railR: 0.005 },
        masts: [], ensign: [0.085, 0.055], oars: 4,
        extra: function (kit, fine, S) {
          for (var i = 0; i < 4; i++) {
            var x = -0.085 + i * 0.056;
            kit.box(0xc79a60, x, 0.03, 0, 0.014, 0.005, 0.115);
            [1, -1].forEach(function (s) { kit.tagged({ kind: KIND.trim, id: 0.55 + 0.45 * K.rand(i + 3, s + 4) }, function () { this.man(x - 0.006, 0.034, s * 0.03, 0.08, { coat: s > 0 ? 0x2f56a8 : 0xe8e2d0, hat: s > 0 ? 0xc03028 : 0x2a3350, pose: "sit" }); }); });
          }
          kit.man(-0.145, 0.018, 0, 0.088, { coat: 0x22345f, hat: "bicorne", legs: 0xe9e4d4 }); // the coxswain
          kit.tagged({ kind: KIND.metal }, function () { this.spar(IRON, [0.12, 0.05, 0], [0.195, 0.06, 0], 0.009, 0.006, 6); });
          kit.box(0x5a4028, 0.135, 0.035, 0, 0.02, 0.03, 0.02);
        }
      };
      // The Fireship dock's hulks: old merchantmen stuffed with pitch and brushwood.
      case "fireship": return {
        hull: { len: k.len, beam: k.beam, free: 0.05, draft: 0.04, sheer: 0.02, stern: 0.7, tumble: 0, bowRise: 0.08, bulwark: 0.022, fine: 0.7, full: 0.5, rake: 0.03,
          colour: 0x4a3524, bottom: 0x241a12, deck: 0x7a5836, bands: [[0.55, 0.85, 0x7a2c1a]], railColour: 0x2e2118, railR: 0.005 },
        r: 0.0085, masts: [{ x: 0.0, h: 0.34, rig: "square", width: 1.5, joint: 0.6, tiers: [[0.28, 0.62, 1], [0.68, 0.94, 0.7]] }], bowsprit: 0.09,
        extra: function (kit) {
          for (var i = 0; i < 6; i++) { var x = -0.12 + i * 0.047, z = (i % 2 ? 1 : -1) * 0.026; barrel(kit, x, 0.028, z, 0.014); kit.box(0x8a6a34, x + 0.02, 0.036, -z, 0.05, 0.016, 0.026, i); }
        }
      };
      // HMS Victory. Level 1 comes with her lower sails; each upgrade dresses her further.
      case "victory": return {
        hull: { len: 1.46, beam: 0.42, free: 0.205, draft: 0.11, sheer: 0.034, stern: 0.78, tumble: 0.17, bowRise: 0.07, bulwark: 0.05, rail: 0.018, fine: 0.46, full: 0.4, rake: 0.06, counter: 0.045,
          colour: 0x17140f, bottom: 0xb46e40, deck: 0xdcb27a, transom: 0x1c1712, castleColour: 0x17140f, bulkhead: 0xd2a75c, crown: size.level > 1 ? 0.045 : 0.028, trim: 0xe2a838, railColour: size.level > 2 ? GOLD : 0xa87a40, railR: 0.007,
          castles: [[0, 0.42, 0.04], [0, 0.17, 0.034], [0.77, 1, 0.034]],
          bands: [[0.09, 0.3, 0xe2a53a], [0.4, 0.61, 0xe2a53a], [0.71, 0.92, 0xe2a53a]],
          ports: [{ y: 0.042, n: 14, from: 0.09, to: 0.86 }, { y: 0.105, n: 14, from: 0.1, to: 0.87 }, { y: 0.168, n: 13, from: 0.12, to: 0.87 }, { y: 0, n: 5, from: 0.16, to: 0.39, castle: true }], portW: 0.029, lids: 0x17140f, gunOut: 0.032 },
        r: 0.0205, steeve: 0.42, bowsprit: 0.36,
        masts: [
          { x: 0.38, h: 0.95, rig: "square", width: 1.5, tiers: tiersFor(size.level), jibs: size.level > 1 ? [[0.84, 1, 0.3], [0.62, 0.55, 0.3]] : [[0.72, 0.8, 0.3]], flags: size.level > 2 ? [[FLAG.george, 0.2, 0.13, 0]] : [] },
          { x: -0.05, h: 1.07, rig: "square", width: 1.66, tiers: tiersFor(size.level), flags: size.level > 1 ? [[FLAG.command, 0.25, 0.16, 0], [FLAG.pennant, 0.55, 0.035, 0.85, 0.18]] : [[FLAG.pennant, 0.42, 0.032, 0.85]] },
          { x: -0.46, h: 0.78, rig: "square", width: 1.2, tiers: size.level > 1 ? [[0.44, 0.67, 1], [0.7, 0.86, 0.74]] : [[0.44, 0.69, 1]], gaff: { foot: 0.1, throat: 0.38, len: 0.29, rise: 0.11 }, flags: size.level > 2 ? [[FLAG.pennant, 0.36, 0.03, 0.85]] : [] }
        ],
        ensign: size.level > 2 ? [0.34, 0.22] : [0.27, 0.175],
        extra: function (kit, fine, S, h) {
          var lv = size.level;
          gallery(kit, fine, S, h, { rows: [{ y: 0.115, h: 0.026, n: 7, quarter: 0.09, balcony: lv > 2 }, { y: 0.17, h: 0.028, n: 7, balcony: lv > 1, quarter: 0.09 }, { y: 0.225, h: 0.026, n: 7, balcony: lv > 1, quarter: 0.08 }] });
          (lv > 1 ? [-1, 0, 1] : [0]).forEach(function (i) { lantern(kit, S.x(0, 1) - 0.006, S.top(0) + 0.135 - Math.abs(i) * 0.014, i * 0.075, lv > 1 ? 1.6 : 1.3); });
          fleetFittings(kit, fine, S, h, 1.2, true);
          kit.tagged({ kind: KIND.brass }, function () { // the royal arms at her head
            var x = S.x(1, 1), y = S.top(1);
            this.box(GOLD, x + 0.055, y - 0.035, 0, 0.022, 0.05, 0.036, 0, 0, -0.4); this.ball(GOLD, x + 0.066, y + 0.002, 0, 0.016, 6);
            [1, -1].forEach(function (s) { this.ball(GOLD, x + 0.045, y - 0.03, s * 0.026, 0.016, 5, 1.7); this.spar(GOLD, [x + 0.045, y - 0.065, s * 0.01], [S.x(0.93), y - 0.05, s * S.z(0.93, 0.8)], 0.007, 0.007, 4); }, this);
            if (lv > 2) { // gold along the castles, and a gilded rail at the break of the quarterdeck
              [1, -1].forEach(function (s) { for (var i = 0; i < 9; i++) { var t = 0.03 + i * 0.045; this.ball(GOLD, S.x(t), S.top(t) + S.castle(t) * 0.55, s * (S.z(t, 1) + 0.002), 0.008, 5); } }, this);
            }
          });
          var q = S.deckY(0.3), pp = S.deckY(0.08);
          fine.man(S.x(0.27), q, 0.045, 0.1, { coat: 0x1f2f5c, legs: 0xf3efe2, hat: "bicorne", epaulettes: true, ry: 0.4 }); // the Admiral
          fine.man(S.x(0.24), q, -0.03, 0.096, { coat: 0x1f2f5c, legs: 0xf3efe2, hat: "bicorne", ry: -0.3 });
          if (lv > 1) for (var i = 0; i < 4; i++) fine.man(S.x(0.05) + i * 0.035, pp, 0.05 * (i % 2 ? 1 : -1), 0.09, { coat: 0xb3201f, belts: true, hat: "shako" });
        }
      };
    }
    return null;
  }
  function tiersFor(level) {
    if (level < 2) return [[0.12, 0.39, 1], [0.43, 0.68, 0.86]];
    var t = [[0.12, 0.39, 1], [0.43, 0.66, 0.86], [0.7, 0.85, 0.64]];
    if (level > 2) t.push([0.88, 0.97, 0.44]);
    return t;
  }

  // What every big ship carries: boats amidships, hatches, guns on the upper
  // deck, wheel, belfry, anchors at the bow and rolled hammocks along the rail.
  function fleetFittings(kit, fine, S, h, s, british) {
    var wy = S.deckY(0.58), bx = S.x(0.6), L = h.len;
    boat(kit, bx, wy + 0.03, 0.038 * s, 0.17 * s, british ? 0xf2ead2 : 0xe6dcc2); boat(kit, bx - 0.01, wy + 0.03, -0.04 * s, 0.15 * s, british ? 0x2f4a86 : 0x9a5a34);
    [-0.05, 0.05].forEach(function (d) { kit.box(0x6b4a2a, bx + d * s, wy + 0.022, 0, 0.012, 0.012, h.beam * 0.66); });
    fine.tagged({ kind: KIND.trim, id: 0.7 }, function () {
      hatch(this, S.x(0.46), wy, 0.05 * s, 0.07 * s); hatch(this, S.x(0.71), wy, 0.04 * s, 0.06 * s);
      this.cyl(0x7a4f2a, S.x(0.3), S.deckY(0.3), 0, 0.016 * s, 0.03 * s, 8, 0.85); // capstan
      this.cyl(0x1f1c1a, S.x(0.83), S.deckY(0.83), 0, 0.009 * s, 0.05 * s, 6); // galley chimney
    });
    for (var i = 0; i < 4; i++) [1, -1].forEach(function (sd) {
      var t = 0.47 + i * 0.075; deckGun(fine, S.x(t), S.deckY(t), sd * S.z(t, 0.95) * 0.74, 1.15 * s, sd);
      if (i < 3) { var q = 0.2 + i * 0.065; deckGun(fine, S.x(q), S.deckY(q), sd * S.z(q, 1) * 0.72, 1 * s, sd); }
    });
    var wx = S.x(0.33), wq = S.deckY(0.33); // the wheel
    fine.box(0x4a2f1a, wx, wq + 0.014 * s, 0, 0.012, 0.028 * s, 0.01); fine.add(K.shapes.cyl(9, 1), 0xa8743c, wx + 0.01, wq + 0.03 * s, 0, 0.018 * s, 0.004, 0.018 * s, 0, 0, Math.PI / 2);
    [1, -1].forEach(function (sd) {
      for (var i = 0; i < 9; i++) { var t = 0.455 + i * 0.036; fine.add(K.shapes.cyl(6, 1), 0xe6dcc0, S.x(t) - 0.016 * L, S.top(t) + 0.009, sd * S.z(t, 1), 0.0085, 0.032 * L, 0.0085, 0, 0, -Math.PI / 2); } // hammocks
      var a = S.x(0.89), ay = S.top(0.89) - 0.03, az = sd * (S.z(0.89, 0.8) + 0.014); // anchors
      fine.tagged({ kind: KIND.metal }, function () { this.box(IRON, a, ay, az, 0.008, 0.07 * s, 0.008); this.box(IRON, a, ay - 0.035 * s, az, 0.045 * s, 0.009, 0.009); this.box(0x5a3d22, a, ay + 0.03 * s, az, 0.05 * s, 0.01, 0.01); });
    });
  }

  // ---------------- building, once per type ----------------

  var cache = {};
  function parts(type, nation, size) {
    var key = type + (type === "liner" || type === "flagship" ? "|" + nation : "") + (size.level ? "|" + size.level : "");
    if (cache[key]) return cache[key];
    var sp = spec(type, nation, size), kit = new Kit(type.length * 31 + 7), fine = new Kit(3), sails = new Kit(5);
    var B = { kit: kit, fine: fine, sails: sails, lines: [], flags: [], masts: [], halfOf: function (m) { return sp.masts[m - 1].x >= 0 ? 1 : -1; } };
    var S = buildHull(kit, sp.hull);
    buildPorts(kit, fine, S, sp.hull);
    buildRig(B, S, sp);
    if (sp.extra) sp.extra(kit, fine, S, sp.hull);
    var oar = null;
    if (sp.oars) { var ok = new Kit(); ok.tag = { kind: 0 }; ok.spar(0xd9b077, [0, 0, -0.03], [0, 0, 0.17], 0.0042, 0.0036, 4); ok.box(0xe8c48c, 0, 0, 0.185, 0.02, 0.004, 0.05); oar = ok.merge(); }
    return cache[key] = {
      key: key, spec: sp, S: S, masts: B.masts, solid: kit.merge(), fine: fine.merge(), sails: sails.merge(true), oar: oar,
      flags: K.flagGeometry(B.flags), rope: K.ropeGeometry(B.lines),
      lamp: [S.x(0, 1), S.top(0) + S.castle(0.01) + 0.05, 0]
    };
  }

  EE.hulls3d = { parts: parts, PAINT: PAINT };
})();
