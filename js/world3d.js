// world3d.js: the battle's world in 3D: sea, coast, scenery, and each
// battle's light and weather. Built once per map from the tile grid.
//   Sea: one plane whose waves move in the vertex shader (the same sum of
//     sines as seaHeight(), so ships ride the water they are drawn on), with
//     shallows, the channel, crest highlights and shore foam drawn from a
//     small "field" texture made from the map (distance to land, channel).
//   Land: one height-field mesh: flat tile tops at HEIGHT (towers and picking
//     rely on them), sloping beaches, steep rock cliffs, grassy banks, dunes,
//     and the coast carried on past the map edge. Heights are read through a
//     small noise "warp" so coastlines wander off the tile grid; the sea's
//     field texture uses the same warp, so foam and shallows follow them.
//     Scenery (js/scenery3d.js) is planned before the land, so its paths can
//     be painted into the ground and its rocks stamped into the sea's foam.
//   Light: keyframes per battle, eased by how far the battle has gone: the
//     Nile turns from afternoon to sunset to night, Copenhagen's mist thins,
//     Trafalgar stays bright with a big swell.
// Other parts read rd.env: { night 0..1, mist 0..1, wind {x, z}, smoke Color }.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  // Height of each land tile's top above the sea (world units = tiles).
  var HEIGHT = { s: 0.16, g: 0.3, r: 0.48 };
  var SEA_PAD = 14;  // sea stretches this many tiles beyond the map
  var LAND_PAD = 8;  // the coast is carried this far past the map edge
  var FLOOR = -0.2;  // sea bed beside the shore
  var SLOPE = { s: 2.0, g: 2.6, r: 8.0 }; // how steeply each land type meets lower ground

  // Light, water and weather for each battle, as keyframes over the battle's
  // progress (0 at the first wave, 1 at the last). fogN/fogF are multiples of
  // the camera's starting distance, so the look holds at any window size.
  var LIGHTING = {
    nile: [
      { at: 0, refl: 0.03, sky: 0xf0c48e, sun: 0xffdcaa, sunI: 2.5, sunDir: [-0.7, 0.62, 0.35], amb: 0xffe4c6, ground: 0x6a5434, ambI: 0.85,
        shallow: 0x56c6b2, deep: 0x2a80a4, channel: 0x1c5078, foam: 0xfff6e4, fogN: 1.4, fogF: 3.2, night: 0, mist: 0 },
      { at: 0.45, refl: 0.09, sky: 0xe98a4c, sun: 0xffa060, sunI: 2.2, sunDir: [-0.9, 0.3, 0.3], amb: 0xf2c4a4, ground: 0x6a4a34, ambI: 0.7,
        shallow: 0x7ab8c0, deep: 0x3a78a6, channel: 0x1a3a62, foam: 0xffe2c4, fogN: 1.3, fogF: 3.0, night: 0, mist: 0 },
      { at: 0.75, refl: 0.08, sky: 0x8a4a5a, sun: 0xff7050, sunI: 1.4, sunDir: [-0.95, 0.14, 0.3], amb: 0xb094b0, ground: 0x4a3a44, ambI: 0.85,
        shallow: 0x5a88a8, deep: 0x2c5480, channel: 0x22446e, foam: 0xe8c8c8, fogN: 1.2, fogF: 2.8, night: 0.45, mist: 0 },
      { at: 1, refl: 0.05, sky: 0x1a2848, sun: 0xb8c8ff, sunI: 1.35, sunDir: [0.5, 0.75, -0.4], amb: 0x7a8ac4, ground: 0x2a3044, ambI: 0.88,
        shallow: 0x2c5670, deep: 0x163252, channel: 0x10284a, foam: 0xa8b8d0, fogN: 1.2, fogF: 2.8, night: 1, mist: 0 }
    ],
    copenhagen: [
      { at: 0, refl: 0.06, sky: 0xa7b1ba, sun: 0xdfe8f0, sunI: 1.2, sunDir: [0.4, 0.8, 0.5], amb: 0xc8d2dc, ground: 0x505a5a, ambI: 1.0,
        shallow: 0x7a9e9a, deep: 0x46687a, channel: 0x355467, foam: 0xf0f4f4, fogN: 0.85, fogF: 2.4, night: 0, mist: 0.7 },
      { at: 1, refl: 0.05, sky: 0xbac7d2, sun: 0xf2f5f8, sunI: 2.0, sunDir: [0.45, 0.85, 0.45], amb: 0xd2dce6, ground: 0x505a5a, ambI: 0.85,
        shallow: 0x74a6a2, deep: 0x3e6a80, channel: 0x2e5168, foam: 0xf4f8f8, fogN: 1.3, fogF: 3.0, night: 0, mist: 0.2 }
    ],
    trafalgar: [
      { at: 0, refl: 0.02, sky: 0x8fc3ec, sun: 0xfffaf0, sunI: 3.0, sunDir: [0.5, 0.95, 0.45], amb: 0xdfefff, ground: 0x5a5a40, ambI: 0.75,
        shallow: 0x44c4c6, deep: 0x0f4590, channel: 0x2a7cc0, foam: 0xffffff, fogN: 1.6, fogF: 3.6, night: 0, mist: 0 }
    ]
  };

  // Sea state per battle: wave height, wave length (higher k = shorter waves),
  // speed, and the wind smoke drifts on (tiles per second).
  var SEA = {
    nile: { amp: 0.035, k: 1.0, speed: 1.0, crestFoam: 0.0, glint: 0.4, wind: [0.35, -0.12] },
    copenhagen: { amp: 0.028, k: 1.1, speed: 0.8, crestFoam: 0.0, glint: 0.25, wind: [0.22, 0.1] },
    trafalgar: { amp: 0.1, k: 0.62, speed: 0.9, crestFoam: 0.45, glint: 0.8, wind: [0.75, 0.3] }
  };

  // Ground colours per battle: golden sand and dry scrub at the Nile, cool
  // grey sand, dark soil and green turf at Copenhagen, golden cliffs and
  // olive-green Andalusian hillsides at Trafalgar. "scrub" lets bare sand show
  // through the grass tiles (the Nile should not look lush).
  var PALETTE = {
    nile: { sand: 0xebcb8c, sand2: 0xd9ad6c, wet: 0xb48e5c, grass: 0xa7a35a, grass2: 0x8e9a4e, soil: 0xc49a62,
      rock: 0xcfa36a, cliff: 0xb98a58, crag: 0xa47a4e, bed: 0xd8c08a, path: 0xf2deb0, scrub: 0.55, strata: 1 },
    copenhagen: { sand: 0xc9b892, sand2: 0xa99c7c, wet: 0x7a705e, grass: 0x5e8846, grass2: 0x779750, soil: 0x6e5c44,
      rock: 0x878b8c, cliff: 0x6f6e6a, crag: 0x5f6164, bed: 0x9ea48c, path: 0xa89878, scrub: 0, strata: 0 },
    trafalgar: { sand: 0xeed49c, sand2: 0xe2c07e, wet: 0xc2a06c, grass: 0x8ea452, grass2: 0xb5ae60, soil: 0xa67c50,
      rock: 0xcc9a5e, cliff: 0xbb844e, crag: 0xa06e42, bed: 0xe8d8a8, path: 0xf4e6c4, scrub: 0.15, strata: 1 }
  };

  // ---------- waves (JS twin of the GLSL in the sea shader) ----------

  var WAVES = [ // direction x, direction z, angular speed, share of height
    [0.85, 0.3, 1.25, 0.5],
    [-0.35, 1.25, 0.95, 0.35],
    [1.9, -1.4, 2.1, 0.15]
  ];
  var cur = { amp: SEA.nile.amp, k: 1, speed: 1, field: null }; // the live battle's sea

  function rawWave(x, z, time) {
    var h = 0;
    for (var i = 0; i < 3; i++) {
      var w = WAVES[i];
      h += w[3] * Math.sin((w[0] * x + w[1] * z) * cur.k + w[2] * time * cur.speed);
    }
    return h;
  }

  // Waves die down near the shore so the water doesn't climb the beaches.
  function shoreDamp(x, z) {
    var f = cur.field;
    if (!f) return 1;
    var u = (x - f.x0) * f.res - 0.5, v = (z - f.z0) * f.res - 0.5;
    var i = Math.max(0, Math.min(f.w - 2, Math.floor(u))), j = Math.max(0, Math.min(f.h - 2, Math.floor(v)));
    var fu = Math.max(0, Math.min(1, u - i)), fv = Math.max(0, Math.min(1, v - j));
    var d = f.data, w = f.w;
    var a = d[(j * w + i) * 4], b = d[(j * w + i + 1) * 4], c = d[((j + 1) * w + i) * 4], e = d[((j + 1) * w + i + 1) * 4];
    var land = ((a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + e * fu) * fv) / 255 * 3;
    return dampFor(land);
  }
  function dampFor(land) { var t = Math.max(0, Math.min(1, land / 1.4)); return 0.3 + 0.7 * t * t * (3 - 2 * t); }

  // Sea height at a point, for bobbing ships and effects on the water.
  function seaHeight(x, z, time) {
    return rawWave(x, z, time) * cur.amp * shoreDamp(x, z);
  }

  // ---------- map helpers ----------

  function heightOfCode(code) { return HEIGHT[code] || 0; }

  function heightAt(rd, c, r) {
    return heightOfCode(EE.map.tileAt(rd.map, c, r));
  }

  // Heights to try when picking a tile, highest first, ending with the sea.
  function pickHeights() { return [HEIGHT.r, HEIGHT.g, HEIGHT.s, 0]; }

  // Tile code, carrying the map's edge outwards so the coast continues.
  function codeAt(map, c, r) {
    var cc = Math.max(0, Math.min(map.cols - 1, c)), rr = Math.max(0, Math.min(map.rows - 1, r));
    return EE.map.tileAt(map, cc, rr);
  }

  function hash(a, b) {
    var h = (a * 374761393 + b * 668265263) | 0;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function smooth(x, z) { // cheap value noise in tiles
    var i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
    var a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  }

  // Distance from a point to tile (c, r)'s square.
  function rectDist(x, z, c, r) {
    var dx = Math.max(c - x, 0, x - (c + 1)), dz = Math.max(r - z, 0, z - (r + 1));
    return Math.sqrt(dx * dx + dz * dz);
  }

  // Distance to the nearest tile matching test(code), searched within `reach` tiles.
  function nearest(map, x, z, reach, test) {
    var c0 = Math.floor(x), r0 = Math.floor(z), best = reach;
    for (var r = r0 - reach; r <= r0 + reach; r++) for (var c = c0 - reach; c <= c0 + reach; c++) {
      if (!test(codeAt(map, c, r))) continue;
      var d = rectDist(x, z, c, r);
      if (d < best) best = d;
    }
    return best;
  }

  // ---------- coast shape ----------
  // The tile grid stays the game's truth; only the drawing of the coast is
  // loosened. Every ground height is read at a "warped" point, nudged by
  // smooth noise, so shorelines, beach widths and the edges between sand,
  // grass and rock wander instead of following tile edges. The nudge is small
  // beside the channel (ships keep a clear lane) and never moves a tile's
  // middle off its own flat top (batteries stand there).
  var shape = null;

  function prepShape(map) {
    var pad = LAND_PAD + 3, w = map.cols + pad * 2, h = map.rows + pad * 2;
    var near = new Float32Array(w * h);
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var tc = c - pad, tr = r - pad, v = 0;
      for (var dr = -1; dr <= 1 && !v; dr++) for (var dc = -1; dc <= 1; dc++) if (codeAt(map, tc + dc, tr + dr) === "C") { v = 1; break; }
      near[r * w + c] = v;
    }
    shape = { map: map, pad: pad, w: w, h: h, near: near };
  }

  // 1 on and beside the channel, easing to 0 a tile away (bilinear between tile middles).
  function channelNear(x, z) {
    var S = shape, u = x - 0.5 + S.pad, v = z - 0.5 + S.pad;
    var i = Math.max(0, Math.min(S.w - 2, Math.floor(u))), j = Math.max(0, Math.min(S.h - 2, Math.floor(v)));
    var fu = Math.max(0, Math.min(1, u - i)), fv = Math.max(0, Math.min(1, v - j)), n = S.near, w = S.w;
    return (n[j * w + i] * (1 - fu) + n[j * w + i + 1] * fu) * (1 - fv) + (n[(j + 1) * w + i] * (1 - fu) + n[(j + 1) * w + i + 1] * fu) * fv;
  }

  var WP = { x: 0, z: 0 };
  function warp(x, z) {
    var a = 0.3 - 0.12 * channelNear(x, z);
    WP.x = x + ((smooth(x * 1.3 + 3.7, z * 1.3 + 1.3) - 0.5) * 1.4 + (smooth(x * 3.1 + 8.1, z * 3.1 + 2.2) - 0.5) * 0.8) * a;
    WP.z = z + ((smooth(x * 1.3 + 11.9, z * 1.3 + 7.4) - 0.5) * 1.4 + (smooth(x * 3.1 + 4.6, z * 3.1 + 9.8) - 0.5) * 0.8) * a;
    return WP;
  }

  // How far a point lies past the map's edge (0 inside).
  function outside(map, x, z) { return Math.max(0, -x, -z, x - map.cols, z - map.rows); }

  // Level pads for buildings on rough ground (set by scenery3d while it plans;
  // only ever on tiles nobody can build on).
  var pads = [];
  function addPad(x, z, r, h) { pads.push({ x: x, z: z, r: r, h: h }); }

  // Height of the drawn ground (land, beach or sea bed) at any point.
  function groundAt(x, z) {
    var map = shape.map, p = warp(x, z);
    var h = landHeight(map, p.x, p.z);
    for (var i = 0; i < pads.length; i++) {
      var pd = pads[i], d = Math.sqrt((x - pd.x) * (x - pd.x) + (z - pd.z) * (z - pd.z));
      if (d < pd.r + 0.14) { var t = Math.min(1, (pd.r + 0.14 - d) / 0.14); h += (pd.h - h) * t * t * (3 - 2 * t); }
    }
    var out = outside(map, x, z);
    // Past the map's edge the coast sinks away into the sea.
    if (out > LAND_PAD - 3) h = h + (FLOOR - 0.3 - h) * Math.min(1, (out - (LAND_PAD - 3)) / 2);
    return h;
  }

  // ---------- build ----------

  var oldTextures = []; // textures of the previous battle, freed on the next build
  var liveEnv = null;    // the current battle's env, for parts that are not handed rd

  function build(rd) {
    oldTextures.forEach(function (t) { t.dispose(); });
    oldTextures = [];
    var map = rd.map;
    var keys = LIGHTING[map.id] || LIGHTING.nile;
    var sea = SEA[map.id] || SEA.nile;
    cur.amp = sea.amp; cur.k = sea.k; cur.speed = sea.speed;
    prepShape(map);
    pads = [];

    rd.env = {
      keys: keys, sea: sea, progress: 0, goal: 0, night: 0, mist: 0, baseDist: 0,
      wind: { x: sea.wind[0], z: sea.wind[1] }, smoke: new THREE.Color(1, 1, 1),
      look: lerpKeys(keys, 0)
    };
    rd.lighting = rd.env.look;
    liveEnv = rd.env;

    var scene = rd.scene, group = rd.groups.world;
    scene.background = new THREE.Color(rd.env.look.sky);
    scene.fog = new THREE.Fog(rd.env.look.sky, 30, 90);

    var hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 1);
    group.add(hemi);
    rd.hemi = hemi;
    var sun = new THREE.DirectionalLight(0xffffff, 2);
    var cx = map.cols / 2, cz = map.rows / 2;
    sun.target.position.set(cx, 0, cz);
    if (rd.quality === "high") {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      var s = sun.shadow.camera;
      s.left = -14; s.right = 14; s.top = 14; s.bottom = -14; s.near = 1; s.far = 70;
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.02;
    }
    group.add(sun); group.add(sun.target);
    rd.sun = sun;

    // Keep the signal mast's tile clear (overlay3d stands the mast there).
    rd.signalSpot = signalSpot(map);
    // Scenery is planned first: its paths are painted into the ground and its
    // rocks in the water stamped into the sea's foam.
    var layout = EE.scenery3d ? EE.scenery3d.plan(rd) : null;
    buildField(rd, layout);
    buildSea(rd);
    buildLand(rd, layout);
    if (layout) EE.scenery3d.build(rd, layout);
    if (rd.env.keys.some(function (k) { return k.mist > 0; })) buildMist(rd);
    applyLook(rd);
  }

  // The field texture: R = distance to the drawn coast (0..3 tiles),
  // G = channel, B = foam around rocks standing in the water.
  function buildField(rd, layout) {
    var map = rd.map, res = 8;
    var x0 = -SEA_PAD, z0 = -SEA_PAD;
    var w = (map.cols + SEA_PAD * 2) * res, h = (map.rows + SEA_PAD * 2) * res;
    var data = new Uint8Array(w * h * 4);
    var isLand = function (code) { return EE.map.isLand(code); };
    var isChan = function (code) { return code === "C"; };
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var x = x0 + (i + 0.5) / res, z = z0 + (j + 0.5) / res;
      var out = outside(map, x, z), p = warp(x, z);
      // Where the drawn coast has sunk away past the map, the sea is deep.
      var land = out > LAND_PAD - 3.5 ? 3 : nearest(map, p.x, p.z, 3, isLand);
      var chan = nearest(map, x, z, 1, isChan);
      var k = (j * w + i) * 4;
      data[k] = Math.round(Math.min(1, land / 3) * 255);
      data[k + 1] = Math.round((1 - Math.min(1, chan / 0.45)) * 255);
      data[k + 2] = 0; data[k + 3] = 255;
    }
    // Rocks standing in the water get a ring of foam.
    ((layout && layout.stamps) || []).forEach(function (st) {
      var ci = (st.x - x0) * res, cj = (st.z - z0) * res, R = (st.r + 0.12) * res;
      for (var jj = Math.floor(cj - R); jj <= Math.ceil(cj + R); jj++) for (var ii = Math.floor(ci - R); ii <= Math.ceil(ci + R); ii++) {
        if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
        var d = Math.sqrt((ii + 0.5 - ci) * (ii + 0.5 - ci) + (jj + 0.5 - cj) * (jj + 0.5 - cj)) / res;
        var v = Math.max(0, 1 - Math.max(0, d - st.r * 0.6) / 0.16);
        var kk = (jj * w + ii) * 4 + 2;
        data[kk] = Math.max(data[kk], Math.round(v * 255));
      }
    });
    var tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    oldTextures.push(tex);
    cur.field = { data: data, w: w, h: h, x0: x0, z0: z0, res: res, tex: tex };
  }

  var SEA_COMMON = [
    "uniform float uTime, uAmp, uK, uSpeed;",
    "uniform sampler2D uField;",
    "uniform vec4 uFieldBox;", // x0, z0, width, depth
    "varying vec3 vWPos;",
    "varying float vH;",
    "float eeHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }",
    "float eeNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);",
    "  return mix(mix(eeHash(i), eeHash(i + vec2(1.0, 0.0)), f.x), mix(eeHash(i + vec2(0.0, 1.0)), eeHash(i + vec2(1.0, 1.0)), f.x), f.y); }",
    "vec4 eeField(vec2 xz) { return texture2D(uField, (xz - uFieldBox.xy) / uFieldBox.zw); }"
  ].join("\n");

  function waveGLSL() {
    var lines = ["float eeWave(vec2 p, out vec2 grad) {", "  float h = 0.0; grad = vec2(0.0); float a;"];
    WAVES.forEach(function (w) {
      var f = function (n) { return n.toFixed(4); };
      lines.push("  a = (" + f(w[0]) + " * p.x + " + f(w[1]) + " * p.y) * uK + " + f(w[2]) + " * uTime * uSpeed;");
      lines.push("  h += " + f(w[3]) + " * sin(a); grad += " + f(w[3]) + " * cos(a) * vec2(" + f(w[0]) + ", " + f(w[1]) + ") * uK;");
    });
    lines.push("  return h; }");
    return lines.join("\n");
  }

  function buildSea(rd) {
    var map = rd.map, f = cur.field;
    var w = map.cols + SEA_PAD * 2, d = map.rows + SEA_PAD * 2;
    var seg = rd.quality === "high" ? 2 : 1; // segments per tile
    var geo = new THREE.PlaneGeometry(w, d, w * seg, d * seg);
    geo.rotateX(-Math.PI / 2);
    geo.translate(map.cols / 2, 0, map.rows / 2);
    // Transparent so the sandy bed shows through the shallows; drawn first of
    // the see-through things (renderOrder -1) and still writes depth.
    var mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.05, transparent: true, depthWrite: true });
    var u = {
      uTime: { value: 0 }, uAmp: { value: cur.amp }, uK: { value: cur.k }, uSpeed: { value: cur.speed },
      uField: { value: f.tex }, uFieldBox: { value: new THREE.Vector4(f.x0, f.z0, f.w / f.res, f.h / f.res) },
      uShallow: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uChannel: { value: new THREE.Color() },
      uFoam: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uRefl: { value: 0.04 }, uCrestFoam: { value: rd.env.sea.crestFoam }, uGlow: { value: 0 },
      uSunCol: { value: new THREE.Color() }, uGlint: { value: rd.env.sea.glint || 0 }
    };
    mat.onBeforeCompile = function (sh) {
      Object.keys(u).forEach(function (k) { sh.uniforms[k] = u[k]; });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\n" + SEA_COMMON + "\n" + waveGLSL())
        .replace("#include <beginnormal_vertex>", [
          "vec2 eeGrad; float eeH = eeWave(position.xz, eeGrad);",
          "float eeLand = eeField(position.xz).r * 3.0;",
          "float eeDamp = 0.3 + 0.7 * smoothstep(0.0, 1.4, eeLand);",
          "vec3 objectNormal = normalize(vec3(-eeGrad.x * uAmp * eeDamp, 1.0, -eeGrad.y * uAmp * eeDamp));"
        ].join("\n"))
        .replace("#include <begin_vertex>", [
          "vec3 transformed = vec3(position);",
          "transformed.y += eeH * uAmp * eeDamp;",
          "vH = eeH;",
          "vWPos = transformed;"
        ].join("\n"));
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\n" + SEA_COMMON +
          "\nuniform vec3 uShallow, uDeep, uChannel, uFoam, uSky, uSunCol;\nuniform float uCrestFoam, uGlow, uRefl, uGlint;\nfloat eeFoamAmt;")
        .replace("#include <color_fragment>", [
          "vec4 eeF = eeField(vWPos.xz);",
          "float land = eeF.r * 3.0;",
          // Depth bands: turquoise shallows, a middle blue, deep water; slow
          // broad noise so the bands never follow the tiles.
          "float nB = eeNoise(vWPos.xz * 0.8 + vec2(uTime * 0.015, 3.0));",
          "float depth = smoothstep(0.0, 2.7, land + (nB - 0.5) * 0.6);",
          "vec3 col = mix(uShallow, mix(uShallow, uDeep, 0.55), smoothstep(0.0, 0.4, depth));",
          "col = mix(col, uDeep, smoothstep(0.3, 1.0, depth));",
          "col = mix(col, uChannel, eeF.g * 0.7);",
          "float crest = smoothstep(0.35, 1.0, vH);",
          "col = mix(col, uFoam, crest * 0.08 * (0.4 + uCrestFoam * 2.0));",
          "float n = eeNoise(vWPos.xz * 3.1 + vec2(uTime * 0.13, -uTime * 0.09));",
          "float n2 = eeNoise(vWPos.xz * 9.0 - uTime * 0.25);",
          "float band = sin(land * 20.0 - uTime * 1.7 + n * 4.0) * 0.5 + 0.5;",
          "float shore = 1.0 - smoothstep(0.02, 0.32, land + (n - 0.5) * 0.14);",
          "float foam = shore * smoothstep(0.3, 0.8, band * 0.7 + n2 * 0.5);",
          "foam += 1.0 - smoothstep(0.0, 0.07 + n2 * 0.06, land);",
          // Waves breaking round rocks that stand in the water.
          "float rk = eeF.b;",
          "foam += rk * smoothstep(0.45, 0.9, (sin(rk * 10.0 - uTime * 2.4 + n * 3.0) * 0.5 + 0.5) * 0.8 + n2 * 0.4) + smoothstep(0.8, 1.0, rk) * 0.6;",
          "float n3 = eeNoise(vWPos.xz * vec2(14.0, 5.0) + uTime * 0.4);",
          "foam += smoothstep(0.8, 1.0, vH) * smoothstep(0.62, 0.85, n3) * uCrestFoam;",
          "eeFoamAmt = clamp(foam, 0.0, 1.0);",
          "diffuseColor.rgb = mix(col, uFoam, eeFoamAmt * 0.9);",
          // Clear shallows: the sandy bed shows through near the coast.
          "float eeAlpha = mix(0.55, 1.0, smoothstep(0.04, 1.2, land));",
          "eeAlpha = max(max(eeAlpha, eeF.g * 0.82), eeFoamAmt);",
          "diffuseColor.a = eeAlpha;"
        ].join("\n"))
        .replace("#include <normal_fragment_maps>", [
          "#include <normal_fragment_maps>",
          "vec2 rp = vWPos.xz;",
          "vec2 rg = 0.06 * vec2(cos(rp.x * 7.0 + rp.y * 2.0 + uTime * 2.3), cos(rp.y * 6.0 - rp.x * 3.0 + uTime * 1.9))",
          "  + 0.05 * vec2(cos(rp.x * 13.0 - rp.y * 9.0 - uTime * 3.1), cos(rp.y * 15.0 + rp.x * 5.0 + uTime * 2.7))",
          "  + (vec2(eeNoise(rp * 5.0 + uTime * 0.3), eeNoise(rp * 5.0 + 17.0 - uTime * 0.3)) - 0.5) * 0.12;",
          "normal = normalize(normal + (viewMatrix * vec4(-rg.x, 0.0, -rg.y, 0.0)).xyz);"
        ].join("\n"))
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, eeFoamAmt);")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uFoam * eeFoamAmt * uGlow;\n" +
          "float eeFres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);\n" +
          "totalEmissiveRadiance += uSky * (uRefl + 0.3 * eeFres) * (1.0 - eeFoamAmt);\n" +
          // Restrained sun glints: two drifting noises multiplied, only the tops kept.
          "float eeGl = eeNoise(vWPos.xz * 5.0 + vec2(uTime * 0.5, -uTime * 0.35)) * eeNoise(vWPos.xz * 7.3 - vec2(uTime * 0.4, uTime * 0.6));\n" +
          "totalEmissiveRadiance += uSunCol * smoothstep(0.7, 0.92, eeGl) * 0.4 * uGlint * (1.0 - eeFoamAmt) * smoothstep(0.15, 0.9, land);");
    };
    mat.customProgramCacheKey = function () { return "ee-sea"; };
    var mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    rd.groups.world.add(mesh);
    rd.sea = mesh;
    rd.seaUniforms = u;
  }

  // ---------- land ----------

  // Ground height at a (warped) point, from the tile grid: flat tile tops,
  // beaches, banks and cliffs towards lower neighbours, sea bed in the water.
  function landHeight(map, x, z) {
    var c = Math.floor(x), r = Math.floor(z);
    var code = codeAt(map, c, r);
    if (!EE.map.isLand(code)) return FLOOR - 0.4 * Math.min(1, nearest(map, x, z, 2, EE.map.isLand) / 1.5);
    var own = heightOfCode(code);
    var inMap = c >= 0 && r >= 0 && c < map.cols && r < map.rows;
    var open = !(inMap && EE.map.besideChannel(map, c, r)); // nobody builds here
    var k = SLOPE[code];
    // Beaches that nobody builds on run out wide in some places, narrow in others.
    if (code === "s" && open) k *= 0.5 + 0.9 * smooth(x * 0.7 + 5.3, z * 0.7 + 9.1);
    if (code === "g" && open) k *= 0.7 + 0.6 * smooth(x * 0.9 + 1.7, z * 0.9 + 4.4);
    var h = own;
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      var n = codeAt(map, c + dc, r + dr);
      var nh = EE.map.isLand(n) ? heightOfCode(n) : FLOOR;
      if (nh >= own) continue;
      h = Math.min(h, nh + k * rectDist(x, z, c + dc, r + dr));
    }
    if (code === "r") {
      // Crags with ledges: two scales of roughness, then partly stepped into strata.
      var lift = Math.min(1, (h - FLOOR) / 0.6);
      h += (smooth(x * 2.3, z * 2.3) * 0.16 + (smooth(x * 6.1 + 9, z * 6.1) - 0.5) * 0.1) * lift;
      if (h > 0.05) h = h * 0.55 + (Math.floor(h * 9) / 9) * 0.45;
    }
    var far = -1;
    // Gentle hills far inland (never on a tile anyone could build on).
    if (code === "g" && h >= own - 1e-6) {
      far = nearest(map, x, z, 2, function (t) { return !EE.map.isLand(t); });
      if (far > 1.6) h += smooth(x * 0.45 + 3, z * 0.45) * 0.35 * Math.min(1, (far - 1.6) / 0.4);
    }
    // Dunes on open sand far from the water (the Nile's sand and grass alike).
    if (open && (code === "s" || (code === "g" && map.id === "nile")) && h >= own - 1e-6) {
      if (far < 0) far = nearest(map, x, z, 2, function (t) { return !EE.map.isLand(t); });
      if (far > 1.1) {
        var ridge = Math.abs(Math.sin(x * 0.9 + z * 0.55 + smooth(x * 0.6, z * 0.6) * 3.5));
        h += ridge * ridge * 0.08 * Math.min(1, (far - 1.1) / 0.6);
      }
    }
    // Past the map's edge the land rises into higher ground, framing the battle.
    var out = outside(map, x, z);
    if (out > 0.3 && h > 0.05) h += smooth(x * 0.5 + 7, z * 0.5 + 2) * (code === "r" ? 0.15 : 0.4) * Math.min(1, (out - 0.3) / 1.5) * Math.min(1, (h - 0.05) / 0.2);
    return h;
  }

  var tmpA = new THREE.Color(), tmpB = new THREE.Color();

  // Ground colour at a vertex: sand, scrub, turf, soil, sandstone strata, wet
  // sand at the waterline, a sandy bed under the shallows, painted paths.
  function groundColor(out, P, map, x, z, h, steep, paths) {
    var p = warp(x, z), c = Math.floor(p.x), r = Math.floor(p.z);
    var code = codeAt(map, c, r);
    var n = smooth(x * 1.7, z * 1.7), n2 = smooth(x * 0.6 + 13, z * 0.6 + 5);
    if (h < 0.03) {
      // Bed: lighter just under the surface, darker with depth.
      out.set(P.bed).lerp(tmpA.set(P.wet), Math.min(1, Math.max(0, (0.03 - h) / 0.1)) * 0.25);
      out.multiplyScalar(Math.max(0.7, 1 + h * 0.6));
      return out;
    }
    if (code === "g") {
      out.set(P.grass).lerp(tmpA.set(P.grass2), n);
      if (P.scrub) out.lerp(tmpA.set(P.sand2), Math.max(0, Math.min(1, (n2 - 0.25) * 1.6)) * P.scrub);
      // A band of soil where turf meets sand, rock or the sea.
      var edge = nearest(map, p.x, p.z, 1, function (t) { return t !== "g"; });
      if (edge < 0.3) out.lerp(tmpA.set(P.soil), (1 - edge / 0.3) * (0.45 + 0.3 * n));
    } else if (code === "r") {
      out.set(P.rock).offsetHSL(0, 0, (n - 0.5) * 0.12);
      if (P.strata) out.lerp(tmpA.set(P.cliff), (Math.sin(h * 46 + n * 2) * 0.5 + 0.5) * 0.35);
    } else {
      out.set(P.sand).lerp(tmpA.set(P.sand2), Math.max(0, Math.min(1, (n2 - 0.35) * 1.4)) * 0.7);
      out.offsetHSL(0, 0, (n - 0.5) * 0.05);
    }
    if (steep > 1.4) {
      var cliffCol = code === "s" ? P.wet : code === "r" ? P.crag : P.cliff;
      out.lerp(tmpA.set(cliffCol), Math.min(1, (steep - 1.4) / 1.2));
      if (P.strata && code !== "s") out.multiplyScalar(0.94 + 0.1 * (Math.sin(h * 52) * 0.5 + 0.5));
    }
    // Wet sand at the waterline.
    if (h < 0.07) out.lerp(tmpA.set(P.wet), Math.min(1, (0.07 - h) / 0.04) * 0.8);
    // Footpaths (never across a tile anyone could build on).
    if (paths && paths.length && !(c >= 0 && r >= 0 && c < map.cols && r < map.rows && EE.map.besideChannel(map, c, r))) {
      var best = 9;
      for (var i = 0; i < paths.length; i++) {
        var s = paths[i], dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz || 1;
        var t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / L2));
        var ex = s[0] + dx * t - x, ez = s[1] + dz * t - z;
        best = Math.min(best, Math.sqrt(ex * ex + ez * ez) - (s[4] || 0.05));
      }
      if (best < 0.03) out.lerp(tmpB.set(P.path), Math.min(1, (0.03 - best) / 0.03) * 0.85);
    }
    return out;
  }

  function buildLand(rd, layout) {
    var map = rd.map, R = rd.quality === "high" ? 6 : 4;
    var P = PALETTE[map.id] || PALETTE.nile, paths = layout && layout.paths;
    var x0 = -LAND_PAD, z0 = -LAND_PAD;
    var nx = (map.cols + LAND_PAD * 2) * R, nz = (map.rows + LAND_PAD * 2) * R;
    var pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), hs = new Float32Array(nx * nz);
    var c = new THREE.Color();
    var i, j, k;
    for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) {
      k = j * nx + i;
      var x = x0 + (i + 0.5) / R, z = z0 + (j + 0.5) / R;
      // Jitter breaks the grid, but stays inside the vertex's own cell.
      x += (hash(i, j) - 0.5) * 0.3 / R; z += (hash(j + 17, i) - 0.5) * 0.3 / R;
      var h = groundAt(x, z);
      hs[k] = h;
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    }
    for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) {
      k = j * nx + i;
      var hh = hs[k], steep = 0, sum = 0, cnt = 0;
      for (var dj = -2; dj <= 2; dj++) for (var di = -2; di <= 2; di++) {
        var ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz || (!di && !dj)) continue;
        var hn = hs[jj * nx + ii];
        if (Math.abs(di) + Math.abs(dj) === 1) steep = Math.max(steep, Math.abs(hn - hh) * R);
        sum += hn; cnt++;
      }
      groundColor(c, P, map, pos[k * 3], pos[k * 3 + 2], hh, steep, paths);
      // Cheap ambient occlusion: hollows and the feet of slopes are darker.
      var hollow = sum / cnt - hh;
      if (hh > -0.02) c.multiplyScalar(1 - Math.max(0, Math.min(0.22, hollow * 1.6)));
      c.offsetHSL(0, 0, (hash(i * 3, j * 7) - 0.5) * 0.025);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    var idx = [];
    for (j = 0; j < nz - 1; j++) for (i = 0; i < nx - 1; i++) {
      var a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      if (Math.max(hs[a], hs[b], hs[d], hs[e]) < FLOOR - 0.3) continue; // deep water: nothing to see
      if ((i + j) % 2) idx.push(a, d, b, b, d, e); else idx.push(a, d, e, a, e, b);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    var mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, flatShading: true });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    rd.groups.world.add(mesh);
    rd.land = mesh;
  }

  // Where the England Expects mast stands: a land tile clear of the channel,
  // as near the top-right corner as the map allows.
  function signalSpot(map) {
    var best = null, bestD = Infinity;
    for (var r = 0; r < map.rows; r++) for (var c = 0; c < map.cols; c++) {
      if (heightOfCode(EE.map.tileAt(map, c, r)) < 0.1) continue;
      if (nearest(map, c + 0.5, r + 0.5, 1, function (t) { return t === "C"; }) < 0.75) continue;
      var d = Math.pow(c - (map.cols - 1.5), 2) + Math.pow(r - 0.5, 2) * 1.6;
      if (d < bestD) { bestD = d; best = { c: c, r: r }; }
    }
    return best;
  }

  // Copenhagen's mist: soft sheets drifting low over the water.
  function buildMist(rd) {
    // The puffs are computed here, not drawn on a canvas: Safari dithers canvas
    // gradients per colour channel, and at the faint edges of the puffs that
    // noise un-premultiplies into rainbow speckles. Colour is pure white; only
    // alpha varies (radial puffs laid over each other as "source-over" would).
    var W = 128, data = new Uint8Array(W * W * 4), alpha = new Float32Array(W * W);
    for (var i = 0; i < 26; i++) {
      var x = 44 + hash(i, 3) * 40, y = 44 + hash(3, i) * 40, rr = 12 + hash(i, i) * 18;
      for (var py = Math.max(0, Math.floor(y - rr)); py < Math.min(W, Math.ceil(y + rr)); py++) {
        for (var px = Math.max(0, Math.floor(x - rr)); px < Math.min(W, Math.ceil(x + rr)); px++) {
          var d = Math.sqrt((px + 0.5 - x) * (px + 0.5 - x) + (py + 0.5 - y) * (py + 0.5 - y)) / rr;
          if (d >= 1) continue;
          var a = 0.22 * (1 - d), j = py * W + px;
          alpha[j] = a + alpha[j] * (1 - a);
        }
      }
    }
    for (var q = 0; q < W * W; q++) {
      data[q * 4] = data[q * 4 + 1] = data[q * 4 + 2] = 255;
      data[q * 4 + 3] = Math.round(alpha[q] * 255);
    }
    var tex = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    oldTextures.push(tex);
    var map = rd.map, sheets = [];
    var n = rd.quality === "high" ? 14 : 8;
    for (var k = 0; k < n; k++) {
      var mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
      var size = 6 + hash(k, 1) * 6;
      var mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.7), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = hash(k, 2) * 6.3;
      mesh.position.set(-4 + hash(k, 5) * (map.cols + 8), 0.35 + hash(k, 7) * 0.9, -3 + hash(k, 9) * (map.rows + 6));
      mesh.renderOrder = 5;
      rd.groups.world.add(mesh);
      sheets.push({ mesh: mesh, mat: mat, speed: 0.5 + hash(k, 11), base: 0.55 + hash(k, 13) * 0.45 });
    }
    rd.mist = sheets;
  }

  // ---------- light and weather ----------

  var LERP_HEX = ["sky", "sun", "amb", "ground", "shallow", "deep", "channel", "foam"];
  var LERP_NUM = ["refl", "sunI", "ambI", "fogN", "fogF", "night", "mist"];

  function lerpKeys(keys, p) {
    var a = keys[0], b = keys[keys.length - 1];
    for (var i = 0; i < keys.length - 1; i++) if (p >= keys[i].at && p <= keys[i + 1].at) { a = keys[i]; b = keys[i + 1]; break; }
    var t = b.at > a.at ? (p - a.at) / (b.at - a.at) : 0;
    t = Math.max(0, Math.min(1, t));
    var out = {};
    LERP_HEX.forEach(function (k) { out[k] = new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t); });
    LERP_NUM.forEach(function (k) { out[k] = a[k] + (b[k] - a[k]) * t; });
    out.sunDir = [0, 1, 2].map(function (i) { return a.sunDir[i] + (b.sunDir[i] - a.sunDir[i]) * t; });
    return out;
  }

  function applyLook(rd) {
    var env = rd.env, L = env.look, map = rd.map;
    rd.scene.background.copy(L.sky);
    var D = env.baseDist || 24;
    rd.scene.fog.color.copy(L.sky);
    rd.scene.fog.near = D * L.fogN; rd.scene.fog.far = D * L.fogF;
    rd.hemi.color.copy(L.amb); rd.hemi.groundColor.copy(L.ground); rd.hemi.intensity = L.ambI;
    var sd = new THREE.Vector3(L.sunDir[0], L.sunDir[1], L.sunDir[2]).normalize();
    rd.sun.color.copy(L.sun); rd.sun.intensity = L.sunI;
    rd.sun.position.set(map.cols / 2 + sd.x * 30, sd.y * 30, map.rows / 2 + sd.z * 30);
    env.night = L.night; env.mist = L.mist;
    // Smoke takes the colour of the light: warm at sunset, blue-grey at night.
    var bright = Math.max(0.3, Math.min(1, 0.35 + 0.35 * L.ambI + 0.12 * L.sunI)) * (1 - 0.45 * L.night);
    env.smoke.setRGB(1, 1, 1).lerp(L.amb, 0.35).multiplyScalar(bright);
    var u = rd.seaUniforms;
    if (u) {
      u.uShallow.value.copy(L.shallow); u.uDeep.value.copy(L.deep); u.uChannel.value.copy(L.channel); u.uFoam.value.copy(L.foam); u.uSky.value.copy(L.sky); u.uRefl.value = L.refl;
      u.uGlow.value = 0.08 + L.night * 0.12;
      u.uSunCol.value.copy(L.sun).multiplyScalar(Math.min(1.5, L.sunI * 0.5) * (1 - L.night) * (1 - 0.8 * L.mist));
    }
  }

  // How far the battle has gone: 0 before the first wave, 1 at the last.
  function progressOf(state) {
    if (!state || !state.waves || !state.waves.length) return 0;
    var n = Math.max(1, state.waves.length - 1);
    var p = Math.max(0, state.waveIndex) / n;
    if (state.phase === "won") p = 1;
    return Math.max(0, Math.min(1, p));
  }

  function update(rd, state, dt, time) {
    var env = rd.env;
    if (!env) return;
    if (!env.baseDist) env.baseDist = rd.camera.position.distanceTo(new THREE.Vector3(rd.map.cols / 2, 0, rd.map.rows / 2)) || 24;
    env.goal = progressOf(state);
    // Ease towards the goal over several seconds so the light drifts, never jumps.
    var step = Math.min(1, dt * 0.25);
    var p = env.progress + (env.goal - env.progress) * step;
    if (Math.abs(p - env.progress) > 1e-4 || !env.applied) {
      env.progress = p;
      env.look = lerpKeys(env.keys, p);
      rd.lighting = env.look;
      applyLook(rd);
      env.applied = true;
    }
    if (rd.seaUniforms) rd.seaUniforms.uTime.value = time;

    if (EE.scenery3d) EE.scenery3d.update(rd, state, dt, time);
    if (rd.mist) {
      rd.mist.forEach(function (s, i) {
        var m = s.mesh;
        m.position.x += env.wind.x * 0.35 * s.speed * dt;
        m.position.z += env.wind.z * 0.35 * s.speed * dt;
        if (m.position.x > rd.map.cols + 8) m.position.x = -8;
        if (m.position.z > rd.map.rows + 6) m.position.z = -6;
        if (m.position.z < -6) m.position.z = rd.map.rows + 6;
        s.mat.color.copy(env.look.sky).lerp(new THREE.Color(1, 1, 1), 0.3);
        s.mat.opacity = env.mist * s.base * (0.75 + 0.25 * Math.sin(time * 0.2 + i));
      });
    }
  }

  var api = {
    build: build, update: update, heightAt: heightAt, pickHeights: pickHeights, seaHeight: seaHeight,
    LIGHTING: LIGHTING, SEA: SEA, HEIGHT: HEIGHT, PALETTE: PALETTE, progressOf: progressOf,
    // For scenery3d: the drawn ground's height, noise and tile helpers.
    groundAt: groundAt, addPad: addPad, kit: { hash: hash, smooth: smooth, codeAt: codeAt, nearest: nearest, outside: outside, LAND_PAD: LAND_PAD },
    env: function () { return liveEnv; }
  };
  (window.EE = window.EE || {}).world3d = api;
})();
