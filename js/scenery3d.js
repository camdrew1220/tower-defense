// scenery3d.js: the dressing of each battle's land and water in 3D, and the
// small life in it. Built once per map by world3d.build; nothing here touches
// game logic, and nothing here is picked (tiles are picked by maths in
// render3d.pickTile, not by raycasting meshes).
//   plan(rd): decides where everything goes, deterministically from the map
//     (the same scenery every time a battle starts). Returns a layout that
//     world3d also uses: footpaths to paint into the ground, rocks in the
//     water to ring with foam.
//   build(rd, layout): one InstancedMesh per kind of prop (merged coloured
//     shapes, flat shaded), soft contact shadows, glowing windows, the
//     lighthouse lamp and beam, boats, gulls and chimney smoke.
//   update(rd, state, dt, time): wind in the trees and flags (in the vertex
//     shader), boats rocking on the swell, gulls, smoke, the windmill, night
//     windows and the lighthouse beam; hides grass and flowers on a tile when
//     a battery is built there.
// Each battle has its own kit: the Nile (palms, flat-roofed houses,
// sandstone ruins, an obelisk, feluccas), Copenhagen (spruce and birch, red
// and dark-roofed houses, warehouses, a copper-spired church, a sea fort, a
// windmill, fishing boats), Trafalgar (olives, cypresses and umbrella pines,
// whitewashed villages with winding paths, watchtowers, a fort, a grand
// lighthouse). Browser only.
(function () {
  "use strict";
  var EE = window.EE;
  var K = null; // world3d.kit

  // ---------- geometry helpers ----------

  function M(x, y, z, rx, ry, rz, sx, sy, sz) {
    var m = new THREE.Matrix4();
    m.compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
      new THREE.Vector3(sx || 1, sy || sx || 1, sz || sx || 1));
    return m;
  }
  // A coloured, non-indexed copy of geo, moved by matrix m.
  function S(geo, color, m) {
    var g = geo.index ? geo.toNonIndexed() : geo;
    if (geo !== g) geo.dispose();
    if (m) g.applyMatrix4(m);
    var n = g.attributes.position.count, cl = new Float32Array(n * 3), c = new THREE.Color(color);
    for (var i = 0; i < n; i++) { cl[i * 3] = c.r; cl[i * 3 + 1] = c.g; cl[i * 3 + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(cl, 3));
    return g;
  }
  // Joins coloured parts into one geometry (one draw call per kind).
  function J(parts) {
    var n = 0;
    parts.forEach(function (p) { n += p.attributes.position.count; });
    var pos = new Float32Array(n * 3), col = new Float32Array(n * 3), o = 0;
    parts.forEach(function (p) {
      pos.set(p.attributes.position.array, o * 3); col.set(p.attributes.color.array, o * 3);
      o += p.attributes.position.count; p.dispose();
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }
  // Shapes standing on y (their base at y).
  function box(w, h, d, color, x, y, z, ry) { return S(new THREE.BoxGeometry(w, h, d), color, M(x, (y || 0) + h / 2, z, 0, ry)); }
  function cyl(rt, rb, h, seg, color, x, y, z, rx, rz) { return S(new THREE.CylinderGeometry(rt, rb, h, seg), color, M(x, (y || 0) + h / 2, z, rx, 0, rz)); }
  function cone(r, h, seg, color, x, y, z, ry) { return S(new THREE.ConeGeometry(r, h, seg), color, M(x, (y || 0) + h / 2, z, 0, ry || 0)); }
  function ball(r, color, x, y, z, sx, sy, sz, detail) {
    return S(new THREE.IcosahedronGeometry(r, detail || 0), color, M(x, y, z, 0, 0, 0, sx || 1, sy || sx || 1, sz || sx || 1));
  }
  // Square pyramid roof covering w × d, its base at y.
  function hip(w, d, h, color, x, y, z) {
    var g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
    g.rotateY(Math.PI / 4);
    return S(g, color, M(x, y + h / 2, z, 0, 0, 0, w, h, d));
  }
  // Gable roof: a prism w long (along x), d across, h high, base at y.
  function prism(w, d, h, color, x, y, z, ry) {
    var a = w / 2, b = d / 2, v = [
      -a, 0, b, a, 0, b, a, h, 0, -a, 0, b, a, h, 0, -a, h, 0,
      a, 0, -b, -a, 0, -b, -a, h, 0, a, 0, -b, -a, h, 0, a, h, 0,
      a, 0, b, a, 0, -b, a, h, 0,
      -a, 0, -b, -a, 0, b, -a, h, 0
    ];
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3));
    return S(g, color, M(x, y, z, 0, ry || 0));
  }
  // A two-sided flat triangle (sails), points as [x, y, z] triples.
  function tri(a, b, c, color) {
    var v = a.concat(b, c, a, c, b), g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3));
    return S(g, color);
  }
  // Rough stone: an icosahedron with its corners pushed about (the same push
  // for the same corner, so it stays closed).
  function rock(r, color, x, y, z, sx, sy, sz, seed) {
    var g = new THREE.IcosahedronGeometry(r, 0), p = g.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      var k = 0.72 + 0.5 * K.hash(Math.round(px * 977 + seed * 13), Math.round(py * 631 + pz * 389));
      p.setXYZ(i, px * k, py * k, pz * k);
    }
    return S(g, color, M(x, y, z, seed * 0.7, seed * 1.3, 0, sx || 1, sy || 1, sz || 1));
  }
  // Boat hull: the lower half of a squashed sphere with a deck.
  function hull(w, h, l, color, deck) {
    return [S(new THREE.SphereGeometry(1, 8, 3, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), color, M(0, 0.02, 0, 0, 0, 0, w, h, l)),
      S(new THREE.CircleGeometry(1, 8), deck, M(0, 0.018, 0, -Math.PI / 2, 0, 0, w * 0.96, l * 0.96, 1))];
  }
  // A flag in its own geometry, lying in x (from the pole) and y: cells of
  // colour from a grid, cut into thin strips so it can ripple.
  function flag(widths, heights, colorAt, L, H) {
    var tw = widths.reduce(function (a, b) { return a + b; }, 0), th = heights.reduce(function (a, b) { return a + b; }, 0);
    var parts = [], x = 0;
    widths.forEach(function (wv, i) {
      var y = 0, cw = wv / tw * L, strips = Math.max(1, Math.round(cw / 0.03));
      heights.forEach(function (hv, j) {
        var ch = hv / th * H;
        for (var s = 0; s < strips; s++) {
          var g = new THREE.PlaneGeometry(cw / strips, ch);
          parts.push(S(g, colorAt(i, j), M(x + (s + 0.5) * cw / strips, H - y - ch / 2, 0)));
        }
        y += ch;
      });
      x += cw;
    });
    return J(parts);
  }

  // ---------- materials ----------

  var SWAY = [
    "#ifdef USE_INSTANCING",
    "vec3 eeIP = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);",
    "#else",
    "vec3 eeIP = vec3(0.0);",
    "#endif"
  ].join("\n");
  var MODES = {
    // Trees and grass lean and sway with the wind, more towards the top.
    sway: [SWAY,
      "float eeY = max(0.0, transformed.y);",
      "float eePh = uTime * 1.5 + eeIP.x * 0.9 + eeIP.z * 0.7;",
      "float eeS = (sin(eePh) * 0.7 + sin(eePh * 2.7 + 1.3) * 0.3 + 0.4) * eeY * eeY * (0.3 + length(uWind)) * 0.13;",
      "transformed.x += eeS * 0.9; transformed.z += eeS * 0.5;"].join("\n"),
    // Flags ripple away from the pole.
    flag: [SWAY,
      "float eeF = max(0.0, transformed.x);",
      "transformed.z += sin(uTime * 7.5 - eeF * 30.0 + eeIP.x * 3.0 + eeIP.z) * 0.22 * eeF * (0.45 + length(uWind));",
      "transformed.y -= eeF * eeF * 0.35 * (1.0 - min(1.0, length(uWind)));"].join("\n")
  };

  function material(mode, U, opts) {
    var m = new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true }, opts || {}));
    if (!MODES[mode]) return m;
    m.onBeforeCompile = function (sh) {
      sh.uniforms.uTime = U.uTime; sh.uniforms.uWind = U.uWind;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform vec2 uWind;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + MODES[mode]);
    };
    m.customProgramCacheKey = function () { return "ee-scenery-" + mode; };
    return m;
  }

  // ---------- the prop library ----------
  // Each kind: geo() -> geometry; mode: "sway" | "flag" | (static);
  // blob: contact shadow radius; cast: casts a shadow (default true);
  // win: window spots [x, y, z, turn]; chimney: [x, y, z]; lamp: [x, y, z].

  var WIN = 0x4a3a30;
  var LIB = {
    // ----- shared -----
    barrel: { blob: 0.04, geo: function () {
      return J([cyl(0.028, 0.028, 0.07, 7, 0x7a5232, 0, 0, 0), cyl(0.03, 0.03, 0.008, 7, 0x3a3a38, 0, 0.012, 0), cyl(0.03, 0.03, 0.008, 7, 0x3a3a38, 0, 0.05, 0)]);
    } },
    crate: { blob: 0.045, geo: function () { return J([box(0.06, 0.05, 0.06, 0x9a7444, 0, 0, 0), box(0.045, 0.04, 0.045, 0x8a6638, 0.04, 0, 0.03, 0.5)]); } },
    basket: { blob: 0.035, geo: function () {
      return J([cyl(0.032, 0.024, 0.035, 8, 0xc4a064, 0, 0, 0), ball(0.022, 0x8a4a2a, 0, 0.036, 0, 1, 0.5, 1)]);
    } },
    jar: { blob: 0.03, geo: function () {
      return J([ball(0.028, 0xb86a42, 0, 0.03, 0, 1, 1.2, 1, 1), cyl(0.012, 0.016, 0.02, 6, 0xa45e3a, 0, 0.058, 0)]);
    } },
    nets: { blob: 0.06, geo: function () {
      return J([cyl(0.006, 0.006, 0.12, 4, 0x5a4028, -0.08, 0, 0), cyl(0.006, 0.006, 0.12, 4, 0x5a4028, 0.08, 0, 0),
        box(0.17, 0.006, 0.006, 0x5a4028, 0, 0.11, 0), box(0.15, 0.07, 0.004, 0x8a8a6a, 0, 0.04, 0)]);
    } },
    pebbles: { cast: false, geo: function () {
      return J([rock(0.018, 0xa8a49a, 0, 0.005, 0, 1, 0.6, 1, 1), rock(0.013, 0x8c887e, 0.04, 0.004, 0.02, 1, 0.6, 1, 2),
        rock(0.011, 0x9a958a, -0.03, 0.003, 0.03, 1, 0.6, 1, 3), rock(0.015, 0xb4ae9e, 0.01, 0.004, -0.04, 1, 0.6, 1, 4)]);
    } },

    // ----- the Nile -----
    palm: { mode: "sway", blob: 0.12, geo: function () {
      var parts = [], x = 0, y = 0, lean = 0.12;
      for (var i = 0; i < 5; i++) { // a curved, ringed trunk
        var seg = 0.11;
        parts.push(cyl(0.017 - i * 0.0015, 0.024 - i * 0.0015, seg, 5, i % 2 ? 0x8a6a44 : 0x7a5c3a, x, y, 0, 0, -lean * (1 + i * 0.35)));
        x += Math.sin(lean * (1 + i * 0.35)) * seg; y += Math.cos(lean * (1 + i * 0.35)) * seg - 0.004;
      }
      for (var f = 0; f < 8; f++) { // drooping fronds
        var a = f / 8 * Math.PI * 2 + 0.2, droop = f % 2 ? 0.55 : 0.25;
        parts.push(S(new THREE.ConeGeometry(0.03, 0.26, 3), f % 3 ? 0x5e8c36 : 0x749e40,
          M(x + Math.cos(a) * 0.1, y - 0.02 - droop * 0.06, Math.sin(a) * 0.1, 0, -a, -Math.PI / 2 - droop, 1.2, 1, 0.4)));
      }
      parts.push(ball(0.028, 0x6a4a24, x, y - 0.03, 0, 1.2, 0.9, 1.2));
      parts.push(ball(0.018, 0xc07a2a, x + 0.025, y - 0.05, 0.02));
      return J(parts);
    } },
    palmShort: { mode: "sway", blob: 0.09, geo: function () {
      var parts = [cyl(0.02, 0.028, 0.12, 5, 0x7a5c3a, 0, 0, 0)];
      for (var f = 0; f < 7; f++) {
        var a = f / 7 * Math.PI * 2;
        parts.push(S(new THREE.ConeGeometry(0.028, 0.22, 3), f % 2 ? 0x5a8a34 : 0x6e9a3c, M(Math.cos(a) * 0.08, 0.15, Math.sin(a) * 0.08, 0, -a, -Math.PI / 2 - 0.5, 1.1, 1, 0.4)));
      }
      return J(parts);
    } },
    shrubDry: { mode: "sway", blob: 0.05, geo: function () {
      return J([ball(0.045, 0x8f8f52, 0, 0.03, 0, 1.2, 0.7, 1), ball(0.035, 0xa39a5a, 0.035, 0.04, 0.02, 1, 0.8, 1), ball(0.03, 0x7d8448, -0.03, 0.03, -0.02)]);
    } },
    tuftDune: { mode: "sway", cast: false, geo: function () {
      var p = [];
      for (var i = 0; i < 5; i++) p.push(S(new THREE.ConeGeometry(0.006, 0.07, 3), i % 2 ? 0xc8b46a : 0xa8a058, M(Math.cos(i * 1.3) * 0.015, 0.03, Math.sin(i * 1.3) * 0.015, Math.sin(i * 2.1) * 0.35, 0, Math.cos(i * 2.1) * 0.35)));
      return J(p);
    } },
    flowerNile: { mode: "sway", cast: false, geo: function () { return flowers(0x7a9a48, [0xe87a9a, 0xf2e0e8, 0xe8607a]); } },
    rockSand: { blob: 0.09, geo: function () { return J([rock(0.08, 0xc8a06a, 0, 0.03, 0, 1.3, 0.7, 1, 1), rock(0.05, 0xb48c5a, 0.08, 0.02, 0.04, 1, 0.8, 1, 2)]); } },
    rockSand2: { blob: 0.07, geo: function () { return J([rock(0.07, 0xd2ac72, 0, 0.04, 0, 1, 1.1, 1, 5)]); } },
    houseFlat: { blob: 0.2, chimney: [-0.08, 0.2, 0.06], win: [[0.07, 0.1, 0.121, 0], [-0.07, 0.1, -0.121, Math.PI]], geo: function () {
      return J([box(0.28, 0.18, 0.24, 0xe6d3aa, 0, 0, 0), box(0.29, 0.02, 0.25, 0xd4bc90, 0, 0.18, 0),
        box(0.29, 0.03, 0.012, 0xe6d3aa, 0, 0.19, 0.12), box(0.29, 0.03, 0.012, 0xe6d3aa, 0, 0.19, -0.12),
        box(0.012, 0.03, 0.25, 0xe6d3aa, 0.14, 0.19, 0), box(0.012, 0.03, 0.25, 0xe6d3aa, -0.14, 0.19, 0),
        box(0.05, 0.09, 0.005, 0x5a3a24, -0.06, 0, 0.122),
        box(0.08, 0.004, 0.08, 0xc0504a, 0.06, 0.24, -0.04), cyl(0.004, 0.004, 0.06, 4, 0x6a4a2a, 0.02, 0.19, -0.08), cyl(0.004, 0.004, 0.06, 4, 0x6a4a2a, 0.1, 0.19, 0),
        box(0.06, 0.012, 0.1, 0xcdb48a, 0.17, 0.0, 0.04), box(0.06, 0.012, 0.06, 0xcdb48a, 0.17, 0.06, 0.06), box(0.06, 0.012, 0.04, 0xcdb48a, 0.17, 0.12, 0.07)]);
    } },
    houseTall: { blob: 0.17, chimney: [0.04, 0.38, -0.04], win: [[0.0, 0.2, 0.101, 0], [0.0, 0.08, -0.101, Math.PI]], geo: function () {
      return J([box(0.2, 0.28, 0.2, 0xdcc49a, 0, 0, 0), box(0.21, 0.02, 0.21, 0xc8ae84, 0, 0.28, 0),
        box(0.12, 0.08, 0.1, 0xdcc49a, 0.04, 0.3, -0.04), box(0.05, 0.09, 0.005, 0x4a3020, 0.05, 0, 0.101),
        box(0.26, 0.11, 0.14, 0xe8d8b2, -0.2, 0, 0.03), box(0.27, 0.015, 0.15, 0xc8ae84, -0.2, 0.11, 0.03)]);
    } },
    houseDome: { blob: 0.17, win: [[0.0, 0.1, 0.111, 0]], geo: function () {
      return J([box(0.22, 0.17, 0.22, 0xf0e6d0, 0, 0, 0),
        S(new THREE.SphereGeometry(0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0xf4ecdc, M(0, 0.17, 0)),
        cyl(0.006, 0.006, 0.05, 4, 0xa08a5a, 0, 0.27, 0), box(0.05, 0.09, 0.005, 0x4a6a8a, -0.05, 0, 0.111)]);
    } },
    column: { blob: 0.05, geo: function () {
      return J([box(0.1, 0.03, 0.1, 0xd8b884, 0, 0, 0), cyl(0.032, 0.036, 0.32, 8, 0xe0c290, 0, 0.03, 0), box(0.09, 0.035, 0.09, 0xd2b07a, 0, 0.35, 0)]);
    } },
    columnBroken: { blob: 0.05, geo: function () {
      return J([box(0.1, 0.03, 0.1, 0xd8b884, 0, 0, 0), cyl(0.032, 0.036, 0.15, 8, 0xe0c290, 0, 0.03, 0),
        S(new THREE.CylinderGeometry(0.032, 0.032, 0.1, 8), 0xd6b886, M(0.11, 0.032, 0.03, 0, 0.4, Math.PI / 2)),
        S(new THREE.CylinderGeometry(0.03, 0.032, 0.07, 8), 0xcfae7a, M(-0.08, 0.03, 0.08, 0, 1.6, Math.PI / 2))]);
    } },
    ruinWall: { blob: 0.12, geo: function () {
      return J([box(0.3, 0.12, 0.06, 0xd0ac76, 0, 0, 0), box(0.12, 0.08, 0.06, 0xd0ac76, -0.09, 0.12, 0), box(0.06, 0.04, 0.06, 0xc8a46e, -0.12, 0.2, 0),
        box(0.08, 0.05, 0.065, 0xc49e68, 0.1, 0.12, 0), box(0.05, 0.03, 0.05, 0xc8a46e, 0.2, 0, 0.06, 0.4), box(0.04, 0.03, 0.04, 0xc8a46e, 0.17, 0, -0.07, 0.9)]);
    } },
    obelisk: { blob: 0.12, geo: function () {
      var shaft = new THREE.CylinderGeometry(0.03, 0.05, 0.62, 4); shaft.rotateY(Math.PI / 4);
      var tip = new THREE.ConeGeometry(0.03 * Math.SQRT2 / Math.SQRT2, 0.06, 4); tip.rotateY(Math.PI / 4);
      return J([box(0.18, 0.04, 0.18, 0xc8a46e, 0, 0, 0), box(0.13, 0.04, 0.13, 0xd4b27c, 0, 0.04, 0),
        S(shaft, 0xe2c48e, M(0, 0.39, 0)), S(tip, 0xf0d890, M(0, 0.73, 0))]);
    } },
    fortNile: { blob: 0.42, win: [[0, 0.3, 0.131, 0]], geo: function () {
      var p = [], W = 0xd8bc8a, D = 0xc8a874;
      p.push(box(0.62, 0.16, 0.06, W, 0, 0, 0.28), box(0.62, 0.16, 0.06, W, 0, 0, -0.28), box(0.06, 0.16, 0.5, W, 0.28, 0, 0), box(0.06, 0.16, 0.5, W, -0.28, 0, 0));
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (s) {
        p.push(cyl(0.07, 0.08, 0.22, 8, D, s[0] * 0.3, 0, s[1] * 0.28), cyl(0.075, 0.07, 0.03, 8, W, s[0] * 0.3, 0.22, s[1] * 0.28));
      });
      for (var i = -2; i <= 2; i++) p.push(box(0.04, 0.03, 0.065, D, i * 0.12, 0.16, 0.28), box(0.04, 0.03, 0.065, D, i * 0.12, 0.16, -0.28));
      p.push(box(0.24, 0.34, 0.26, 0xe2c896, 0, 0, 0), box(0.25, 0.02, 0.27, D, 0, 0.34, 0));
      p.push(S(new THREE.SphereGeometry(0.08, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0xe8d4a4, M(0.04, 0.36, 0.03)));
      p.push(cyl(0.006, 0.006, 0.36, 4, 0x4a3a2a, -0.09, 0.34, -0.09));
      p.push(box(0.08, 0.1, 0.005, 0x4a3020, 0, 0, 0.311));
      return J(p);
    }, flag: { pattern: "france", at: [-0.09, 0.66, -0.09], size: 0.2 } },
    lighthouseNile: { blob: 0.2, lamp: [0, 0.78, 0], geo: function () {
      var p = [], W = 0xdcc092;
      p.push(box(0.3, 0.06, 0.3, 0xc8a46e, 0, 0, 0), box(0.22, 0.26, 0.22, W, 0, 0.06, 0), box(0.25, 0.025, 0.25, 0xc8a874, 0, 0.32, 0));
      p.push(cyl(0.085, 0.1, 0.26, 8, 0xe4cc9e, 0, 0.345, 0), cyl(0.1, 0.1, 0.02, 8, 0xc8a874, 0, 0.6, 0));
      p.push(cyl(0.06, 0.06, 0.12, 8, 0xe8d8b4, 0, 0.62, 0));
      p.push(S(new THREE.SphereGeometry(0.07, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0xb89a68, M(0, 0.74, 0)));
      p.push(box(0.05, 0.08, 0.005, 0x4a3020, 0, 0.06, 0.111));
      return J(p);
    } },
    felucca: { boat: true, geo: function () {
      var p = hull(0.055, 0.035, 0.16, 0x6a4a2e, 0x9a7a52);
      p.push(cyl(0.004, 0.005, 0.26, 4, 0x4a3420, 0, 0.02, 0.04, -0.12, 0));
      p.push(tri([0, 0.04, -0.16], [0, 0.32, 0.14], [0, 0.06, 0.1], 0xf2e8d4));
      p.push(cyl(0.003, 0.003, 0.4, 4, 0x4a3420, 0, 0.0, -0.01, 1.0, 0));
      return J(p);
    } },
    dock: { blob: 0, cast: true, geo: function () { return dockGeo(0x9a7a52, 0x6a4c30, 0.8); } },

    // ----- Copenhagen -----
    spruce: { mode: "sway", blob: 0.1, geo: function () {
      return J([cyl(0.014, 0.02, 0.08, 5, 0x4e3420, 0, 0, 0), cone(0.12, 0.2, 7, 0x2c4a30, 0, 0.05, 0), cone(0.095, 0.18, 7, 0x325634, 0, 0.16, 0, 0.3),
        cone(0.065, 0.16, 7, 0x3a6038, 0, 0.27, 0, 0.6)]);
    } },
    pineTall: { mode: "sway", blob: 0.09, geo: function () {
      return J([cyl(0.014, 0.02, 0.34, 5, 0x8a5a3a, 0, 0, 0), ball(0.08, 0x2f5434, 0.01, 0.38, 0, 1.2, 0.6, 1.1), ball(0.06, 0x38603a, -0.04, 0.31, 0.03, 1.1, 0.6, 1),
        ball(0.05, 0x2a4c30, 0.05, 0.3, -0.03, 1, 0.55, 1)]);
    } },
    birch: { mode: "sway", blob: 0.08, geo: function () {
      return J([cyl(0.01, 0.014, 0.26, 5, 0xe8e4da, 0, 0, 0), cyl(0.0105, 0.0105, 0.012, 5, 0x3a3a38, 0, 0.08, 0), cyl(0.0105, 0.0105, 0.01, 5, 0x3a3a38, 0, 0.16, 0),
        ball(0.075, 0x7aa04e, 0, 0.3, 0, 1, 1.2, 1), ball(0.05, 0x8cae58, 0.04, 0.24, 0.02)]);
    } },
    heather: { mode: "sway", blob: 0.04, geo: function () {
      return J([ball(0.04, 0x6a5a6a, 0, 0.022, 0, 1.3, 0.6, 1), ball(0.03, 0x8a6a8e, 0.03, 0.03, 0.02, 1, 0.6, 1), ball(0.028, 0x4e5a42, -0.03, 0.02, -0.01, 1, 0.6, 1)]);
    } },
    tuftNorth: { mode: "sway", cast: false, geo: function () {
      var p = [];
      for (var i = 0; i < 5; i++) p.push(S(new THREE.ConeGeometry(0.006, 0.06, 3), i % 2 ? 0x6a9048 : 0x58803c, M(Math.cos(i * 1.3) * 0.015, 0.026, Math.sin(i * 1.3) * 0.015, Math.sin(i * 2.1) * 0.3, 0, Math.cos(i * 2.1) * 0.3)));
      return J(p);
    } },
    flowerNorth: { mode: "sway", cast: false, geo: function () { return flowers(0x5a8040, [0xf4f0e0, 0xf2d24a, 0xf4f0e0]); } },
    rockGrey: { blob: 0.09, geo: function () { return J([rock(0.08, 0x8c9092, 0, 0.03, 0, 1.3, 0.75, 1, 3), rock(0.05, 0x7a7e80, 0.08, 0.02, 0.05, 1, 0.8, 1, 4)]); } },
    rockGrey2: { blob: 0.07, geo: function () { return J([rock(0.065, 0x9a9c9a, 0, 0.035, 0, 1, 1, 1.2, 7)]); } },
    houseRed: { blob: 0.2, chimney: [0.08, 0.36, 0.04], win: [[0.07, 0.09, 0.101, 0], [-0.07, 0.09, 0.101, 0], [0.0, 0.09, -0.101, Math.PI]], geo: function () {
      return J([box(0.3, 0.17, 0.2, 0xe2c88a, 0, 0, 0), prism(0.33, 0.24, 0.15, 0xa8452e, 0, 0.17, 0), box(0.03, 0.08, 0.03, 0x8a5a44, 0.08, 0.26, 0.04),
        box(0.05, 0.09, 0.005, 0x4a3022, 0, 0, 0.101), box(0.31, 0.012, 0.21, 0xf0ebe0, 0, 0.165, 0)]);
    } },
    houseDark: { blob: 0.2, chimney: [-0.08, 0.35, -0.03], win: [[0.07, 0.09, 0.101, 0], [-0.07, 0.09, 0.101, 0]], geo: function () {
      return J([box(0.28, 0.16, 0.2, 0xa4483a, 0, 0, 0), prism(0.31, 0.24, 0.15, 0x3e4650, 0, 0.16, 0), box(0.03, 0.08, 0.03, 0x6a6a6a, -0.08, 0.25, -0.03),
        box(0.05, 0.09, 0.005, 0xf0ebe0, 0, 0, 0.101), box(0.29, 0.012, 0.21, 0xf0ebe0, 0, 0.155, 0)]);
    } },
    houseWhite: { blob: 0.18, chimney: [0.06, 0.33, 0], win: [[0.06, 0.09, 0.091, 0], [-0.06, 0.09, -0.091, Math.PI]], geo: function () {
      return J([box(0.26, 0.16, 0.18, 0xf0ece2, 0, 0, 0), prism(0.29, 0.22, 0.14, 0x9c3c2a, 0, 0.16, 0), box(0.03, 0.08, 0.03, 0x8a5a44, 0.06, 0.24, 0),
        box(0.05, 0.08, 0.005, 0x3a5a3a, -0.05, 0, 0.091)]);
    } },
    warehouse: { blob: 0.22, win: [[0.05, 0.12, 0.151, 0], [-0.05, 0.12, 0.151, 0], [0.05, 0.25, 0.151, 0], [-0.05, 0.25, 0.151, 0]], geo: function () {
      var g = prism(0.3, 0.24, 0.16, 0x3e4650, 0, 0.36, 0, Math.PI / 2);
      return J([box(0.24, 0.36, 0.3, 0xc8783e, 0, 0, 0), g, box(0.07, 0.1, 0.005, 0x3a2a1e, 0, 0, 0.151),
        box(0.06, 0.07, 0.005, 0x3a2a1e, 0, 0.33, 0.152), box(0.008, 0.008, 0.08, 0x3a2a1e, 0, 0.44, 0.17)]);
    } },
    church: { blob: 0.32, win: [[0.1, 0.13, 0.131, 0], [-0.02, 0.13, 0.131, 0], [0.1, 0.13, -0.131, Math.PI], [-0.02, 0.13, -0.131, Math.PI]], geo: function () {
      var p = [];
      p.push(box(0.46, 0.24, 0.26, 0xe6dccb, 0.06, 0, 0), prism(0.5, 0.3, 0.18, 0x8a3a2c, 0.06, 0.24, 0));
      p.push(box(0.16, 0.5, 0.16, 0xe2d6c2, -0.24, 0, 0), box(0.17, 0.03, 0.17, 0xcfc2aa, -0.24, 0.5, 0));
      var sp = new THREE.ConeGeometry(0.1, 0.62, 4); sp.rotateY(Math.PI / 4);
      p.push(S(sp, 0x5fa088, M(-0.24, 0.84, 0)), ball(0.018, 0xe8c050, -0.24, 1.16, 0), cyl(0.003, 0.003, 0.08, 4, 0x2a2a2a, -0.24, 1.17, 0));
      p.push(box(0.06, 0.12, 0.005, 0x4a3020, -0.24, 0, 0.081), box(0.05, 0.06, 0.005, 0x2a2a2a, -0.24, 0.38, 0.081));
      return J(p);
    } },
    fortDanish: { blob: 0.5, geo: function () {
      var p = [], ST = 0x8e8a80, GR = 0x6a8a4a;
      p.push(cyl(0.38, 0.42, 0.14, 12, ST, 0, -0.04, 0), cyl(0.36, 0.38, 0.05, 12, GR, 0, 0.1, 0));
      for (var i = 0; i < 12; i++) {
        var a = i / 12 * Math.PI * 2;
        if (i % 2) p.push(box(0.07, 0.05, 0.06, 0x9a968c, Math.cos(a) * 0.36, 0.1, Math.sin(a) * 0.36, -a));
        else p.push(cyl(0.012, 0.014, 0.1, 5, 0x2a2a2a, Math.cos(a) * 0.38, 0.12, Math.sin(a) * 0.38, Math.PI / 2, 0));
      }
      p.push(box(0.2, 0.12, 0.14, 0xb8a890, -0.05, 0.12, 0.02), prism(0.22, 0.16, 0.08, 0x8a3a2c, -0.05, 0.24, 0.02));
      p.push(cyl(0.006, 0.006, 0.4, 4, 0x4a3a2a, 0.14, 0.12, -0.1));
      return J(p);
    }, flag: { pattern: "denmark", at: [0.14, 0.5, -0.1], size: 0.22 } },
    windmill: { blob: 0.14, win: [[0, 0.2, 0.081, 0]], geo: function () {
      return J([cyl(0.1, 0.13, 0.08, 8, 0x8a8278, 0, 0, 0), cone(0.11, 0.06, 8, 0x5a4a3a, 0, 0.08, 0), box(0.14, 0.2, 0.16, 0x9a6a44, 0, 0.12, 0),
        prism(0.17, 0.18, 0.08, 0x5a4434, 0, 0.32, 0, Math.PI / 2), cyl(0.01, 0.01, 0.06, 5, 0x3a2a1e, 0, 0.27, 0.1, Math.PI / 2, 0)]);
    }, sails: [0, 0.28, 0.12] },
    boatDanish: { boat: true, geo: function () {
      var p = hull(0.06, 0.04, 0.17, 0x3a3430, 0x8a7a62);
      p.push(box(0.1, 0.006, 0.34, 0x8a2a22, 0, 0.022, 0), cyl(0.004, 0.005, 0.28, 4, 0x4a3420, 0, 0.02, 0.03));
      p.push(box(0.06, 0.04, 0.06, 0x8a7a62, 0, 0.02, -0.08), cyl(0.008, 0.008, 0.16, 5, 0xd8d0bc, 0, 0.0, 0.0, 1.1, 0));
      p.push(tri([0, 0.06, 0.03], [0, 0.26, 0.03], [0, 0.06, 0.14], 0xcabda0));
      return J(p);
    } },
    pier: { blob: 0, geo: function () { return dockGeo(0x7a6a58, 0x4a3e32, 0.9); } },

    // ----- Trafalgar -----
    olive: { mode: "sway", blob: 0.11, geo: function () {
      return J([cyl(0.018, 0.026, 0.12, 5, 0x6a5848, 0, 0, 0, 0, 0.25), cyl(0.012, 0.018, 0.1, 5, 0x6a5848, 0.03, 0.1, 0, 0, -0.4),
        ball(0.075, 0x7d8c5c, 0.04, 0.22, 0, 1.3, 0.75, 1.2), ball(0.06, 0x8f9c6a, -0.04, 0.2, 0.04, 1.2, 0.8, 1), ball(0.05, 0x6f7e52, 0.02, 0.27, -0.04, 1, 0.8, 1)]);
    } },
    cypress: { mode: "sway", blob: 0.06, geo: function () {
      return J([cyl(0.012, 0.016, 0.05, 5, 0x4e3420, 0, 0, 0), ball(0.06, 0x2c4a2a, 0, 0.26, 0, 1, 4, 1, 1), ball(0.045, 0x355630, 0.01, 0.2, 0.02, 1, 2.5, 1)]);
    } },
    umbrellaPine: { mode: "sway", blob: 0.13, geo: function () {
      return J([cyl(0.014, 0.022, 0.4, 5, 0x7a4e30, 0, 0, 0, 0.08, 0.1), ball(0.15, 0x3f6a34, 0.03, 0.44, 0.03, 1.2, 0.36, 1.1), ball(0.1, 0x4a7a3c, -0.06, 0.46, -0.02, 1.1, 0.35, 1)]);
    } },
    maquis: { mode: "sway", blob: 0.05, geo: function () {
      return J([ball(0.045, 0x4e6a38, 0, 0.03, 0, 1.2, 0.7, 1), ball(0.035, 0x5e7a40, 0.04, 0.035, 0.02), ball(0.03, 0x46603a, -0.03, 0.03, -0.02)]);
    } },
    broom: { mode: "sway", blob: 0.04, geo: function () {
      return J([ball(0.04, 0x6a7a3a, 0, 0.03, 0, 1.1, 0.8, 1), ball(0.018, 0xf2c830, 0.02, 0.06, 0.01), ball(0.015, 0xf2c830, -0.02, 0.055, -0.01), ball(0.014, 0xe8b820, 0.0, 0.05, 0.03)]);
    } },
    tuftSouth: { mode: "sway", cast: false, geo: function () {
      var p = [];
      for (var i = 0; i < 5; i++) p.push(S(new THREE.ConeGeometry(0.006, 0.065, 3), i % 2 ? 0xa8a860 : 0x8a9a4c, M(Math.cos(i * 1.3) * 0.015, 0.028, Math.sin(i * 1.3) * 0.015, Math.sin(i * 2.1) * 0.32, 0, Math.cos(i * 2.1) * 0.32)));
      return J(p);
    } },
    flowerSouth: { mode: "sway", cast: false, geo: function () { return flowers(0x7a9046, [0xd84a3a, 0xf2e8d0, 0xe0563a]); } },
    rockGold: { blob: 0.09, geo: function () { return J([rock(0.08, 0xcc9c62, 0, 0.03, 0, 1.3, 0.75, 1, 6), rock(0.05, 0xb48452, 0.08, 0.02, 0.04, 1, 0.8, 1, 8)]); } },
    rockGold2: { blob: 0.07, geo: function () { return J([rock(0.07, 0xd6a86c, 0, 0.04, 0, 1, 1.1, 1, 9)]); } },
    houseSpain: { blob: 0.18, win: [[0.06, 0.09, 0.101, 0], [-0.06, 0.09, -0.101, Math.PI]], geo: function () {
      return J([box(0.26, 0.17, 0.2, 0xf6f2ea, 0, 0, 0), hip(0.3, 0.24, 0.09, 0xc4623c, 0, 0.17, 0), box(0.265, 0.02, 0.205, 0xd8b070, 0, 0, 0),
        box(0.05, 0.09, 0.005, 0x3a5a8a, -0.06, 0, 0.101), box(0.03, 0.06, 0.03, 0xf6f2ea, 0.07, 0.22, -0.04)]);
    }, chimney: [0.07, 0.29, -0.04] },
    houseSpain2: { blob: 0.2, win: [[0.0, 0.2, 0.101, 0], [0.12, 0.08, 0.071, 0]], geo: function () {
      return J([box(0.2, 0.28, 0.2, 0xf6f2ea, 0, 0, 0), box(0.21, 0.03, 0.21, 0xf6f2ea, 0, 0.28, 0), hip(0.24, 0.24, 0.08, 0xc4623c, 0, 0.29, 0),
        box(0.18, 0.14, 0.14, 0xf2ece0, 0.16, 0, 0.0), box(0.19, 0.02, 0.15, 0xe6dccc, 0.16, 0.14, 0),
        box(0.19, 0.03, 0.006, 0xf2ece0, 0.16, 0.15, 0.072), box(0.04, 0.03, 0.04, 0xb8503a, 0.2, 0.16, 0.0),
        box(0.05, 0.09, 0.005, 0x6a3a22, 0.0, 0, 0.101)]);
    } },
    chapel: { blob: 0.25, win: [[0.08, 0.12, 0.121, 0], [-0.08, 0.12, -0.121, Math.PI]], geo: function () {
      return J([box(0.36, 0.22, 0.24, 0xf8f4ec, 0, 0, 0), prism(0.38, 0.27, 0.1, 0xc4623c, 0, 0.22, 0),
        box(0.04, 0.2, 0.2, 0xf8f4ec, -0.18, 0.22, 0), box(0.044, 0.05, 0.06, 0x3a3030, -0.18, 0.3, 0), ball(0.014, 0xc8a040, -0.18, 0.31, 0),
        S(new THREE.ConeGeometry(0.07, 0.05, 3), 0xf8f4ec, M(-0.18, 0.445, 0, 0, Math.PI / 2, 0, 1, 1, 1.4)),
        box(0.06, 0.11, 0.005, 0x6a3a22, 0.06, 0, 0.121), box(0.004, 0.05, 0.004, 0x3a3030, -0.18, 0.47, 0), box(0.03, 0.004, 0.004, 0x3a3030, -0.18, 0.5, 0)]);
    } },
    watchtower: { blob: 0.16, geo: function () {
      var p = [cyl(0.1, 0.13, 0.48, 9, 0xcbb084, 0, 0, 0), cyl(0.115, 0.1, 0.04, 9, 0xbfa27a, 0, 0.48, 0)];
      for (var i = 0; i < 9; i += 2) { var a = i / 9 * Math.PI * 2; p.push(box(0.04, 0.04, 0.03, 0xcbb084, Math.cos(a) * 0.1, 0.52, Math.sin(a) * 0.1, -a)); }
      p.push(box(0.04, 0.07, 0.005, 0x3a2a1e, 0, 0.26, 0.117), box(0.03, 0.04, 0.005, 0x3a2a1e, 0.0, 0.4, -0.107));
      return J(p);
    } },
    fortSpain: { blob: 0.45, geo: function () {
      var p = [], W = 0xd4b88a, D = 0xc4a478;
      p.push(box(0.66, 0.16, 0.1, W, 0, 0, 0.2), box(0.1, 0.16, 0.44, W, -0.28, 0, 0), box(0.1, 0.16, 0.44, W, 0.28, 0, 0));
      for (var i = -3; i <= 3; i++) p.push(box(0.05, 0.035, 0.1, D, i * 0.1, 0.16, 0.2));
      [[-0.3, 0.22], [0.3, 0.22]].forEach(function (c) {
        var b = new THREE.CylinderGeometry(0.1, 0.12, 0.2, 4); b.rotateY(Math.PI / 4);
        p.push(S(b, D, M(c[0], 0.1, c[1])));
      });
      p.push(box(0.24, 0.2, 0.2, 0xf0e8d8, 0.04, 0, -0.05), hip(0.28, 0.24, 0.08, 0xc4623c, 0.04, 0.2, -0.05));
      for (var g = -1; g <= 1; g++) p.push(cyl(0.012, 0.014, 0.1, 5, 0x2a2a2a, g * 0.18, 0.18, 0.27, Math.PI / 2, 0));
      p.push(cyl(0.006, 0.006, 0.36, 4, 0x4a3a2a, -0.2, 0.16, -0.1));
      return J(p);
    }, flag: { pattern: "spain", at: [-0.2, 0.5, -0.1], size: 0.22 } },
    lighthouseGrand: { blob: 0.3, lamp: [0, 1.08, 0], win: [[0.18, 0.08, 0.121, 0]], geo: function () {
      var p = [];
      var base = new THREE.CylinderGeometry(0.22, 0.25, 0.1, 8); p.push(S(base, 0xbfa27a, M(0, 0.05, 0)));
      p.push(box(0.2, 0.14, 0.24, 0xf6f2ea, 0.18, 0.06, 0), hip(0.24, 0.28, 0.07, 0xc4623c, 0.18, 0.2, 0));
      for (var i = 0; i < 4; i++) {
        var r0 = 0.11 - i * 0.012, r1 = 0.11 - (i + 1) * 0.012;
        p.push(cyl(r1, r0, 0.2, 10, i === 2 ? 0xd89a4a : 0xf6f2ea, 0, 0.1 + i * 0.2, 0));
      }
      p.push(cyl(0.11, 0.1, 0.03, 12, 0x6a6a66, 0, 0.9, 0));
      for (var k = 0; k < 10; k++) { var a = k / 10 * Math.PI * 2; p.push(cyl(0.003, 0.003, 0.04, 3, 0x2a2a2a, Math.cos(a) * 0.105, 0.93, Math.sin(a) * 0.105)); }
      p.push(cyl(0.065, 0.065, 0.01, 10, 0x2a2a2a, 0, 0.93, 0), cyl(0.07, 0.07, 0.015, 10, 0x2a2a2a, 0, 1.06, 0));
      p.push(S(new THREE.SphereGeometry(0.07, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0x3a4a44, M(0, 1.075, 0)), ball(0.014, 0x2a2a2a, 0, 1.15, 0));
      p.push(box(0.05, 0.09, 0.005, 0x3a5a8a, 0, 0.1, 0.105));
      return J(p);
    } },
    lighthouseDanish: { blob: 0.2, lamp: [0, 0.74, 0], geo: function () {
      var p = [box(0.26, 0.06, 0.26, 0x8e8a80, 0, 0, 0)];
      var t = new THREE.CylinderGeometry(0.075, 0.1, 0.6, 4); t.rotateY(Math.PI / 4);
      p.push(S(t, 0xf2efe6, M(0, 0.36, 0)), box(0.17, 0.025, 0.17, 0x3a3a3a, 0, 0.66, 0), cyl(0.06, 0.06, 0.1, 8, 0xe8e0c8, 0, 0.685, 0));
      p.push(S(new THREE.ConeGeometry(0.075, 0.09, 8), 0xa8382c, M(0, 0.83, 0)), box(0.05, 0.08, 0.005, 0x3a2a1e, 0, 0.06, 0.101));
      return J(p);
    } },
    boatSpain: { boat: true, geo: function () {
      var p = hull(0.055, 0.035, 0.15, 0x2a5a8a, 0xb89a6a);
      p.push(box(0.11, 0.01, 0.3, 0xf0ebe0, 0, 0.02, 0), cyl(0.004, 0.005, 0.2, 4, 0x4a3420, 0, 0.02, 0.03, -0.1, 0));
      p.push(tri([0, 0.05, -0.1], [0, 0.26, 0.1], [0, 0.05, 0.1], 0xf4ecda));
      return J(p);
    } },
    jetty: { blob: 0, geo: function () { return dockGeo(0xa88a62, 0x6a4c30, 0.85); } }
  };

  // Flowers: a few stems with coloured heads.
  function flowers(stem, heads) {
    var p = [];
    for (var i = 0; i < 4; i++) {
      var a = i * 1.7, r = 0.02 + (i % 2) * 0.012, x = Math.cos(a) * r, z = Math.sin(a) * r;
      p.push(cyl(0.003, 0.003, 0.04 + (i % 3) * 0.01, 3, stem, x, 0, z));
      p.push(ball(0.011, heads[i % heads.length], x, 0.045 + (i % 3) * 0.01, z, 1, 0.7, 1));
    }
    p.push(S(new THREE.ConeGeometry(0.008, 0.04, 3), stem, M(0.01, 0.018, -0.01, 0.3, 0, -0.2)));
    return J(p);
  }

  // A plank jetty running out along +z from the shore: deck at y 0.07.
  function dockGeo(plank, post, len) {
    var p = [];
    for (var i = 0; i < Math.round(len / 0.05); i++) p.push(box(0.2, 0.012, 0.042, i % 3 ? plank : 0x8a6a44, (i % 2) * 0.004, 0.065, -0.02 + i * 0.05));
    for (var k = 0; k <= 3; k++) {
      var z = k / 3 * (len - 0.04);
      p.push(cyl(0.013, 0.013, 0.4, 5, post, -0.09, -0.3, z), cyl(0.013, 0.013, 0.4, 5, post, 0.09, -0.3, z));
    }
    p.push(box(0.02, 0.025, len - 0.04, post, -0.1, 0.05, len / 2 - 0.04), box(0.02, 0.025, len - 0.04, post, 0.1, 0.05, len / 2 - 0.04));
    return J(p);
  }

  var FLAGS = {
    france: { w: [1, 1, 1], h: [1], at: function (i) { return [0x23408e, 0xf2efe6, 0xc8282c][i]; } },
    denmark: { w: [3, 1, 4.5], h: [3, 1, 3], at: function (i, j) { return i === 1 || j === 1 ? 0xf4f1e8 : 0xc8102e; } },
    spain: { w: [1], h: [1, 2, 1], at: function (i, j) { return j === 1 ? 0xf1bf00 : 0xaa151b; } }
  };

  // ---------- the battles' plans ----------
  // Trees by place: pick(x, z, ctx) -> kind. Undergrowth: tufts, flowers,
  // shrubs. Buildings: houses, landmarks, boats, docks.
  var PLANS = {
    nile: {
      tree: function (x, z, cx) { return cx.coastNear < 1.6 || cx.n > 0.55 ? (cx.h2 < 0.3 ? "palmShort" : "palm") : "shrubDry"; },
      treeDensity: 0.95, groveScale: 0.42,
      tuft: "tuftDune", flower: "flowerNile", shrub: "shrubDry", flowerChance: 0.12,
      rocks: ["rockSand", "rockSand2"], houses: ["houseFlat", "houseFlat", "houseTall", "houseDome"], props: ["basket", "jar", "jar", "basket", "barrel"],
      dock: "dock", boats: ["felucca"], villages: 2, villageSize: [5, 4], smoke: 0.3,
      lighthouse: "lighthouseNile", shoreRocks: 0.2, landmarks: [{ kind: "fortNile", where: "coast" }, { kind: "obelisk", where: "inland", ruins: true }]
    },
    copenhagen: {
      tree: function (x, z, cx) { return cx.n2 < 0.4 ? "birch" : cx.n > 0.5 ? "spruce" : "pineTall"; },
      treeDensity: 1.1, groveScale: 0.38,
      tuft: "tuftNorth", flower: "flowerNorth", shrub: "heather", flowerChance: 0.1,
      rocks: ["rockGrey", "rockGrey2"], houses: ["houseRed", "houseDark", "houseWhite", "houseRed"], props: ["barrel", "crate", "nets", "barrel"],
      dock: "pier", boats: ["boatDanish"], villages: 2, villageSize: [6, 4], smoke: 0.85, warehouse: "warehouse", church: "church",
      lighthouse: "lighthouseDanish", shoreRocks: 0.7, landmarks: [{ kind: "fortDanish", where: "coast" }, { kind: "windmill", where: "inland" }]
    },
    trafalgar: {
      tree: function (x, z, cx) { return cx.n2 > 0.62 ? "cypress" : cx.n > 0.45 ? "olive" : "umbrellaPine"; },
      treeDensity: 1.0, groveScale: 0.4,
      tuft: "tuftSouth", flower: "flowerSouth", shrub: "maquis", shrub2: "broom", flowerChance: 0.16,
      rocks: ["rockGold", "rockGold2"], houses: ["houseSpain", "houseSpain", "houseSpain2"], props: ["jar", "barrel", "basket", "nets"],
      dock: "jetty", boats: ["boatSpain"], villages: 2, villageSize: [5, 4], smoke: 0.35, church: "chapel", paths: 1,
      lighthouse: "lighthouseGrand", lighthouseScale: 1.25, shoreRocks: 0.35, landmarks: [{ kind: "watchtower", where: "rock" }, { kind: "fortSpain", where: "coast" }, { kind: "watchtower", where: "coast" }]
    }
  };

  // ---------- planning ----------

  function plan(rd) {
    K = EE.world3d.kit;
    var map = rd.map, P = PLANS[map.id] || PLANS.nile, ground = EE.world3d.groundAt, hash = K.hash, smooth = K.smooth;
    var high = rd.quality === "high", dens = high ? 1 : 0.55;
    var L = { items: {}, paths: [], stamps: [], boats: [], birds: [], chimneys: [], flags: [], lamp: null, sails: null };
    var REACH = 5;
    var key = function (c, r) { return c + "," + r; };
    var inMap = function (c, r) { return c >= 0 && r >= 0 && c < map.cols && r < map.rows; };
    var code = function (c, r) { return K.codeAt(map, c, r); };
    var land = function (c, r) { return EE.map.isLand(code(c, r)); };
    var besideC = function (c, r) {
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) if (code(c + dc, r + dr) === "C") return true;
      return false;
    };

    // Where ships sail (both routes, carried past their ends): keep it clear.
    var route = {};
    [map.path, map.raiderPath].forEach(function (path) {
      if (!path) return;
      for (var d = -4; d <= path.length + 4; d += 0.1) {
        var p = EE.map.positionAt(path, Math.min(d, path.length));
        if (d > path.length) { var s = path.segments[path.segments.length - 1]; p = { x: s.b.x + Math.cos(s.angle) * (d - path.length), y: s.b.y + Math.sin(s.angle) * (d - path.length) }; }
        for (var r = Math.floor(p.y - 1); r <= Math.floor(p.y + 1); r++) for (var c = Math.floor(p.x - 1); c <= Math.floor(p.x + 1); c++) {
          var dx = Math.max(c - p.x, 0, p.x - (c + 1)), dz = Math.max(r - p.y, 0, p.y - (r + 1));
          if (dx * dx + dz * dz < 0.8 * 0.8) route[key(c, r)] = true;
        }
      }
    });

    var spot = rd.signalSpot, used = {}, tiles = [], byKey = {};
    if (spot) used[key(spot.c, spot.r)] = true;
    for (var r = -REACH; r < map.rows + REACH; r++) for (var c = -REACH; c < map.cols + REACH; c++) {
      var t = { c: c, r: r, code: code(c, r), inMap: inMap(c, r), out: K.outside(map, c + 0.5, r + 0.5) };
      t.land = EE.map.isLand(t.code);
      t.build = t.inMap && EE.map.isBuildable(map, c, r);
      t.free = t.land && !besideC(c, r) && !(spot && spot.c === c && spot.r === r);
      t.water = !t.land;
      t.open = t.water && !besideC(c, r) && !route[key(c, r)];
      tiles.push(t); byKey[key(c, r)] = t;
    }
    var at = function (c, r) { return byKey[key(c, r)]; };
    var DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    tiles.forEach(function (t) {
      var sea = 0, open = 0;
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) if (!land(t.c + dc, t.r + dr)) sea++;
      DIRS.forEach(function (d) { var n = at(t.c + d[0], t.r + d[1]); if (n && n.open) open++; });
      t.sea = sea; t.coast = open;
    });
    // How visible a tile is: inside the map best, fading a few tiles out.
    var seen = function (t) { return t.inMap ? 1 : Math.max(0, 1 - t.out / 3.5); };

    // ----- placing -----
    var spots = []; // things placed so far, to keep apart: {x, z, r}
    var clear = function (x, z, r) {
      for (var i = 0; i < spots.length; i++) { var s = spots[i], dx = s.x - x, dz = s.z - z; if (dx * dx + dz * dz < (s.r + r) * (s.r + r)) return false; }
      return true;
    };
    var tileOf = function (x, z) { return at(Math.floor(x), Math.floor(z)); };
    // A land prop: only on dry ground, on a free tile (or, for "build" props, a buildable one).
    // Levels the ground under a building: on top of crags, the mean elsewhere.
    var level = function (x, z, r, top) {
      var hs = [ground(x, z)];
      for (var i = 0; i < 8; i++) hs.push(ground(x + Math.cos(i * 0.785) * r, z + Math.sin(i * 0.785) * r));
      var h = top ? Math.max.apply(null, hs) : hs.reduce(function (a, b) { return a + b; }, 0) / hs.length;
      EE.world3d.addPad(x, z, r, h);
      return h;
    };
    var put = function (kind, x, z, rot, s, opt) {
      opt = opt || {};
      if (opt.pad) {
        var tp = tileOf(x, z);
        if (!tp || !tp.free || (opt.r && !clear(x, z, opt.r))) return false;
        level(x, z, opt.pad, tp.code === "r");
      }
      var t = tileOf(x, z);
      if (!t) return false;
      if (!opt.water) {
        if (opt.onBuild ? !(t.build || t.free) : !t.free) return false;
        var y = ground(x, z);
        if (y < (opt.minH === undefined ? 0.04 : opt.minH)) return false;
      }
      if (opt.r && !clear(x, z, opt.r)) return false;
      if (opt.r) spots.push({ x: x, z: z, r: opt.r });
      (L.items[kind] = L.items[kind] || []).push({ x: x, y: opt.y !== undefined ? opt.y : ground(x, z), z: z, rot: rot, s: s, tile: t.build ? key(t.c, t.r) : null });
      return true;
    };
    var bestTile = function (filter, score) {
      var best = null, bs = -Infinity;
      tiles.forEach(function (t) { if (!used[key(t.c, t.r)] && filter(t)) { var s = score(t); if (s > bs) { bs = s; best = t; } } });
      return best;
    };
    var landmarksAt = [];
    var farFromMarks = function (t) {
      var d = 99;
      landmarksAt.forEach(function (m) { d = Math.min(d, Math.hypot(m.c - t.c, m.r - t.r)); });
      return Math.min(d, 6);
    };
    // The tile's best facing towards open water (a dock goes that way).
    var seaward = function (t) {
      var best = null;
      DIRS.forEach(function (d) { var n = at(t.c + d[0], t.r + d[1]); if (n && n.open && (!best || hash(t.c + d[0] * 7, t.r + d[1] * 3) > 0.3)) best = d; });
      return best;
    };
    var faceRot = function (d) { return d ? Math.atan2(d[0], d[1]) : 0; }; // turns local +z towards d

    // ----- the signal fort's footing (exit3d builds the fort) -----
    var fs = EE.route.fortSpot(map);
    spots.push({ x: fs.x, z: fs.y, r: 0.5 });
    EE.world3d.addPad(fs.x, fs.y, 0.46, Math.max(0.14, ground(fs.x, fs.y)));

    // ----- the lighthouse: on the free tile with the most open sea around it -----
    var lt = bestTile(function (t) { return t.free && seen(t) > 0.5; }, function (t) {
      return t.sea * 2 + (t.code === "r" ? 3 : 0) + (t.inMap ? 2 : 0) + hash(t.c, t.r);
    });
    if (lt && LIB[P.lighthouse]) {
      used[key(lt.c, lt.r)] = true; landmarksAt.push(lt);
      var lx = lt.c + 0.5, lz = lt.r + 0.5;
      put(P.lighthouse, lx, lz, faceRot(seaward(lt)) + Math.PI, P.lighthouseScale || 1, { r: 0.3, minH: -1, pad: 0.24 });
      var lp = LIB[P.lighthouse].lamp;
      L.lamp = { x: lx + lp[0], y: ground(lx, lz) + lp[1] * (P.lighthouseScale || 1), z: lz + lp[2] };
      stampRocks(lt, 3);
    }

    // ----- landmarks -----
    P.landmarks.forEach(function (lm, n) {
      var t = bestTile(function (t) {
        if (!t.free || seen(t) < 0.4) return false;
        if (lm.where === "rock") return t.code === "r";
        if (lm.where === "coast") return t.coast > 0 && t.code !== "r";
        return t.code !== "r" && t.sea === 0;
      }, function (t) {
        return farFromMarks(t) * 0.8 + (t.inMap ? 2.5 : 0) + seen(t) + (lm.where === "coast" ? t.sea * 0.4 : 0) + hash(t.c * 3 + n, t.r * 5) * 1.5;
      });
      if (!t) return;
      used[key(t.c, t.r)] = true; landmarksAt.push(t);
      var x = t.c + 0.5, z = t.r + 0.5, rot = faceRot(seaward(t) || [0, 1]);
      if (lm.kind === "windmill" || lm.kind === "obelisk") rot = (hash(t.c, t.r) - 0.5) * 0.6;
      if (!put(lm.kind, x, z, rot, 1, { r: 0.32, minH: -1, pad: lm.kind === "obelisk" || lm.kind === "windmill" || lm.kind === "watchtower" ? 0.15 : 0.36 })) return;
      var meta = LIB[lm.kind], y = ground(x, z);
      if (meta.flag) L.flags.push({ pattern: meta.flag.pattern, size: meta.flag.size, m: local(x, y, z, rot, meta.flag.at) });
      if (meta.sails) L.sails = local(x, y, z, rot, meta.sails).concat([rot]);
      if (lm.ruins) ruinsAround(t);
      if (lm.where === "coast") stampRocks(t, 2);
    });

    function local(x, y, z, rot, p) {
      var cs = Math.cos(rot), sn = Math.sin(rot);
      return [x + p[0] * cs + p[2] * sn, y + p[1], z - p[0] * sn + p[2] * cs];
    }

    // ----- Nile ruins: columns, drums and walls about the obelisk -----
    function ruinsAround(t0) {
      var kinds = ["column", "columnBroken", "ruinWall", "column", "columnBroken"];
      var n = 0;
      for (var dr = -2; dr <= 2; dr++) for (var dc = -2; dc <= 2; dc++) {
        var t = at(t0.c + dc, t0.r + dr);
        if (!t || !t.free || used[key(t.c, t.r)] || t.code === "r" || (dc === 0 && dr === 0)) continue;
        if (hash(t.c * 5, t.r * 3) > 0.4) continue;
        var x = t.c + 0.3 + hash(t.c, t.r * 9) * 0.4, z = t.r + 0.3 + hash(t.c * 9, t.r) * 0.4;
        if (put(kinds[n % kinds.length], x, z, hash(t.c, t.r) * 3, 0.9 + hash(t.r, t.c) * 0.3, { r: 0.14 })) n++;
        if (hash(t.c, t.r * 3) < 0.3 && put(kinds[(n + 2) % kinds.length], x + 0.25, z - 0.18, hash(t.r, t.c) * 3, 0.8, { r: 0.1 })) n++;
      }
    }

    // ----- villages -----
    for (var v = 0; v < P.villages; v++) village(v);
    function village(v) {
      var anchor = bestTile(function (t) { return t.free && t.code !== "r" && seen(t) > 0.35; }, function (t) {
        var room = 0;
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) { var n = at(t.c + dc, t.r + dr); if (n && n.free && n.code !== "r" && !used[key(n.c, n.r)]) room++; }
        return room * 0.55 + (t.coast ? 2 : 0) + seen(t) * 2.5 + farFromMarks(t) * 0.5 + hash(t.c * 7 + v, t.r * 11) * 1.2;
      });
      if (!anchor) return;
      landmarksAt.push(anchor);
      var size = P.villageSize[v] || 3;
      var near = tiles.filter(function (t) {
        return t.free && t.code !== "r" && !used[key(t.c, t.r)] && Math.hypot(t.c - anchor.c, t.r - anchor.r) < 2.7;
      }).sort(function (a, b) {
        return Math.hypot(a.c - anchor.c, a.r - anchor.r) + hash(a.c, a.r * 3) * 0.9 - Math.hypot(b.c - anchor.c, b.r - anchor.r) - hash(b.c, b.r * 3) * 0.9;
      }).slice(0, size);
      var homes = [];
      var face = seaward(anchor) || [0, 1];
      near.forEach(function (t, i) {
        used[key(t.c, t.r)] = true;
        var big = i === 1 && P.church && v === 0 ? P.church : null;
        var n = big ? 1 : (hash(t.c * 3, t.r * 5) < 0.55 ? 2 : 1);
        for (var k = 0; k < n; k++) {
          var kind = big || P.houses[Math.floor(hash(t.c * 7 + k, t.r * 3) * P.houses.length)];
          if (!big && P.warehouse && t.coast && k === 0) kind = P.warehouse;
          var ox = n === 1 ? 0.5 : (k ? 0.72 : 0.3), oz = n === 1 ? 0.5 : (k ? 0.7 : 0.32);
          var x = t.c + ox + (hash(t.c + k, t.r) - 0.5) * 0.12, z = t.r + oz + (hash(t.c, t.r + k) - 0.5) * 0.12;
          // Houses huddle towards the village's middle and face it, roughly square to each other.
          var ax = anchor.c + 0.5, az = anchor.r + 0.5;
          var toMid = Math.atan2(ax - x, az - z);
          var rot = Math.round(toMid / (Math.PI / 2)) * Math.PI / 2 + (hash(t.c + k, t.r * 2) - 0.5) * 0.3;
          if (Math.hypot(ax - x, az - z) < 0.3) rot = faceRot(face);
          var s = big ? 1.1 : 1.05 + hash(t.r + k, t.c) * 0.2;
          var px0 = x + (ax - x) * 0.3, pz0 = z + (az - z) * 0.3;
          if (put(kind, px0, pz0, rot, s, { r: big ? 0.3 : 0.16, pad: big ? 0.28 : 0.14 })) { x = px0; z = pz0; }
          else if (!put(kind, x, z, rot, s, { r: big ? 0.3 : 0.16, pad: big ? 0.28 : 0.14 })) continue;
          homes.push({ x: x, z: z });
          var meta = LIB[kind], y = ground(x, z);
          if (meta.chimney && hash(t.c * 13 + k, t.r) < P.smoke) L.chimneys.push(local(x, y, z, rot, meta.chimney.map(function (q) { return q * s; })));
          // A barrel, basket or jar by the door.
          var pk = P.props[Math.floor(hash(t.c + k * 5, t.r * 7) * P.props.length)];
          var px = x + Math.cos(-rot) * 0.15 * s + Math.sin(rot) * 0.15, pz = z + Math.sin(-rot) * 0.15 * s + Math.cos(rot) * 0.15;
          put(pk, px, pz, hash(t.c, t.r * 7 + k) * 6, 1, { r: 0.04 });
        }
      });
      // Footpaths between the houses, wandering a little.
      homes.sort(function (a, b) { return Math.atan2(a.z - anchor.r - 0.5, a.x - anchor.c - 0.5) - Math.atan2(b.z - anchor.r - 0.5, b.x - anchor.c - 0.5); });
      for (var h = 0; h + 1 < homes.length; h++) wander(homes[h], homes[h + 1], P.paths ? 0.075 : 0.045, h);
      // A dock where the village meets open water, with boats.
      var dt = null;
      near.concat([anchor]).forEach(function (t) { if (!dt && t.coast && seaward(t)) dt = t; });
      if (dt) dock(dt, homes[0]);
    }

    function wander(a, b, w, salt) {
      var n = 4, px = a.x, pz = a.z, dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
      if (len > 2.6) return;
      for (var i = 1; i <= n; i++) {
        var f = i / n, side = i < n ? (smooth(a.x * 3 + i, a.z * 3 + salt) - 0.5) * 0.35 : 0;
        var x = a.x + dx * f - dz / len * side, z = a.z + dz * f + dx / len * side;
        L.paths.push([px, pz, x, z, w]);
        px = x; pz = z;
      }
    }

    function dock(t, home) {
      var d = seaward(t), rot = faceRot(d);
      var x0 = t.c + 0.5 + d[0] * 0.3, z0 = t.r + 0.5 + d[1] * 0.3;
      var len = 0.8, ex = x0 + d[0] * len, ez = z0 + d[1] * len;
      var et = tileOf(ex, ez);
      if (!et || !et.open || ground(ex, ez) > -0.12) return;
      (L.items[P.dock] = L.items[P.dock] || []).push({ x: x0, y: 0, z: z0, rot: rot, s: 1, tile: null });
      spots.push({ x: (x0 + ex) / 2, z: (z0 + ez) / 2, r: 0.3 });
      if (home) L.paths.push([home.x, home.z, x0, z0, 0.04]);
      put(P.props[0], x0 + d[0] * 0.5 + d[1] * 0.06, z0 + d[1] * 0.5 + d[0] * 0.06, 0.3, 1, { water: true, y: 0.077 });
      put(P.props[1], x0 + d[0] * 0.62 - d[1] * 0.05, z0 + d[1] * 0.62 - d[0] * 0.05, 1.3, 1, { water: true, y: 0.077 });
      // Moored alongside, and another lying off.
      boat(ex - d[0] * 0.18 + d[1] * 0.19, ez - d[1] * 0.18 + d[0] * 0.19, rot);
      boat(ex + d[0] * 0.7 - d[1] * 0.5, ez + d[1] * 0.7 + d[0] * 0.5, rot + 0.9);
    }

    function boat(x, z, yaw) {
      var t = tileOf(x, z);
      if (!t || !t.open) return false;
      var fx = Math.sin(yaw) * 0.16, fz = Math.cos(yaw) * 0.16;
      if (ground(x + fx, z + fz) > -0.1 || ground(x - fx, z - fz) > -0.1 || ground(x, z) > -0.12) return false;
      if (!clear(x, z, 0.16)) return false;
      spots.push({ x: x, z: z, r: 0.16 });
      L.boats.push({ kind: P.boats[L.boats.length % P.boats.length], x: x, z: z, yaw: yaw, phase: hash(x * 10, z * 10) * 6.3 });
      return true;
    }
    // A few more boats lying at anchor in open water off the coast.
    var anchorages = tiles.filter(function (t) { return t.open && seen(t) > 0.3 && t.sea === 9; })
      .filter(function (t) { return K.nearest(map, t.c + 0.5, t.r + 0.5, 2, EE.map.isLand) < 1.6; })
      .sort(function (a, b) { return hash(a.c * 3, a.r) - hash(b.c * 3, b.r); });
    for (var bi = 0, nb = 0; bi < anchorages.length && nb < 3; bi++) {
      var at0 = anchorages[bi];
      if (boat(at0.c + 0.5, at0.r + 0.5, hash(at0.c, at0.r) * 6.3)) nb++;
    }

    // ----- rocks: clusters on rock tiles, along shores, and in the shallows -----
    function stampRocks(t, n) {
      // Rocks standing off a coastal tile, with foam round them.
      DIRS.forEach(function (d, i) {
        if (i >= n) return;
        var w = at(t.c + d[0], t.r + d[1]);
        if (!w || !w.open) return;
        for (var k = 0; k < 2; k++) {
          var x = w.c + 0.5 - d[0] * 0.25 + (hash(w.c + k, w.r) - 0.5) * 0.6 * Math.abs(d[1]) + (hash(w.c, w.r + k) - 0.5) * 0.15;
          var z = w.r + 0.5 - d[1] * 0.25 + (hash(w.c, w.r * 3 + k) - 0.5) * 0.6 * Math.abs(d[0]) + (hash(w.c + k, w.r * 5) - 0.5) * 0.15;
          var g = ground(x, z), s = 0.8 + hash(x * 7, z * 7) * 0.7;
          if (g > -0.02 || g < -0.45 || !clear(x, z, 0.09)) continue;
          spots.push({ x: x, z: z, r: 0.09 });
          (L.items[P.rocks[k % P.rocks.length]] = L.items[P.rocks[k % P.rocks.length]] || []).push({ x: x, y: Math.max(g + 0.02, -0.05 * s), z: z, rot: hash(x, z) * 6.3, s: s, tile: null, wet: true });
          L.stamps.push({ x: x, z: z, r: 0.1 * s });
        }
      });
    }
    tiles.forEach(function (t) {
      if (seen(t) <= 0) return;
      if (t.code === "r" && t.free && !used[key(t.c, t.r)]) {
        for (var k = 0; k < 3; k++) {
          if (hash(t.c * 11 + k, t.r) > 0.7) continue;
          put(P.rocks[k % 2], t.c + 0.2 + hash(t.c + k, t.r * 2) * 0.6, t.r + 0.2 + hash(t.c * 2, t.r + k) * 0.6, hash(t.c, t.r + k) * 6, 0.8 + hash(t.r, t.c + k) * 0.9, { r: 0.1, minH: -1 });
        }
      }
      // Shore rocks and pebbles where free land meets the water.
      if ((t.free || t.build) && t.sea > 0 && !used[key(t.c, t.r)] && hash(t.c * 3, t.r * 17) < (t.build ? P.shoreRocks : 0.45)) {
        DIRS.forEach(function (d) {
          if (land(t.c + d[0], t.r + d[1])) return;
          for (var s = 0.3; s <= 0.62; s += 0.04) { // walk towards the water until the shore
            var x = t.c + 0.5 + d[0] * s + d[1] * (hash(t.c, t.r * 5) - 0.5) * 0.6, z = t.r + 0.5 + d[1] * s + d[0] * (hash(t.c * 5, t.r) - 0.5) * 0.6;
            var g = ground(x, z);
            if (g < 0.05) {
              if (clear(x, z, 0.08)) {
                spots.push({ x: x, z: z, r: 0.08 });
                (L.items[P.rocks[0]] = L.items[P.rocks[0]] || []).push({ x: x, y: g, z: z, rot: hash(x, z) * 6, s: 0.6 + hash(z, x) * 0.6, tile: t.build ? key(t.c, t.r) : null });
                if (g < 0.0) L.stamps.push({ x: x, z: z, r: 0.07 });
                put("pebbles", x - d[0] * 0.12 + d[1] * 0.1, z - d[1] * 0.12 + d[0] * 0.1, hash(x, z) * 6, 1, { minH: -0.02 });
              }
              break;
            }
          }
        });
      }
      // Submerged rocks, seen through the clear shallows.
      if (t.open && hash(t.c * 19, t.r * 7) < 0.22) {
        var x = t.c + 0.2 + hash(t.c, t.r * 13) * 0.6, z = t.r + 0.2 + hash(t.c * 13, t.r) * 0.6, g = ground(x, z);
        if (g > -0.42 && g < -0.12 && clear(x, z, 0.1)) {
          spots.push({ x: x, z: z, r: 0.1 });
          (L.items[P.rocks[1]] = L.items[P.rocks[1]] || []).push({ x: x, y: g - 0.02, z: z, rot: hash(x, z) * 6, s: 1 + hash(z, x), tile: null, wet: true });
        }
      }
    });

    // ----- trees in groves, and the undergrowth -----
    tiles.forEach(function (t) {
      if (!t.land || seen(t) <= 0 || used[key(t.c, t.r)]) return;
      var tries = t.free ? Math.round(6 * dens) + 1 : 0;
      for (var k = 0; k < tries; k++) {
        var x = t.c + 0.1 + hash(t.c * 7 + k, t.r * 3 + 1) * 0.8, z = t.r + 0.1 + hash(t.c * 3 + 2, t.r * 7 + k) * 0.8;
        // Groves: dense where the noise is high, a lone tree now and then elsewhere.
        var gv = smooth(x * P.groveScale + 31, z * P.groveScale + 17);
        var grove = gv > 0.52 ? Math.min(1, (gv - 0.52) * 6) : 0.015;
        if (hash(x * 13, z * 17) > grove * P.treeDensity * (t.code === "r" ? 0.3 : t.code === "s" ? 0.7 : 1)) continue;
        var h2 = ground(x, z);
        var cx = { n: smooth(x * 0.5 + 3, z * 0.5 + 8), n2: smooth(x * 0.9 + 21, z * 0.9 + 4), h2: h2, coastNear: K.nearest(map, x, z, 2, function (q) { return !EE.map.isLand(q); }) };
        var kind = P.tree(x, z, cx);
        put(kind, x, z, hash(x, z) * 6.3, 0.95 + hash(z * 3, x) * 0.5, { r: 0.08, minH: 0.06 });
        // Shrubs gather at the edge of a grove.
        if (hash(x * 5, z * 3) < 0.45) put(P.shrub2 && hash(x, z * 9) < 0.4 ? P.shrub2 : P.shrub, x + 0.13, z + 0.07, hash(z, x) * 6, 0.9 + hash(x, z * 2) * 0.5, { r: 0.05 });
      }
      // Grass tufts and flowers, on buildable tiles too (they go when a battery is built).
      var tufts = Math.round(6 * dens);
      for (var q = 0; q < tufts; q++) {
        var tx = t.c + 0.06 + hash(t.c * 5 + q, t.r * 9) * 0.88, tz = t.r + 0.06 + hash(t.c * 9, t.r * 5 + q) * 0.88;
        // Patches: grass and flowers gather where the meadow noise is high.
        var meadow = smooth(tx * 1.1 + 50, tz * 1.1 + 9);
        if (meadow < 0.5 || hash(tx * 3, tz * 11) > (meadow - 0.5) * 3) continue;
        if (t.build && Math.abs(tx - t.c - 0.5) < 0.24 && Math.abs(tz - t.r - 0.5) < 0.24) continue; // the battery's own spot stays clear
        var fk = hash(tx * 7, tz * 3) < P.flowerChance * 2 * meadow ? P.flower : P.tuft;
        if (t.code === "r" && hash(tx, tz) > 0.3) continue;
        put(fk, tx, tz, hash(tx, tz * 3) * 6.3, 1.2 + hash(tz, tx) * 0.6, { onBuild: true, minH: 0.06 });
      }
      if (t.free && t.code !== "r" && smooth(t.c * 0.7 + 5, t.r * 0.7 + 3) > 0.55 && hash(t.c * 23, t.r * 29) < 0.5 * dens) {
        put(P.shrub, t.c + 0.5 + (hash(t.c, t.r * 31) - 0.5) * 0.7, t.r + 0.5 + (hash(t.c * 31, t.r) - 0.5) * 0.7, hash(t.c, t.r) * 6, 0.9, { r: 0.05 });
      }
    });

    // ----- gulls circling about the coasts -----
    var flocks = map.id === "copenhagen" ? 4 : 3;
    for (var f = 0; f < flocks; f++) {
      var ft = bestTile(function (t) { return t.coast && seen(t) > 0.2; }, function (t) { return hash(t.c * 37 + f, t.r * 41) + (t.inMap ? 0 : 0.4); });
      if (!ft) break;
      used[key(ft.c, ft.r)] = used[key(ft.c, ft.r)] || false;
      var cxs = ft.c + 0.5, czs = ft.r + 0.5, n = 2 + Math.floor(hash(f, 9) * (map.id === "copenhagen" ? 4 : 3));
      for (var g = 0; g < n; g++) {
        L.birds.push({ cx: cxs + (hash(g, f) - 0.5), cz: czs + (hash(f, g) - 0.5), rad: 0.8 + hash(g * 3, f) * 1.4, y: 1.1 + hash(g, f * 5) * 0.8,
          speed: (0.55 + hash(f * 7, g) * 0.35) * (hash(g, 3) < 0.5 ? 1 : -1), phase: hash(g * 11, f * 13) * 6.3, flap: 7 + hash(g, f * 17) * 3 });
      }
      // Next flock elsewhere.
      landmarksAt.push(ft);
    }
    return L;
  }

  // ---------- build ----------

  function blobTexture() {
    var W = 32, data = new Uint8Array(W * W * 4);
    for (var j = 0; j < W; j++) for (var i = 0; i < W; i++) {
      var dx = (i + 0.5) / W * 2 - 1, dz = (j + 0.5) / W * 2 - 1, d = Math.sqrt(dx * dx + dz * dz);
      var a = Math.max(0, 1 - d); a = a * a * (3 - 2 * a);
      var k = (j * W + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255; data[k + 3] = Math.round(a * 255);
    }
    var t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }

  function puffTexture() {
    var W = 32, data = new Uint8Array(W * W * 4);
    for (var j = 0; j < W; j++) for (var i = 0; i < W; i++) {
      var dx = (i + 0.5) / W * 2 - 1, dz = (j + 0.5) / W * 2 - 1, d = Math.sqrt(dx * dx + dz * dz);
      var a = Math.max(0, 1 - d); a = a * a;
      var k = (j * W + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255; data[k + 3] = Math.round(a * 200);
    }
    var t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }

  var tmpM = new THREE.Matrix4(), tmpM2 = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3();
  var ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

  function build(rd, L) {
    var group = new THREE.Group();
    group.name = "scenery";
    rd.groups.world.add(group);
    var U = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(rd.env.wind.x, rd.env.wind.z) } };
    var mats = { sway: material("sway", U), flag: material("flag", U, { side: THREE.DoubleSide, roughness: 0.8 }),
      plain: material("plain", U), boat: material("plain", U, { side: THREE.DoubleSide }) };
    var S2 = rd.scenery = { group: group, U: U, hide: {}, towersKey: "", boats: [], birds: null, smoke: null, textures: [] };
    var shadows = rd.quality === "high";
    var blobs = [];
    var winMats = [];
    var windowMat = new THREE.MeshBasicMaterial({ color: 0x3a3a40 });
    rd.windowMat = windowMat;

    Object.keys(L.items).forEach(function (kind) {
      var meta = LIB[kind], list = L.items[kind];
      if (!meta || !list.length) return;
      var mat = mats[meta.mode] || mats.plain;
      var mesh = new THREE.InstancedMesh(meta.geo(), mat, list.length);
      mesh.frustumCulled = false;
      mesh.castShadow = shadows && meta.cast !== false;
      mesh.receiveShadow = true;
      var winList = [];
      list.forEach(function (it, i) {
        var m = M(it.x, it.y - 0.005, it.z, 0, it.rot, 0, it.s, it.s, it.s);
        mesh.setMatrixAt(i, m);
        if (it.tile) (S2.hide[it.tile] = S2.hide[it.tile] || []).push({ mesh: mesh, i: i, m: m });
        if (meta.blob && !it.wet && it.y > 0.02) blobs.push({ x: it.x, y: it.y, z: it.z, r: meta.blob * it.s, tile: it.tile });
        if (meta.win) winList.push(m);
      });
      group.add(mesh);
      if (meta.win && winList.length) {
        var wg = J(meta.win.map(function (w) { return S(new THREE.PlaneGeometry(0.045, 0.045), 0xffffff, M(w[0], w[1], w[2], 0, w[3])); }));
        var wm = new THREE.InstancedMesh(wg, windowMat, winList.length);
        winList.forEach(function (m, i) { wm.setMatrixAt(i, m); });
        wm.frustumCulled = false;
        group.add(wm);
      }
    });

    // Soft contact shadows under trees, rocks and buildings.
    if (blobs.length) {
      var bt = blobTexture(); S2.textures.push(bt);
      var bg = new THREE.PlaneGeometry(1, 1); bg.rotateX(-Math.PI / 2);
      var bm = new THREE.MeshBasicMaterial({ map: bt, color: 0x1a140c, transparent: true, opacity: shadows ? 0.34 : 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      var blobMesh = new THREE.InstancedMesh(bg, bm, blobs.length);
      blobs.forEach(function (b, i) {
        var m = M(b.x, b.y + 0.004, b.z, 0, 0, 0, b.r * 2.6, 1, b.r * 2.6);
        blobMesh.setMatrixAt(i, m);
        if (b.tile) S2.hide[b.tile].push({ mesh: blobMesh, i: i, m: m });
      });
      blobMesh.frustumCulled = false;
      blobMesh.renderOrder = 1;
      group.add(blobMesh);
    }

    // Docks: their own instanced meshes (already in items), nothing more.

    // Flags.
    L.flags.forEach(function (f) {
      var F = FLAGS[f.pattern];
      var mesh = new THREE.Mesh(flag(F.w, F.h, F.at, f.size, f.size * 0.66), mats.flag);
      mesh.position.set(f.m[0], f.m[1] - f.size * 0.66, f.m[2]);
      mesh.rotation.y = Math.atan2(-rd.env.wind.z, rd.env.wind.x); // streams downwind
      mesh.castShadow = shadows;
      group.add(mesh);
    });

    // Windmill sails.
    if (L.sails) {
      var sp = [];
      for (var i = 0; i < 4; i++) {
        var a = i * Math.PI / 2;
        sp.push(S(new THREE.BoxGeometry(0.012, 0.2, 0.006), 0x5a4030, M(Math.sin(a) * 0.1, Math.cos(a) * 0.1, 0, 0, 0, -a)));
        sp.push(S(new THREE.BoxGeometry(0.05, 0.16, 0.004), 0xe8e0cc, M(Math.sin(a) * 0.11 + Math.cos(a) * 0.03, Math.cos(a) * 0.11 - Math.sin(a) * 0.03, 0.004, 0, 0, -a)));
      }
      var sails = new THREE.Mesh(J(sp), mats.boat);
      sails.position.set(L.sails[0], L.sails[1], L.sails[2]);
      sails.rotation.order = "YXZ";
      sails.rotation.y = L.sails[3];
      sails.castShadow = shadows;
      group.add(sails);
      S2.sails = sails;
    }

    // Boats: one instanced mesh per kind, moved every frame.
    var byKind = {};
    L.boats.forEach(function (b) { (byKind[b.kind] = byKind[b.kind] || []).push(b); });
    Object.keys(byKind).forEach(function (kind) {
      var list = byKind[kind];
      var mesh = new THREE.InstancedMesh(LIB[kind].geo(), mats.boat, list.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = shadows; mesh.receiveShadow = true;
      group.add(mesh);
      S2.boats.push({ mesh: mesh, list: list });
    });

    // Gulls: a body and two wings each, as three instanced meshes.
    if (L.birds.length) {
      var gm = new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.8, side: THREE.DoubleSide, flatShading: true });
      var body = new THREE.InstancedMesh(J([S(new THREE.ConeGeometry(0.012, 0.07, 4), 0xffffff, M(0, 0, 0, 0, 0, -Math.PI / 2)), S(new THREE.ConeGeometry(0.008, 0.02, 3), 0xe8a040, M(0.043, 0, 0, 0, 0, -Math.PI / 2))]), gm, L.birds.length);
      var wingGeo = function (s) {
        var g = J([tri([0.02, 0, 0], [-0.025, 0, 0], [0.0, 0, 0.06 * s], 0xf4f2ee), tri([0.0, 0, 0.06 * s], [-0.025, 0, 0], [-0.02, 0, 0.1 * s], 0x6a6e74)]);
        return g;
      };
      var wl = new THREE.InstancedMesh(wingGeo(1), gm, L.birds.length), wr = new THREE.InstancedMesh(wingGeo(-1), gm, L.birds.length);
      [body, wl, wr].forEach(function (m) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = shadows; group.add(m); });
      S2.birds = { list: L.birds, body: body, wl: wl, wr: wr };
    }

    // Chimney smoke: a handful of soft puffs per chimney.
    if (L.chimneys.length) {
      var PER = 6, n = L.chimneys.length * PER;
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
      var pt = puffTexture(); S2.textures.push(pt);
      var sm = new THREE.ShaderMaterial({
        uniforms: { uTex: { value: pt }, uColor: { value: new THREE.Color(0xdedad2) }, uScale: { value: 500 } },
        vertexShader: "attribute float aSize; attribute float aAlpha; varying float vA; uniform float uScale;\n" +
          "void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uScale / -mv.z; vA = aAlpha; }",
        fragmentShader: "uniform sampler2D uTex; uniform vec3 uColor; varying float vA;\n" +
          "void main() { float a = texture2D(uTex, gl_PointCoord).a * vA; if (a < 0.004) discard; gl_FragColor = vec4(uColor, a); }",
        transparent: true, depthWrite: false
      });
      var pts = new THREE.Points(geo, sm);
      pts.frustumCulled = false;
      pts.renderOrder = 3;
      group.add(pts);
      S2.smoke = { points: pts, mat: sm, list: L.chimneys, per: PER };
    }

    // The lighthouse lamp and its beam (after dark and in mist).
    if (L.lamp) {
      var lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffd27a, emissiveIntensity: 0.3, roughness: 0.3 });
      var lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), lampMat);
      lamp.position.set(L.lamp.x, L.lamp.y, L.lamp.z);
      group.add(lamp);
      var bgeo = new THREE.ConeGeometry(0.5, 5, 16, 1, true);
      bgeo.translate(0, -2.5, 0); bgeo.rotateZ(Math.PI / 2);
      var bp = bgeo.attributes.position, bc = new Float32Array(bp.count * 3);
      for (var v = 0; v < bp.count; v++) { var fade = Math.max(0, 1 - bp.getX(v) / 5); bc[v * 3] = bc[v * 3 + 1] = bc[v * 3 + 2] = fade * fade; }
      bgeo.setAttribute("color", new THREE.BufferAttribute(bc, 3));
      var beamMat = new THREE.MeshBasicMaterial({ color: 0xffe8b0, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
      var beam = new THREE.Mesh(bgeo, beamMat);
      beam.position.copy(lamp.position);
      beam.visible = false;
      group.add(beam);
      rd.lighthouse = { lamp: lampMat, beam: beam, beamMat: beamMat };
    }
  }

  // ---------- update ----------

  function update(rd, state, dt, time) {
    var S2 = rd.scenery, env = rd.env;
    if (!S2 || !env) return;
    S2.U.uTime.value = time;

    // Hide grass and flowers on tiles where a battery now stands.
    var towers = (state && state.towers) || [], keyNow = towers.map(function (t) { return Math.floor(t.x) + "," + Math.floor(t.y); }).sort().join(";");
    if (keyNow !== S2.towersKey) {
      S2.towersKey = keyNow;
      var taken = {};
      towers.forEach(function (t) { taken[Math.floor(t.x) + "," + Math.floor(t.y)] = true; });
      var touched = [];
      Object.keys(S2.hide).forEach(function (k) {
        S2.hide[k].forEach(function (h) { h.mesh.setMatrixAt(h.i, taken[k] ? ZERO : h.m); if (touched.indexOf(h.mesh) < 0) touched.push(h.mesh); });
      });
      touched.forEach(function (m) { m.instanceMatrix.needsUpdate = true; });
    }

    // Boats ride the swell and rock gently at their moorings.
    S2.boats.forEach(function (B) {
      B.list.forEach(function (b, i) {
        var y = EE.world3d.seaHeight(b.x, b.z, time);
        tmpE.set(Math.sin(time * 0.9 + b.phase) * 0.05, b.yaw + Math.sin(time * 0.23 + b.phase) * 0.08, Math.sin(time * 1.3 + b.phase * 2) * 0.09, "YXZ");
        tmpM.compose(tmpP.set(b.x, y - 0.005, b.z), tmpQ.setFromEuler(tmpE), tmpS.set(1.35, 1.35, 1.35));
        B.mesh.setMatrixAt(i, tmpM);
      });
      B.mesh.instanceMatrix.needsUpdate = true;
    });

    // Gulls wheel round their coasts, flapping, then gliding a while.
    var G = S2.birds;
    if (G) {
      G.list.forEach(function (b, i) {
        var a = b.phase + time * b.speed / b.rad;
        var x = b.cx + Math.cos(a) * b.rad, z = b.cz + Math.sin(a) * b.rad * 0.75, y = b.y + Math.sin(time * 0.5 + b.phase) * 0.12;
        var heading = Math.atan2(Math.cos(a) * b.rad * 0.75 * Math.sign(b.speed), -Math.sin(a) * b.rad * Math.sign(b.speed));
        var glide = Math.sin(time * 0.4 + b.phase * 3) > 0.3;
        var flap = glide ? 0.12 : Math.sin(time * b.flap + b.phase) * 0.55;
        tmpE.set(0, -heading, -0.35 * Math.sign(b.speed), "YXZ");
        tmpM.compose(tmpP.set(x, y, z), tmpQ.setFromEuler(tmpE), tmpS.set(1, 1, 1));
        G.body.setMatrixAt(i, tmpM);
        G.wl.setMatrixAt(i, tmpM2.multiplyMatrices(tmpM, new THREE.Matrix4().makeRotationX(-flap)));
        G.wr.setMatrixAt(i, tmpM2.multiplyMatrices(tmpM, new THREE.Matrix4().makeRotationX(flap)));
      });
      G.body.instanceMatrix.needsUpdate = G.wl.instanceMatrix.needsUpdate = G.wr.instanceMatrix.needsUpdate = true;
    }

    // Chimney smoke drifts downwind, growing and fading.
    var SM = S2.smoke;
    if (SM) {
      var pos = SM.points.geometry.attributes.position, sz = SM.points.geometry.attributes.aSize, al = SM.points.geometry.attributes.aAlpha;
      var life = 4.5, w = env.wind;
      SM.list.forEach(function (c, ci) {
        for (var k = 0; k < SM.per; k++) {
          var idx = ci * SM.per + k, age = ((time / life + k / SM.per + ci * 0.137) % 1);
          pos.setXYZ(idx, c[0] + w.x * age * 1.1 + Math.sin(age * 6 + ci) * 0.02, c[1] + age * 0.5, c[2] + w.z * age * 1.1);
          sz.setX(idx, 0.06 + age * 0.22);
          al.setX(idx, Math.sin(Math.PI * Math.min(1, age * 1.4)) * 0.45 * (1 - age));
        }
      });
      pos.needsUpdate = sz.needsUpdate = al.needsUpdate = true;
      SM.mat.uniforms.uScale.value = (rd.height || 600) * (rd.pixelRatio || 1) * 0.5 / Math.tan(rd.camera.fov * Math.PI / 360);
      SM.mat.uniforms.uColor.value.copy(env.smoke).lerp(env.look.sky, 0.2);
    }

    if (S2.sails) S2.sails.rotation.z = time * (0.6 + Math.hypot(env.wind.x, env.wind.z) * 0.6);

    if (rd.windowMat) rd.windowMat.color.setRGB(0.23 + env.night * 0.77, 0.23 + env.night * 0.6, 0.25 + env.night * 0.2);
    var lh = rd.lighthouse;
    if (lh) {
      var glow = Math.max(env.night, env.mist * 0.45);
      lh.lamp.emissiveIntensity = 0.3 + glow * 2.5;
      lh.beam.visible = glow > 0.05;
      lh.beamMat.opacity = glow * 0.22;
      lh.beam.rotation.y = time * 0.6;
    }
  }

  // Textures are not reached by render3d.dispose's traversal (they sit in
  // uniforms), so they are freed here when the next battle is built.
  var oldTextures = [];
  function freeOld() { oldTextures.forEach(function (t) { t.dispose(); }); oldTextures = []; }

  var api = {
    plan: function (rd) { freeOld(); return plan(rd); },
    build: function (rd, L) { build(rd, L); oldTextures = rd.scenery.textures.slice(); },
    update: update, LIB: LIB, PLANS: PLANS
  };
  (window.EE = window.EE || {}).scenery3d = api;
})();
