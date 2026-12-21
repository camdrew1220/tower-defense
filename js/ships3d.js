// ships3d.js: 3D models for the enemy ships, and how they sail and sink.
//
// Every model is low-poly geometry built in code: a lofted hull with
// coloured wales and gunports, masts, yards, billowing sails, rigging lines,
// flags of the enemy's nation, and stern lanterns that light up at night.
// Each ship type's parts are built once and merged into a few shared
// geometries (one per material), so a ship costs about six draw calls.
// Sails and flags move in the vertex shader (one shared time uniform).
//
// Contract with render3d.js:
//   create(type, enemy, rd) -> THREE.Object3D, built facing +x (bow along +x).
//     rd is optional (the title flyover can pass { battleId: "trafalgar" }).
//   update(obj, enemy, dt, time): render3d has already set obj.position
//     to (enemy.x, 0, enemy.y); turn, bob, pitch and lean it here.
//   frame(rd, state, dt, time): once per frame after the ships are synced:
//     wakes, lantern brightness, sail and flag motion.
//   sink(obj, dt, time) -> false once the wreck and its debris are gone.
// Heading: a 2D game angle a (atan2 of dy, dx with y down the map) faces
// along (cos a, 0, sin a) in the world, which is rotation.y = -a.
// Lanterns follow rd.env.night (0 day to 1 night) set by world3d (or rd.night),
// otherwise nightLevel() estimates it from the battle and wave.
// The pure helpers at the bottom (nationFor, nightLevel, sinkPose) run in
// Node for the tests; everything else needs Three.js in the browser.
(function () {
  "use strict";
  var root = typeof window !== "undefined" ? window : {};

  // len, beam: hull size in tiles before SCALE. mastH: height of the tallest
  // masthead above the water (overlay3d puts health bars above it).
  var LOOK = {
    gunboat:  { len: 0.62, beam: 0.24, hull: 0x6b4423, sail: 0xe9dcbc, mastH: 0.5 },
    cutter:   { len: 0.55, beam: 0.18, hull: 0x8a6436, sail: 0xfbf7ee, mastH: 0.62 },
    liner:    { len: 1.0,  beam: 0.34, hull: 0x1d1a17, sail: 0xf1e8d0, mastH: 0.9 },
    longboat: { len: 0.32, beam: 0.13, hull: 0x8a6238, sail: 0xf1e8d0, mastH: 0 },
    raider:   { len: 0.66, beam: 0.2,  hull: 0x1e1b19, sail: 0xb5452e, mastH: 0.66 },
    flagship: { len: 1.3,  beam: 0.42, hull: 0x1c2231, sail: 0xfff8e8, mastH: 1.15 }
  };

  var SCALE = 1.25; // drawn a little larger than life so ships read from above
  var SINK_TIME = 4.6;   // seconds until the hull is gone
  var WRECK_TIME = 8.5;  // seconds until the floating debris is gone

  // ---------------- pure helpers (also used by the tests) ----------------

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  // Whose flag a ship flies. Trafalgar mixes French and Spanish ships.
  function nationFor(battleId, id) {
    if (battleId === "copenhagen") return "denmark";
    if (battleId === "trafalgar") return (id || 0) % 3 === 1 ? "spain" : "france";
    return "france";
  }

  // How dark it is, 0 (day) to 1 (night). The world may set rd.night;
  // otherwise the Nile falls dark over the later waves.
  function nightLevel(battleId, state, worldNight) {
    if (typeof worldNight === "number" && !isNaN(worldNight)) return clamp01(worldNight);
    if (battleId !== "nile" || !state) return 0;
    var w = Math.max(0, state.waveIndex || 0) + (state.phase === "wave" ? 0.5 : 0);
    if (state.phase === "won" || state.phase === "lost") w = Math.max(w, 9);
    return clamp01((w - 3) / 5);
  }

  // Pose of a sinking ship t seconds after it was sunk: it lurches and lists,
  // goes down by the bow or the stern (seed decides), and slips under.
  // roll, pitch in radians; y is depth as a fraction of the ship's height.
  function sinkPose(t, seed) {
    var dir = (seed || 0) % 2 === 0 ? 1 : -1;
    var lurch = Math.sin(Math.min(t, 0.6) / 0.6 * Math.PI) * 0.12;
    var roll = Math.min(0.62, t * 0.32) + lurch;
    var pitch = dir * Math.min(0.32, Math.max(0, t - 0.6) * 0.13);
    var y = -Math.pow(Math.max(0, t - 0.7), 1.6) * 0.16;
    return { roll: roll, pitch: pitch, y: y, hidden: t >= SINK_TIME, done: t >= WRECK_TIME };
  }

  var api = {
    LOOK: LOOK, SCALE: SCALE, SINK_TIME: SINK_TIME, WRECK_TIME: WRECK_TIME,
    nationFor: nationFor, nightLevel: nightLevel, sinkPose: sinkPose
  };

  if (typeof THREE === "undefined") {
    // Node tests (or no WebGL): only the pure helpers.
    if (typeof module !== "undefined") module.exports = api;
    else (root.EE = root.EE || {}).ships3d = api;
    return;
  }

  // ---------------- textures and materials ----------------

  var uTime = { value: 0 };
  var mats = {};
  function shared(key, make) {
    if (!mats[key]) { mats[key] = make(); mats[key].userData.shared = true; }
    return mats[key];
  }

  function canvasTex(w, h, paint) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    paint(c.getContext("2d"), w, h);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 2;
    t.userData.shared = true;
    return t;
  }

  // Sailcloth: panel seams, a darker bolt rope and reef bands. Torn sails
  // (after chain shot) get ragged holes, cut out with alphaTest.
  function sailTexture(torn) {
    return canvasTex(64, 64, function (g, w, h) {
      g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(120,100,70,0.16)";
      for (var x = 6; x < w; x += 8) g.fillRect(x, 0, 1, h);
      g.fillStyle = "rgba(120,100,70,0.12)";
      g.fillRect(0, 14, w, 1); g.fillRect(0, 22, w, 1);
      g.strokeStyle = "rgba(90,70,45,0.45)"; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
      var grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "rgba(0,0,0,0)"); grad.addColorStop(1, "rgba(80,60,40,0.12)");
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
      if (torn) {
        g.globalCompositeOperation = "destination-out"; g.fillStyle = "#000";
        var holes = [[18, 40, 9], [44, 22, 7], [36, 50, 6], [12, 16, 5], [52, 44, 5]];
        holes.forEach(function (p) {
          g.beginPath();
          for (var i = 0; i < 9; i++) {
            var a = i / 9 * Math.PI * 2, r = p[2] * (0.6 + ((i * 37) % 7) / 10);
            g.lineTo(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r * 1.4);
          }
          g.fill();
        });
        g.fillRect(28, 58, 30, 6); // ragged foot
      }
    });
  }

  function stripes(g, w, h, cols, vertical) {
    cols.forEach(function (c, i) {
      g.fillStyle = c;
      if (vertical) g.fillRect(Math.floor(i * w / cols.length), 0, Math.ceil(w / cols.length) + 1, h);
      else g.fillRect(0, Math.floor(i * h / cols.length), w, Math.ceil(h / cols.length) + 1);
    });
  }

  // Flags are drawn with the hoist (the edge on the staff) at the left.
  var FLAG_ART = {
    france: function (g, w, h) { stripes(g, w, h, ["#1f3f9a", "#f6f3ea", "#d22b2b"], true); },
    denmark: function (g, w, h) {
      g.fillStyle = "#c8102e"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#ffffff"; g.fillRect(w * 0.3, 0, w * 0.12, h); g.fillRect(0, h * 0.43, w, h * 0.14);
    },
    spain: function (g, w, h) {
      g.fillStyle = "#c60b1e"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#f6c500"; g.fillRect(0, h * 0.25, w, h * 0.5);
      g.fillStyle = "#a0141c"; g.fillRect(w * 0.22, h * 0.36, w * 0.1, h * 0.28);
    }
  };
  var PENNANT_ART = {
    france: function (g, w, h) { stripes(g, w, h, ["#1f3f9a", "#f6f3ea", "#d22b2b"], true); },
    denmark: function (g, w, h) { g.fillStyle = "#c8102e"; g.fillRect(0, 0, w, h); g.fillStyle = "#ffffff"; g.fillRect(0, h * 0.4, w, h * 0.2); },
    spain: function (g, w, h) { stripes(g, w, h, ["#c60b1e", "#f6c500", "#c60b1e"], false); },
    raider: function (g, w, h) { g.fillStyle = "#141210"; g.fillRect(0, 0, w, h); g.fillStyle = "#b5452e"; g.fillRect(0, 0, w * 0.12, h); }
  };

  // Vertex motion shared by sails (a slow breathing ripple, pinned at the
  // edges) and flags (a wave running from hoist to fly). Phase comes from
  // the ship's world position so neighbours don't move in step.
  var WAVE_CODE = {
    sail: [
      "vec3 eeW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;",
      "float eePh = eeW.x * 1.7 + eeW.z * 1.1;",
      "float eePin = sin(3.14159 * uv.x) * (0.25 + 0.75 * sin(3.14159 * uv.y));",
      "transformed += objectNormal * eePin * (0.006 + 0.006 * sin(uTime * 2.3 + eePh + uv.y * 2.5));"
    ].join("\n"),
    flag: [
      "vec3 eeW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;",
      "float eePh = eeW.x * 2.3 + eeW.z * 1.3;",
      "transformed.z += uv.x * 0.022 * sin(uTime * 7.0 - uv.x * 7.0 + eePh);",
      "transformed.y += uv.x * 0.006 * sin(uTime * 5.0 - uv.x * 5.0 + eePh);"
    ].join("\n")
  };
  function waving(mat, kind) {
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = "uniform float uTime;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + WAVE_CODE[kind]);
    };
    mat.customProgramCacheKey = function () { return "ee-ship-" + kind; };
    return mat;
  }

  function solidMat() {
    return shared("solid", function () {
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05, flatShading: true, side: THREE.DoubleSide });
    });
  }
  function sailMat(colour, torn) {
    return shared("sail" + colour + (torn ? "t" : ""), function () {
      return waving(new THREE.MeshStandardMaterial({
        color: colour, map: sailTexture(torn), roughness: 0.92, side: THREE.DoubleSide,
        emissive: new THREE.Color(colour).multiplyScalar(0.18), // sailcloth glows a little with light through it
        alphaTest: torn ? 0.5 : 0, transparent: false
      }), "sail");
    });
  }
  function flagMat(role, nation) {
    var art = role === "pennant" ? PENNANT_ART[nation] || PENNANT_ART.france : FLAG_ART[nation] || FLAG_ART.france;
    return shared("flag" + role + nation, function () {
      return waving(new THREE.MeshStandardMaterial({ map: canvasTex(48, 32, art), roughness: 0.9, side: THREE.DoubleSide }), "flag");
    });
  }
  function riggingMat() {
    return shared("rigging", function () { return new THREE.LineBasicMaterial({ color: 0x2a1e14, transparent: true, opacity: 0.75 }); });
  }
  function lanternMat() {
    return shared("lantern", function () { return new THREE.MeshBasicMaterial({ color: 0x5a4628 }); });
  }
  var LANTERN_DAY = new THREE.Color(0x5a4628), LANTERN_NIGHT = new THREE.Color(0xffd890);
  function glowMat() {
    return shared("glow", function () {
      var tex = canvasTex(64, 64, function (g, w) {
        var gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
        gr.addColorStop(0, "rgba(255,230,160,1)"); gr.addColorStop(0.25, "rgba(255,190,90,0.55)"); gr.addColorStop(1, "rgba(255,150,40,0)");
        g.fillStyle = gr; g.fillRect(0, 0, w, w);
      });
      return new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
    });
  }

  // ---------------- geometry kit ----------------

  var tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
  var tmpColor = new THREE.Color();

  // Collects parts (each a geometry, a colour and a placement) and merges
  // them into one non-indexed geometry with position, normal, uv and colour.
  function Kit() { this.parts = []; }
  Kit.prototype.add = function (geo, colour, x, y, z, rx, ry, rz, sx, sy, sz) {
    tmpE.set(rx || 0, ry || 0, rz || 0);
    tmpQ.setFromEuler(tmpE);
    tmpS.set(sx || 1, sy === undefined ? sx || 1 : sy, sz === undefined ? sx || 1 : sz);
    tmpM.compose(tmpP.set(x || 0, y || 0, z || 0), tmpQ, tmpS);
    var g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(tmpM);
    this.parts.push({ geo: g, colour: colour });
    return this;
  };
  // A cylinder (or tapered spar) from point a to point b.
  Kit.prototype.spar = function (a, b, r0, r1, colour, seg) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    var geo = new THREE.CylinderGeometry(r1, r0, len, seg || 5, 1);
    var dir = new THREE.Vector3(dx, dy, dz).normalize();
    var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    tmpM.compose(tmpP.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, tmpS.set(1, 1, 1));
    var g = geo.toNonIndexed(); g.applyMatrix4(tmpM);
    this.parts.push({ geo: g, colour: colour });
    return this;
  };
  Kit.prototype.raw = function (geo, colour) { this.parts.push({ geo: geo.index ? geo.toNonIndexed() : geo, colour: colour }); return this; };
  Kit.prototype.merge = function () {
    if (!this.parts.length) return null;
    var n = 0;
    this.parts.forEach(function (p) { n += p.geo.attributes.position.count; });
    var pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
    var o = 0;
    this.parts.forEach(function (p) {
      var g = p.geo, c = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      if (p.colour === undefined && g.attributes.color) col.set(g.attributes.color.array, o * 3);
      else {
        tmpColor.setHex(p.colour === undefined ? 0xffffff : p.colour);
        for (var i = 0; i < c; i++) { col[(o + i) * 3] = tmpColor.r; col[(o + i) * 3 + 1] = tmpColor.g; col[(o + i) * 3 + 2] = tmpColor.b; }
      }
      o += c;
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    out.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.computeVertexNormals();
    out.computeBoundingSphere();
    out.userData.shared = true;
    return out;
  };

  // A grid surface from fn(u, v) -> [x, y, z], with uv = (u, v).
  function sheet(fn, nu, nv) {
    var pos = [], uv = [], idx = [];
    for (var j = 0; j <= nv; j++) for (var i = 0; i <= nu; i++) {
      var u = i / nu, v = j / nv, p = fn(u, v);
      pos.push(p[0], p[1], p[2]); uv.push(u, v);
    }
    for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
      var a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // Bilinear patch between four corners (a: u0v0, b: u1v0, c: u0v1, d: u1v1)
  // pushed out along `bulgeDir` in the middle, like a sail full of wind.
  function sailPatch(a, b, c, d, bulge, bulgeDir) {
    return sheet(function (u, v) {
      var p = [0, 0, 0];
      for (var k = 0; k < 3; k++) p[k] = (a[k] * (1 - u) + b[k] * u) * (1 - v) + (c[k] * (1 - u) + d[k] * u) * v;
      var f = bulge * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.sin(Math.PI * v));
      p[0] += bulgeDir[0] * f; p[1] += bulgeDir[1] * f; p[2] += bulgeDir[2] * f;
      return p;
    }, 4, 3);
  }

  // ---------------- hull ----------------

  // Hull shape. t runs stern (0) to bow (1); s runs keel (0) to gunwale (1).
  function hullShape(h) {
    var L = h.len, B = h.beam / 2;
    function plan(t) {
      if (t < 0.5) return h.stern + (1 - h.stern) * Math.sin(t / 0.5 * Math.PI / 2);
      return Math.pow(Math.cos((t - 0.5) / 0.5 * Math.PI / 2), 0.75);
    }
    function section(s) { return Math.pow(Math.sin(s * Math.PI / 2), 0.55) * (1 - h.tumble * Math.max(0, (s - 0.72) / 0.28)); }
    function top(t) { return h.free + h.sheer * Math.pow(2 * t - 1, 2) + (t > 0.85 ? (t - 0.85) * h.bowRise : 0); }
    function x(t) { return (t - 0.5) * L; }
    function y(t, s) { return -h.draft + (h.draft + top(t)) * s; }
    function z(t, s) { return B * plan(t) * section(s); }
    // s at which the hull reaches height y (for placing ports and the deck)
    function sAt(t, yy) { return clamp01((yy + h.draft) / (h.draft + top(t))); }
    return { plan: plan, section: section, top: top, x: x, y: y, z: z, sAt: sAt };
  }

  // The hull as coloured strips: copper or tar below the water, the hull
  // colour above, with painted bands (wales) where h.bands says.
  function buildHull(kit, h) {
    var S = hullShape(h);
    var T = [0, 0.06, 0.16, 0.3, 0.45, 0.58, 0.7, 0.8, 0.88, 0.94, 0.98, 1];
    var sw = h.draft / (h.draft + h.free);
    var rows = [0, sw * 0.45, sw * 0.8, sw];
    var edges = [];
    (h.bands || []).forEach(function (b) { edges.push(b[0], b[1]); });
    edges.push(0.999);
    edges.sort(function (a, b) { return a - b; }).forEach(function (f) {
      var s = sw + (1 - sw) * f;
      if (s > rows[rows.length - 1] + 0.01) rows.push(Math.min(1, s));
    });
    if (rows[rows.length - 1] < 1) rows.push(1);
    function colourOf(sMid) {
      if (sMid < sw) return h.bottom;
      var f = (sMid - sw) / (1 - sw);
      for (var i = 0; i < (h.bands || []).length; i++) if (f >= h.bands[i][0] && f <= h.bands[i][1]) return h.bands[i][2];
      return h.colour;
    }
    var pos = [], col = [];
    function vtx(t, s, side) { return [S.x(t), S.y(t, s), side * S.z(t, s)]; }
    function push(p, c) { pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b); }
    var c = new THREE.Color();
    for (var i = 0; i < T.length - 1; i++) for (var j = 0; j < rows.length - 1; j++) {
      c.setHex(colourOf((rows[j] + rows[j + 1]) / 2));
      [1, -1].forEach(function (side) {
        var a = vtx(T[i], rows[j], side), b = vtx(T[i + 1], rows[j], side), d = vtx(T[i + 1], rows[j + 1], side), e = vtx(T[i], rows[j + 1], side);
        push(a, c); push(b, c); push(d, c); push(a, c); push(d, c); push(e, c);
      });
    }
    // Transom (the flat stern).
    c.setHex(h.transom || h.colour);
    var mid = [S.x(0), S.y(0, 0.6), 0];
    for (j = 0; j < rows.length - 1; j++) [1, -1].forEach(function (side) {
      push(mid, c); push(vtx(0, rows[j], side), c); push(vtx(0, rows[j + 1], side), c);
    });
    // Deck, a little below the gunwale, between the two sides.
    c.setHex(h.deck);
    for (i = 0; i < T.length - 1; i++) {
      var y0 = S.top(T[i]) - h.bulwark, y1 = S.top(T[i + 1]) - h.bulwark;
      var z0 = S.z(T[i], S.sAt(T[i], y0)), z1 = S.z(T[i + 1], S.sAt(T[i + 1], y1));
      var p0 = [S.x(T[i]), y0, z0], p1 = [S.x(T[i + 1]), y1, z1], q0 = [S.x(T[i]), y0, -z0], q1 = [S.x(T[i + 1]), y1, -z1];
      push(p0, c); push(p1, c); push(q1, c); push(p0, c); push(q1, c); push(q0, c);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    kit.raw(g);
    return S;
  }

  // Rows of gunports on both sides, with a gun muzzle in each.
  function buildPorts(kit, S, h) {
    var port = new THREE.BoxGeometry(1, 1, 1);
    var gun = new THREE.CylinderGeometry(1, 1, 1, 5);
    (h.ports || []).forEach(function (row) {
      for (var i = 0; i < row.n; i++) {
        var t = row.from + (row.to - row.from) * (row.n === 1 ? 0.5 : i / (row.n - 1));
        var yy = S.top(t) - S.top(0.5) + row.y; // rows follow the sheer
        var zz = S.z(t, S.sAt(t, yy));
        [1, -1].forEach(function (side) {
          kit.add(port, 0x15110d, S.x(t), yy, side * (zz + 0.002), 0, 0, 0, h.portW, h.portW * 0.85, 0.008);
          if (h.guns) kit.add(gun, 0x101010, S.x(t), yy, side * (zz + 0.012), Math.PI / 2, 0, 0, h.portW * 0.22, 0.03, h.portW * 0.22);
        });
      }
    });
  }

  // ---------------- rig ----------------

  var WOOD = 0x4a3220, SPAR = 0x3b2a1a, IRON = 0x1b1b1b, GOLD = 0xd9ad48, ROPE = 0x2a1e14;

  // Builds masts, yards, sails, rigging and flags from a spec. Returns the
  // pieces that go in separate meshes.
  function buildRig(kit, S, spec, sails, lines, flags) {
    var h = spec.hull;
    var deckAt = function (x) { var t = x / h.len + 0.5; return S.top(t) - h.bulwark; };
    var halfAt = function (x) { var t = x / h.len + 0.5; return S.z(t, 0.95); };
    var bow = [h.len / 2, S.top(1) - 0.01, 0];
    var bsEnd = null;
    if (spec.bowsprit) {
      bsEnd = [bow[0] + spec.bowsprit * Math.cos(0.32), bow[1] + spec.bowsprit * Math.sin(0.32), 0];
      kit.spar(bow, bsEnd, 0.012, 0.006, SPAR);
    }
    var mastTops = [];
    spec.masts.forEach(function (m, mi) {
      var base = deckAt(m.x), rake = m.rake || 0;
      var topY = base + m.h, topX = m.x - rake * m.h;
      var at = function (f) { return [m.x - rake * m.h * f, base + m.h * f, 0]; };
      kit.spar([m.x, base - 0.02, 0], [topX, topY, 0], m.r || 0.014, (m.r || 0.014) * 0.45, SPAR, 6);
      mastTops.push([topX, topY, 0]);
      if (m.rig === "square") {
        var w0 = spec.hull.beam * (m.width || 2);
        (m.tiers || [[0.18, 0.46, 1], [0.49, 0.74, 0.8], [0.76, 0.92, 0.56]]).forEach(function (tier, ti) {
          var lo = at(tier[0]), hi = at(tier[1]);
          var wTop = w0 * tier[2] * 0.86, wBot = w0 * tier[2];
          var g = sailPatch([lo[0], lo[1], wBot / 2], [lo[0], lo[1], -wBot / 2], [hi[0], hi[1], wTop / 2], [hi[0], hi[1], -wTop / 2], wBot * 0.14, [1, 0, 0]);
          sails.raw(g);
          kit.spar([hi[0], hi[1] + 0.006, wTop / 2 + 0.03], [hi[0], hi[1] + 0.006, -wTop / 2 - 0.03], 0.006, 0.006, SPAR, 4);
          if (ti === 0) {
            kit.add(new THREE.BoxGeometry(1, 1, 1), SPAR, hi[0], hi[1] + 0.014, 0, 0, 0, 0, 0.07 * (m.width || 2) / 2, 0.01, 0.12 * (m.width || 2) / 2);
            // shrouds from the top down to the ship's side
            for (var k = -1; k <= 1; k++) [1, -1].forEach(function (side) {
              lines.push([hi[0], hi[1], side * 0.03], [m.x + k * 0.035, base + 0.01, side * halfAt(m.x + k * 0.035)]);
            });
          }
          if (ti === 1) [1, -1].forEach(function (side) { lines.push([hi[0], hi[1], side * 0.015], [lo[0], lo[1] + 0.01, side * wTop * 0.3]); });
        });
      }
      if (m.gaff) {
        // A fore-and-aft sail behind the mast: boom along the foot, gaff at the head.
        var gf = m.gaff, f0 = at(gf.foot), f1 = at(gf.throat);
        var tack = [f0[0] - 0.01, f0[1], 0], throat = [f1[0] - 0.01, f1[1], 0];
        var peak = [throat[0] - gf.len * 0.9, throat[1] + gf.rise, 0], clew = [tack[0] - gf.len, tack[1] + 0.01, 0];
        sails.raw(sailPatch(clew, tack, peak, throat, gf.len * 0.1, [0, 0, 1]));
        kit.spar(throat, [peak[0] - 0.02, peak[1] + 0.005, 0], 0.006, 0.005, SPAR, 4);
        kit.spar(tack, [clew[0] - 0.03, clew[1], 0], 0.007, 0.006, SPAR, 4);
        if (gf.top) sails.raw(sailPatch(peak, throat, [topX, topY - 0.02, 0], [topX, topY - 0.02, 0], 0.015, [0, 0, 1]));
      }
      if (m.jib && bsEnd) {
        // Headsails from the bowsprit up to the mast.
        var head = at(m.jib), clew2 = [m.x + (bsEnd[0] - m.x) * 0.3, base + 0.04, 0];
        sails.raw(sailPatch(clew2, bsEnd, head, head, 0.03, [0, 0, 1]));
        lines.push(bsEnd, at(Math.min(1, m.jib + 0.05)));
        if (m.jib2) {
          var head2 = at(m.jib2), tack2 = [bow[0] + (bsEnd[0] - bow[0]) * 0.55, bow[1] + (bsEnd[1] - bow[1]) * 0.55, 0];
          sails.raw(sailPatch([m.x + (tack2[0] - m.x) * 0.25, base + 0.05, 0], tack2, head2, head2, 0.025, [0, 0, 1]));
        }
      }
      if (m.lug) {
        // A gunboat's lugsail, slanting across the mast.
        var lu = m.lug, b0 = at(0.12), b1 = at(0.9);
        sails.raw(sailPatch([b0[0] - lu * 0.7, b0[1], 0], [b0[0] + lu * 0.35, b0[1], 0], [b1[0] - lu * 0.6, b1[1] + 0.04, 0], [b1[0] + lu * 0.3, b1[1] - 0.06, 0], lu * 0.12, [0, 0, 1]));
        kit.spar([b1[0] + lu * 0.34, b1[1] - 0.065, 0], [b1[0] - lu * 0.66, b1[1] + 0.045, 0], 0.006, 0.005, SPAR, 4);
      }
      if (m.pennant) flags.push({ role: m.pennantRole || "pennant", hoist: [topX, topY - 0.01, 0], w: m.pennant[0], h: m.pennant[1], taper: m.pennant[2] });
      if (m.flag) flags.push({ role: "ensign", hoist: [topX, topY - 0.01, 0], w: m.flag[0], h: m.flag[1], taper: 0 });
    });
    // Stays: each masthead forward to the next mast's foot or the bowsprit.
    for (var i = 0; i < mastTops.length; i++) {
      var fwd = i === 0 ? (bsEnd || bow) : [spec.masts[i - 1].x, deckAt(spec.masts[i - 1].x) + 0.02, 0];
      lines.push(mastTops[i], fwd);
    }
    if (mastTops.length) {
      var last = mastTops[mastTops.length - 1];
      [1, -1].forEach(function (side) { lines.push(last, [-h.len / 2 + 0.04, S.top(0.04) - 0.01, side * h.beam * 0.3]); });
    }
    // Ensign on a staff over the stern.
    if (spec.ensign) {
      var sy = S.top(0) - 0.005, sx = -h.len / 2 - 0.005;
      kit.spar([sx, sy, 0], [sx - 0.02, sy + spec.ensign[1] * 1.6, 0], 0.004, 0.003, SPAR, 4);
      flags.push({ role: "ensign", hoist: [sx - 0.02, sy + spec.ensign[1] * 1.6, 0], w: spec.ensign[0], h: spec.ensign[1], taper: 0, hang: true });
    }
  }

  function flagGeo(f) {
    return sheet(function (u, v) {
      var hh = f.h * (1 - f.taper * u);
      var droop = f.hang ? -u * f.w * 0.35 : -u * f.w * 0.05;
      return [f.hoist[0] - u * f.w, f.hoist[1] - hh / 2 - (f.hang ? f.h / 2 : 0) + droop + (v - 0.5) * hh, f.hoist[2]];
    }, 8, 1);
  }

  // ---------------- ship specs ----------------

  function spec(type) {
    var k = LOOK[type];
    switch (type) {
      case "gunboat": return {
        hull: { len: k.len, beam: k.beam, free: 0.06, draft: 0.05, sheer: 0.025, stern: 0.7, tumble: 0, bowRise: 0.08, bulwark: 0.025,
          colour: k.hull, bottom: 0x3a2a1c, deck: 0xa77b4f, bands: [[0.55, 0.8, 0x2a2018]] },
        masts: [{ x: 0.04, h: 0.38, lug: 0.32, r: 0.012, pennant: [0.12, 0.025, 0.85] }],
        ensign: [0.1, 0.065], lanterns: [[-0.31, 0.11, 0]], glow: 0.22,
        extra: function (kit) {
          // a long gun on a slide in the bow and a row of sweeps along each side
          kit.add(new THREE.BoxGeometry(1, 1, 1), 0x5a3d22, 0.16, 0.06, 0, 0, 0, 0, 0.12, 0.03, 0.06);
          kit.spar([0.12, 0.09, 0], [0.32, 0.095, 0], 0.016, 0.011, IRON, 6);
          for (var i = 0; i < 4; i++) [1, -1].forEach(function (s) { kit.spar([-0.16 + i * 0.09, 0.065, s * 0.1], [-0.2 + i * 0.09, 0.0, s * 0.26], 0.004, 0.004, 0xc9a46b, 3); });
        }
      };
      case "cutter": return {
        hull: { len: k.len, beam: k.beam, free: 0.055, draft: 0.05, sheer: 0.02, stern: 0.6, tumble: 0, bowRise: 0.05, bulwark: 0.02,
          colour: k.hull, bottom: 0x1e1a16, deck: 0xb08857, bands: [[0.0, 0.35, 0x1c1c1c], [0.75, 1, 0x1f3a66]], ports: [{ y: 0.04, n: 4, from: 0.25, to: 0.7 }], portW: 0.022 },
        masts: [{ x: 0.07, h: 0.52, r: 0.011, gaff: { foot: 0.1, throat: 0.66, len: 0.38, rise: 0.08, top: true }, jib: 0.78, jib2: 0.6, pennant: [0.2, 0.025, 0.85] }],
        bowsprit: 0.28, ensign: [0.11, 0.07], lanterns: [[-0.28, 0.09, 0]], glow: 0.22
      };
      case "raider": return {
        hull: { len: k.len, beam: k.beam, free: 0.055, draft: 0.04, sheer: 0.015, stern: 0.55, tumble: 0, bowRise: 0.04, bulwark: 0.02,
          colour: k.hull, bottom: 0x2a1410, deck: 0x8f6a45, bands: [[0.55, 0.78, 0xb5452e]], ports: [{ y: 0.035, n: 5, from: 0.2, to: 0.72 }], portW: 0.02, guns: true },
        masts: [
          { x: 0.16, h: 0.5, rake: 0.12, r: 0.011, gaff: { foot: 0.1, throat: 0.7, len: 0.2, rise: 0.06 }, jib: 0.8 },
          { x: -0.1, h: 0.56, rake: 0.12, r: 0.011, gaff: { foot: 0.1, throat: 0.72, len: 0.3, rise: 0.07, top: true }, pennant: [0.42, 0.03, 0.9] }
        ],
        bowsprit: 0.26, ensign: [0.1, 0.065], lanterns: [[-0.34, 0.09, 0]], glow: 0.22
      };
      case "liner": return {
        hull: { len: k.len, beam: k.beam, free: 0.15, draft: 0.08, sheer: 0.035, stern: 0.72, tumble: 0.14, bowRise: 0.1, bulwark: 0.03,
          colour: k.hull, bottom: 0xa0603a, deck: 0xb08857, transom: 0x2a2520,
          bands: [[0.12, 0.42, 0xd8b04a], [0.55, 0.8, 0xd8b04a]],
          ports: [{ y: 0.045, n: 9, from: 0.12, to: 0.8 }, { y: 0.1, n: 9, from: 0.12, to: 0.82 }], portW: 0.026, guns: true },
        masts: [
          { x: 0.24, h: 0.64, rig: "square", width: 1.9, jib: 0.78, jib2: 0.55 },
          { x: -0.03, h: 0.74, rig: "square", width: 2.1, pennant: [0.34, 0.025, 0.85] },
          { x: -0.3, h: 0.54, rig: "square", width: 1.5, tiers: [[0.3, 0.55, 1], [0.58, 0.82, 0.75]], gaff: { foot: 0.08, throat: 0.4, len: 0.26, rise: 0.06 } }
        ],
        bowsprit: 0.3, ensign: [0.17, 0.11],
        lanterns: [[-0.51, 0.24, 0.05], [-0.51, 0.24, -0.05], [-0.52, 0.26, 0]], glow: 0.36,
        extra: function (kit) { kit.add(new THREE.BoxGeometry(1, 1, 1), GOLD, -0.5, 0.17, 0, 0, 0, 0, 0.01, 0.025, 0.2); }
      };
      case "flagship": return {
        hull: { len: k.len, beam: k.beam, free: 0.2, draft: 0.1, sheer: 0.04, stern: 0.75, tumble: 0.15, bowRise: 0.1, bulwark: 0.035,
          colour: k.hull, bottom: 0xa86a3c, deck: 0xb89262, transom: 0x2c3447,
          bands: [[0.08, 0.3, 0xd9ad48], [0.4, 0.6, 0xd9ad48], [0.7, 0.88, 0xd9ad48]],
          ports: [{ y: 0.04, n: 11, from: 0.12, to: 0.82 }, { y: 0.1, n: 11, from: 0.12, to: 0.82 }, { y: 0.155, n: 10, from: 0.14, to: 0.8 }], portW: 0.028, guns: true },
        masts: [
          { x: 0.33, h: 0.84, rig: "square", width: 1.8, r: 0.018, jib: 0.75, jib2: 0.52, pennant: [0.42, 0.03, 0.85] },
          { x: -0.02, h: 0.94, rig: "square", width: 2.0, r: 0.02, tiers: [[0.16, 0.42, 1], [0.45, 0.68, 0.8], [0.7, 0.86, 0.58], [0.88, 0.97, 0.38]], flag: [0.24, 0.16] },
          { x: -0.38, h: 0.68, rig: "square", width: 1.45, r: 0.016, tiers: [[0.3, 0.55, 1], [0.58, 0.8, 0.72], [0.82, 0.94, 0.45]], gaff: { foot: 0.08, throat: 0.38, len: 0.32, rise: 0.07 } }
        ],
        bowsprit: 0.4, ensign: [0.24, 0.16],
        lanterns: [[-0.66, 0.31, 0.08], [-0.66, 0.31, -0.08], [-0.67, 0.34, 0], [-0.02, 0.62, 0]], glow: 0.5,
        extra: function (kit) {
          // gilded stern gallery, quarter galleries and a figurehead
          kit.add(new THREE.BoxGeometry(1, 1, 1), GOLD, -0.645, 0.2, 0, 0, 0, 0, 0.012, 0.03, 0.26);
          kit.add(new THREE.BoxGeometry(1, 1, 1), 0xffe9a8, -0.648, 0.25, 0, 0, 0, 0, 0.01, 0.025, 0.2);
          [1, -1].forEach(function (s) { kit.add(new THREE.BoxGeometry(1, 1, 1), GOLD, -0.56, 0.22, s * 0.19, 0, 0, 0, 0.09, 0.07, 0.03); });
          kit.add(new THREE.ConeGeometry(0.025, 0.08, 5), GOLD, 0.67, 0.16, 0, 0, 0, -1.2);
        }
      };
      case "longboat": return {
        hull: { len: k.len, beam: k.beam, free: 0.035, draft: 0.025, sheer: 0.02, stern: 0.55, tumble: 0, bowRise: 0.05, bulwark: 0.025,
          colour: k.hull, bottom: 0x4a3420, deck: 0x6b4a2c, bands: [[0.7, 1, 0x5a3d22]] },
        masts: [], lanterns: [[0.15, 0.06, 0]], glow: 0.16, oars: 3, ensign: [0.06, 0.04],
        extra: function (kit) {
          // thwarts, oarsmen in blue coats and a swivel gun in the bow
          for (var i = 0; i < 3; i++) {
            var x = -0.08 + i * 0.07;
            kit.add(new THREE.BoxGeometry(1, 1, 1), 0x9c774c, x, 0.025, 0, 0, 0, 0, 0.012, 0.006, 0.11);
            kit.add(new THREE.BoxGeometry(1, 1, 1), 0x2a4fa8, x - 0.012, 0.045, 0, 0, 0, 0, 0.022, 0.03, 0.05);
            kit.add(new THREE.SphereGeometry(0.012, 5, 3), 0xe2b48c, x - 0.012, 0.07, 0);
          }
          kit.add(new THREE.SphereGeometry(0.013, 5, 3), 0xe2b48c, -0.13, 0.065, 0);
          kit.spar([0.11, 0.05, 0], [0.17, 0.055, 0], 0.007, 0.006, IRON, 5);
        }
      };
    }
    return null;
  }

  // Builds (once) and caches the merged geometries for a ship type.
  var cache = {};
  function partsFor(type) {
    if (cache[type]) return cache[type];
    var sp = spec(type) || spec("gunboat");
    var kit = new Kit(), sails = new Kit(), lines = [], flags = [];
    var S = buildHull(kit, sp.hull);
    buildPorts(kit, S, sp.hull);
    buildRig(kit, S, sp, sails, lines, flags);
    if (sp.extra) sp.extra(kit);
    var lan = new Kit(), box = new THREE.BoxGeometry(0.022, 0.03, 0.022);
    (sp.lanterns || []).forEach(function (p) { lan.add(box, 0xffffff, p[0], p[1], p[2]); });
    var flagKits = {};
    flags.forEach(function (f) { (flagKits[f.role] = flagKits[f.role] || new Kit()).raw(flagGeo(f)); });
    var rig = null;
    if (lines.length) {
      var lp = [];
      lines.forEach(function (p) { lp.push(p[0], p[1], p[2]); });
      rig = new THREE.BufferGeometry();
      rig.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
      rig.userData.shared = true;
    }
    var flagGeos = {};
    Object.keys(flagKits).forEach(function (r) { flagGeos[r] = flagKits[r].merge(); });
    var oarGeo = null;
    if (sp.oars) {
      oarGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.2, 3);
      oarGeo.rotateX(Math.PI / 2); oarGeo.translate(0, 0, 0.1);
      var blade = new THREE.BoxGeometry(0.03, 0.003, 0.04); blade.translate(0, 0, 0.19);
      var ok = new Kit(); ok.raw(oarGeo, 0xc9a46b); ok.raw(blade, 0xc9a46b);
      oarGeo = ok.merge();
    }
    cache[type] = {
      spec: sp, solid: kit.merge(), sails: sails.merge(), lanterns: lan.merge(), rigging: rig, flags: flagGeos, oars: oarGeo,
      glowAt: sp.lanterns && sp.lanterns.length ? sp.lanterns[0] : null
    };
    return cache[type];
  }

  // ---------------- models ----------------

  function makeShip(type, enemy, rd) {
    var k = LOOK[type] || LOOK.gunboat;
    var p = partsFor(LOOK[type] ? type : "gunboat");
    var nation = nationFor(rd && rd.battleId, enemy && enemy.id);
    var g = new THREE.Group();
    var body = new THREE.Group(); // bobs, pitches and leans; g turns
    g.add(body);

    var solid = new THREE.Mesh(p.solid, solidMat());
    solid.castShadow = true; solid.receiveShadow = true;
    body.add(solid);
    var sails = null;
    if (p.sails) {
      sails = new THREE.Mesh(p.sails, sailMat(k.sail, false));
      sails.castShadow = true;
      body.add(sails);
    }
    Object.keys(p.flags).forEach(function (role) {
      var n = role === "pennant" && type === "raider" ? "raider" : nation;
      body.add(new THREE.Mesh(p.flags[role], flagMat(role, n)));
    });
    if (p.rigging) body.add(new THREE.LineSegments(p.rigging, riggingMat()));
    if (p.lanterns) body.add(new THREE.Mesh(p.lanterns, lanternMat()));
    var glow = null;
    if (p.glowAt) {
      glow = new THREE.Sprite(glowMat());
      glow.position.set(p.glowAt[0] - 0.02, p.glowAt[1], 0);
      glow.scale.setScalar(p.spec.glow || 0.3);
      glow.visible = false;
      body.add(glow);
    }
    var oars = null;
    if (p.oars) {
      var n = p.spec.oars;
      oars = new THREE.InstancedMesh(p.oars, solidMat(), n * 2);
      oars.castShadow = true;
      oars.userData.pins = [];
      for (var i = 0; i < n; i++) [1, -1].forEach(function (s) { oars.userData.pins.push({ x: -0.08 + i * 0.07, z: s * 0.055, side: s }); });
      body.add(oars);
    }

    g.userData.body = body;
    g.userData.look = k;
    g.userData.type = type;
    g.userData.sails = sails;
    g.userData.sailColour = k.sail;
    g.userData.glow = glow;
    g.userData.oars = oars;
    g.userData.seed = enemy ? enemy.id || 0 : 0;
    if (oars) poseOars(oars, 0, g.userData.seed);
    return g;
  }

  // Oars sweep fore and aft and dip into the water.
  var oarM = new THREE.Matrix4(), oarQ = new THREE.Quaternion(), oarE = new THREE.Euler(), oarP = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  function poseOars(oars, time, seed) {
    var ph = time * 4.2 + seed;
    var sweep = Math.sin(ph) * 0.45, lift = Math.cos(ph) * 0.18;
    oars.userData.pins.forEach(function (pin, i) {
      oarE.set(0.25 + lift, pin.side > 0 ? -sweep : Math.PI + sweep, 0, "YXZ");
      oarQ.setFromEuler(oarE);
      oarM.compose(oarP.set(pin.x, 0.045, pin.z), oarQ, one);
      oars.setMatrixAt(i, oarM);
    });
    oars.instanceMatrix.needsUpdate = true;
  }

  // One builder per ship type. A builder returns a group facing +x whose
  // userData.body is the part that bobs and leans.
  var MODELS = {};
  Object.keys(LOOK).forEach(function (t) { MODELS[t] = function (enemy, rd) { return makeShip(t, enemy, rd); }; });

  function create(type, enemy, rd) {
    var build = MODELS[type] || MODELS.gunboat;
    var obj = build(enemy, rd);
    obj.scale.setScalar(SCALE);
    return obj;
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function seaAt(x, z, time) {
    var w = root.EE && root.EE.world3d;
    return w && w.seaHeight ? w.seaHeight(x, z, time) : 0;
  }

  function update(obj, enemy, dt, time) {
    var u = obj.userData, k = u.look;
    uTime.value = time; // also set by frame(); here too so the title flyover's sails move
    if (u.heading === undefined) u.heading = enemy.angle;
    var diff = wrapAngle(enemy.angle - u.heading);
    u.heading = wrapAngle(u.heading + diff * Math.min(1, dt * 5));
    obj.rotation.y = -u.heading;

    // Ride the swell: sample the sea at bow, stern and both sides.
    var fx = Math.cos(u.heading), fz = Math.sin(u.heading), sx = -fz, sz = fx;
    var hl = k.len * SCALE * 0.45, hb = k.beam * SCALE * 0.6;
    var x = enemy.x, z = enemy.y, seed = u.seed * 1.7;
    var seaH = u.seaFn || seaAt; // the title scene has its own sea
    var hBow = seaH(x + fx * hl, z + fz * hl, time), hStern = seaH(x - fx * hl, z - fz * hl, time);
    var hS = seaH(x + sx * hb, z + sz * hb, time), hP = seaH(x - sx * hb, z - sz * hb, time);
    var small = 1.4 - Math.min(1, k.len); // small boats toss more
    var body = u.body;
    body.position.y = ((hBow + hStern + hS + hP) / 4) / SCALE + Math.sin(time * 2 + seed) * 0.006 * small; // body is in the model's scaled units
    // Lean out of the turn; heel a little with the breeze.
    var lean = Math.max(-0.22, Math.min(0.22, -diff * 0.5));
    u.lean = (u.lean || 0) + (lean - (u.lean || 0)) * Math.min(1, dt * 3);
    body.rotation.x = Math.atan2(hS - hP, hb * 2) * 0.9 + Math.sin(time * 1.6 + seed) * 0.035 * small + u.lean + (u.sails ? 0.04 : 0);
    body.rotation.z = Math.atan2(hBow - hStern, hl * 2) * 0.9 + Math.sin(time * 1.2 + seed * 0.7) * 0.02 * small;

    // Chain shot tears the sails until they're mended.
    if (u.sails) {
      var torn = (enemy.slowTimer || 0) > 0;
      if (torn !== !!u.torn) { u.torn = torn; u.sails.material = sailMat(u.sailColour, torn); }
    }
    if (u.oars) poseOars(u.oars, time, u.seed);

    // Speed through the water, for the wake.
    if (u.lastX !== undefined && dt > 0) {
      var d = Math.hypot(enemy.x - u.lastX, enemy.y - u.lastY);
      u.speed = d / dt;
      u.wakeAcc = (u.wakeAcc || 0) + d;
    } else u.speed = 0;
    u.lastX = enemy.x; u.lastY = enemy.y;
  }

  // ---------------- sinking: debris and bubbles ----------------

  function wreckage(obj) {
    var k = obj.userData.look, seed = obj.userData.seed;
    var wreck = new THREE.Group();
    var n = 5 + Math.round(k.len * 6);
    var plank = new THREE.BoxGeometry(0.12, 0.012, 0.03), barrel = new THREE.CylinderGeometry(0.025, 0.025, 0.05, 6), spar = new THREE.CylinderGeometry(0.008, 0.008, 0.35, 4);
    var bits = [];
    for (var i = 0; i < n; i++) {
      var r = ((seed * 31 + i * 17) % 13) / 13, a = i / n * Math.PI * 2 + r;
      var geo = i % 4 === 1 ? barrel : i === 2 ? spar : plank;
      var m = new THREE.Mesh(geo, solidMat());
      if (geo === spar) m.rotation.z = Math.PI / 2;
      var mat = geo === barrel ? 0x6b4a2c : geo === spar ? SPAR : 0x8a6238;
      m.userData.colour = mat;
      m.position.set(Math.cos(a) * k.len * 0.2, -0.05, Math.sin(a) * k.beam * 0.5);
      m.userData.vel = [Math.cos(a) * (0.05 + r * 0.08), Math.sin(a) * (0.05 + r * 0.08)];
      m.userData.spin = (r - 0.5) * 1.2;
      m.userData.delay = 0.4 + r * 1.4;
      m.visible = false;
      bits.push(m); wreck.add(m);
    }
    // Debris uses vertex colours, so give each piece its own colour attribute.
    bits.forEach(function (m) {
      var g = m.geometry.clone(), c = new THREE.Color(m.userData.colour), cnt = g.attributes.position.count, arr = new Float32Array(cnt * 3);
      for (var j = 0; j < cnt; j++) { arr[j * 3] = c.r; arr[j * 3 + 1] = c.g; arr[j * 3 + 2] = c.b; }
      g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
      m.geometry = g;
    });
    [plank, barrel, spar].forEach(function (g) { g.dispose(); });
    obj.add(wreck);
    return { bits: bits };
  }

  // A sunk ship lists, settles and slips under, leaving planks, barrels and
  // a spar adrift that slowly sink in turn. (Splashes, foam rings and
  // bubbles come from effects3d on the "sunk" event.)
  function sink(obj, dt, time) {
    var u = obj.userData, k = u.look || LOOK.gunboat;
    u.sinkAge = (u.sinkAge || 0) + dt;
    var t = u.sinkAge;
    if (!u.wreck) u.wreck = wreckage(obj);
    var pose = sinkPose(t, u.seed || 0);
    var body = u.body, depth = (k.mastH || 0.3) + 0.3;
    body.rotation.x = pose.roll;
    body.rotation.z = pose.pitch;
    body.position.y = pose.y * depth + seaAt(obj.position.x, obj.position.z, time) / SCALE * Math.max(0, 1 - t);
    body.visible = !pose.hidden;
    if (u.glow) u.glow.visible = false;
    var seaY = seaAt(obj.position.x, obj.position.z, time) / SCALE;
    u.wreck.bits.forEach(function (m) {
      var age = t - m.userData.delay;
      if (age < 0) return;
      m.visible = true;
      m.position.x += m.userData.vel[0] * dt;
      m.position.z += m.userData.vel[1] * dt;
      m.userData.vel[0] *= 1 - dt * 0.4; m.userData.vel[1] *= 1 - dt * 0.4;
      m.rotation.y += m.userData.spin * dt;
      var fade = clamp01((WRECK_TIME - t) / 1.8);
      m.position.y = seaY + 0.006 + Math.sin(time * 2.2 + m.userData.delay * 9) * 0.008 - (1 - fade) * 0.06;
    });
    return !pose.done;
  }

  // ---------------- per frame: wakes and lanterns ----------------

  var WAKE_MAX = 700;

  function initFx(rd) {
    var tex = canvasTex(64, 64, function (g, w) {
      var gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      gr.addColorStop(0, "rgba(255,255,255,0.8)"); gr.addColorStop(0.5, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    });
    tex.userData.shared = false;
    var geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    var mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true });
    var mesh = new THREE.InstancedMesh(geo, mat, WAKE_MAX);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 1;
    mesh.setColorAt(0, new THREE.Color(0, 0, 0));
    rd.groups.ships.add(mesh);
    rd.shipFx = { mesh: mesh, parts: [], night: 0 };
    return rd.shipFx;
  }

  function emit(fx, x, z, vx, vz, size, grow, life, strength) {
    if (fx.parts.length >= WAKE_MAX) fx.parts.shift();
    fx.parts.push({ x: x, z: z, vx: vx, vz: vz, size: size, grow: grow, age: 0, life: life, s: strength });
  }

  var wM = new THREE.Matrix4(), wQ = new THREE.Quaternion(), wP = new THREE.Vector3(), wS = new THREE.Vector3(), wC = new THREE.Color();

  function frame(rd, state, dt, time) {
    uTime.value = time;
    var fx = rd.shipFx || initFx(rd);

    // Lanterns brighten as night falls.
    var night = nightLevel(rd.battleId, state, rd.env && typeof rd.env.night === "number" ? rd.env.night : rd.night);
    fx.night = night;
    lanternMat().color.copy(LANTERN_DAY).lerp(LANTERN_NIGHT, night);
    glowMat().opacity = night * 0.95;
    Object.keys(rd.ships).forEach(function (id) {
      var obj = rd.ships[id], u = obj.userData;
      if (u.glow) u.glow.visible = night > 0.03;
      if (!u.look || dt <= 0) return;
      // Wake: foam peeling off both quarters in a V, and a bow wave.
      var k = u.look, spacing = 0.1 + k.len * 0.05;
      var fx0 = Math.cos(u.heading), fz0 = Math.sin(u.heading), sx = -fz0, sz = fx0;
      var half = k.len * SCALE * 0.5, beam = k.beam * SCALE;
      var str = Math.min(0.7, 0.25 + k.len * 0.4);
      var guard = 0;
      while (u.wakeAcc > spacing && guard++ < 4) {
        u.wakeAcc -= spacing;
        var bx = obj.position.x - fx0 * half * 0.85, bz = obj.position.z - fz0 * half * 0.85;
        [1, -1].forEach(function (s) {
          emit(fx, bx + sx * s * beam * 0.3, bz + sz * s * beam * 0.3, sx * s * 0.14 - fx0 * 0.04, sz * s * 0.14 - fz0 * 0.04, beam * 0.5, beam * 1.3, 1.3 + k.len, str * 0.45);
          emit(fx, obj.position.x + fx0 * half * 0.75, obj.position.z + fz0 * half * 0.75, sx * s * 0.2, sz * s * 0.2, beam * 0.3, beam * 0.8, 0.7, str * 0.4);
        });
        emit(fx, bx, bz, -fx0 * 0.02, -fz0 * 0.02, beam * 0.5, beam * 0.5, 1.6 + k.len, str * 0.3);
      }
    });
    // Move, grow and fade the foam.
    var mesh = fx.mesh, n = 0, dim = 1 - night * 0.55;
    fx.parts = fx.parts.filter(function (p) { p.age += dt; return p.age < p.life; });
    fx.parts.forEach(function (p) {
      p.x += p.vx * dt; p.z += p.vz * dt;
      p.vx *= 1 - dt * 0.8; p.vz *= 1 - dt * 0.8;
      var f = p.age / p.life, size = p.size + p.grow * f;
      var a = p.s * dim * (1 - f) * Math.min(1, p.age * 8);
      wM.compose(wP.set(p.x, seaAt(p.x, p.z, time) + 0.012, p.z), wQ, wS.set(size, 1, size));
      mesh.setMatrixAt(n, wM);
      mesh.setColorAt(n, wC.setRGB(a, a, a));
      n++;
    });
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  api.MODELS = MODELS;
  api.create = create;
  api.update = update;
  api.sink = sink;
  api.frame = frame;
  (root.EE = root.EE || {}).ships3d = api;
})();
