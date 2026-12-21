// world3d.js: the battle's world in 3D: sea, coast, scenery, and each
// battle's light and weather. Built once per map from the tile grid.
//   Sea: one plane whose waves move in the vertex shader (the same sum of
//     sines as seaHeight(), so ships ride the water they are drawn on), with
//     shallows, the channel, crest highlights and shore foam drawn from a
//     small "field" texture made from the map (distance to land, channel).
//   Land: one height-field mesh: flat tile tops at HEIGHT (towers and picking
//     rely on them), sloping beaches, steep rock cliffs, grassy banks, and the
//     coast carried on past the map edge. Scenery (trees, cottages, rocks, a
//     lighthouse) stands only on tiles nobody can build on.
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
        shallow: 0x5cb8ae, deep: 0x2e7a9c, channel: 0x1a4a70, foam: 0xfff6e4, fogN: 1.4, fogF: 3.2, night: 0, mist: 0 },
      { at: 0.45, refl: 0.09, sky: 0xe98a4c, sun: 0xffa060, sunI: 2.2, sunDir: [-0.9, 0.3, 0.3], amb: 0xf2c4a4, ground: 0x6a4a34, ambI: 0.7,
        shallow: 0x7ab8c0, deep: 0x3a78a6, channel: 0x1a3a62, foam: 0xffe2c4, fogN: 1.3, fogF: 3.0, night: 0, mist: 0 },
      { at: 0.75, refl: 0.08, sky: 0x8a4a5a, sun: 0xff7050, sunI: 1.4, sunDir: [-0.95, 0.14, 0.3], amb: 0xa889a8, ground: 0x3a2a3a, ambI: 0.72,
        shallow: 0x5a88a8, deep: 0x2c5480, channel: 0x22446e, foam: 0xe8c8c8, fogN: 1.2, fogF: 2.8, night: 0.45, mist: 0 },
      { at: 1, refl: 0.05, sky: 0x16223f, sun: 0xb0c2ff, sunI: 1.1, sunDir: [0.5, 0.75, -0.4], amb: 0x7080b8, ground: 0x22283a, ambI: 0.7,
        shallow: 0x2c5670, deep: 0x163252, channel: 0x10284a, foam: 0xa8b8d0, fogN: 1.2, fogF: 2.8, night: 1, mist: 0 }
    ],
    copenhagen: [
      { at: 0, refl: 0.06, sky: 0xa7b1ba, sun: 0xdfe8f0, sunI: 1.2, sunDir: [0.4, 0.8, 0.5], amb: 0xc8d2dc, ground: 0x505a5a, ambI: 1.0,
        shallow: 0x7a9e9a, deep: 0x46687a, channel: 0x355467, foam: 0xf0f4f4, fogN: 0.85, fogF: 2.4, night: 0, mist: 0.7 },
      { at: 1, refl: 0.05, sky: 0xbac7d2, sun: 0xf2f5f8, sunI: 2.0, sunDir: [0.45, 0.85, 0.45], amb: 0xd2dce6, ground: 0x505a5a, ambI: 0.85,
        shallow: 0x74a6a2, deep: 0x3e6a80, channel: 0x2e5168, foam: 0xf4f8f8, fogN: 1.3, fogF: 3.0, night: 0, mist: 0.2 }
    ],
    trafalgar: [
      { at: 0, refl: 0.02, sky: 0x8fc3ec, sun: 0xfffaf0, sunI: 3.0, sunDir: [0.2, 1.0, 0.3], amb: 0xdfefff, ground: 0x4a5a40, ambI: 0.75,
        shallow: 0x3fb4c8, deep: 0x0f4590, channel: 0x2a7cc0, foam: 0xffffff, fogN: 1.6, fogF: 3.6, night: 0, mist: 0 }
    ]
  };

  // Sea state per battle: wave height, wave length (higher k = shorter waves),
  // speed, and the wind smoke drifts on (tiles per second).
  var SEA = {
    nile: { amp: 0.035, k: 1.0, speed: 1.0, crestFoam: 0.0, wind: [0.35, -0.12] },
    copenhagen: { amp: 0.028, k: 1.1, speed: 0.8, crestFoam: 0.0, wind: [0.22, 0.1] },
    trafalgar: { amp: 0.1, k: 0.62, speed: 0.9, crestFoam: 0.45, wind: [0.75, 0.3] }
  };

  // Scenery mix per battle.
  var SCENERY = {
    nile: { trees: ["palm", "palm", "round"], treeChance: 0.3, house: "flat", houses: 5, extra: "dome" },
    copenhagen: { trees: ["conifer", "round", "conifer"], treeChance: 0.32, house: "gable", houses: 9, extra: "spire" },
    trafalgar: { trees: ["pine", "cypress", "pine"], treeChance: 0.36, house: "gable", houses: 5, extra: null }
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
    var land = ((a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + e * fu) * fv) / 255 * 2;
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

    buildField(rd);
    buildSea(rd);
    buildLand(rd);
    buildScenery(rd);
    if (rd.env.keys.some(function (k) { return k.mist > 0; })) buildMist(rd);
    applyLook(rd);
  }

  // The field texture: R = distance to land (0..2 tiles), G = channel.
  function buildField(rd) {
    var map = rd.map, res = 8;
    var x0 = -SEA_PAD, z0 = -SEA_PAD;
    var w = (map.cols + SEA_PAD * 2) * res, h = (map.rows + SEA_PAD * 2) * res;
    var data = new Uint8Array(w * h * 4);
    var isLand = function (code) { return EE.map.isLand(code); };
    var isChan = function (code) { return code === "C"; };
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var x = x0 + (i + 0.5) / res, z = z0 + (j + 0.5) / res;
      var land = nearest(map, x, z, 2, isLand);
      var chan = nearest(map, x, z, 1, isChan);
      var k = (j * w + i) * 4;
      data[k] = Math.round(Math.min(1, land / 2) * 255);
      data[k + 1] = Math.round((1 - Math.min(1, chan / 0.45)) * 255);
      data[k + 2] = 0; data[k + 3] = 255;
    }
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
    var mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.05 });
    var u = {
      uTime: { value: 0 }, uAmp: { value: cur.amp }, uK: { value: cur.k }, uSpeed: { value: cur.speed },
      uField: { value: f.tex }, uFieldBox: { value: new THREE.Vector4(f.x0, f.z0, f.w / f.res, f.h / f.res) },
      uShallow: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uChannel: { value: new THREE.Color() },
      uFoam: { value: new THREE.Color() }, uSky: { value: new THREE.Color() }, uRefl: { value: 0.04 }, uCrestFoam: { value: rd.env.sea.crestFoam }, uGlow: { value: 0 }
    };
    mat.onBeforeCompile = function (sh) {
      Object.keys(u).forEach(function (k) { sh.uniforms[k] = u[k]; });
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\n" + SEA_COMMON + "\n" + waveGLSL())
        .replace("#include <beginnormal_vertex>", [
          "vec2 eeGrad; float eeH = eeWave(position.xz, eeGrad);",
          "float eeLand = eeField(position.xz).r * 2.0;",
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
          "\nuniform vec3 uShallow, uDeep, uChannel, uFoam, uSky;\nuniform float uCrestFoam, uGlow, uRefl;\nfloat eeFoamAmt;")
        .replace("#include <color_fragment>", [
          "vec4 eeF = eeField(vWPos.xz);",
          "float land = eeF.r * 2.0;",
          "vec3 col = mix(uShallow, uDeep, smoothstep(0.05, 1.7, land));",
          "col = mix(col, uChannel, eeF.g * 0.85);",
          "float crest = smoothstep(0.35, 1.0, vH);",
          "col = mix(col, uFoam, crest * 0.08 * (0.4 + uCrestFoam * 2.0));",
          "float n = eeNoise(vWPos.xz * 3.1 + vec2(uTime * 0.13, -uTime * 0.09));",
          "float n2 = eeNoise(vWPos.xz * 9.0 - uTime * 0.25);",
          "float band = sin(land * 20.0 - uTime * 1.7 + n * 4.0) * 0.5 + 0.5;",
          "float shore = 1.0 - smoothstep(0.02, 0.36, land + (n - 0.5) * 0.12);",
          "float foam = shore * smoothstep(0.25, 0.75, band * 0.7 + n2 * 0.5);",
          "foam += 1.0 - smoothstep(0.0, 0.08 + n2 * 0.06, land);",
          "float n3 = eeNoise(vWPos.xz * vec2(14.0, 5.0) + uTime * 0.4);",
          "foam += smoothstep(0.8, 1.0, vH) * smoothstep(0.62, 0.85, n3) * uCrestFoam;",
          "eeFoamAmt = clamp(foam, 0.0, 1.0);",
          "diffuseColor.rgb = mix(col, uFoam, eeFoamAmt * 0.9);"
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
          "totalEmissiveRadiance += uSky * (uRefl + 0.3 * eeFres) * (1.0 - eeFoamAmt);");
    };
    mat.customProgramCacheKey = function () { return "ee-sea"; };
    var mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    rd.groups.world.add(mesh);
    rd.sea = mesh;
    rd.seaUniforms = u;
  }

  // ---------- land ----------

  function landHeight(map, x, z) {
    var c = Math.floor(x), r = Math.floor(z);
    var code = codeAt(map, c, r);
    var own = EE.map.isLand(code) ? heightOfCode(code) : FLOOR - 0.4 * Math.min(1, nearest(map, x, z, 2, EE.map.isLand) / 1.5);
    if (!EE.map.isLand(code)) return own;
    var k = SLOPE[code];
    var h = own;
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      var n = codeAt(map, c + dc, r + dr);
      var nh = EE.map.isLand(n) ? heightOfCode(n) : FLOOR;
      if (nh >= own) continue;
      h = Math.min(h, nh + k * rectDist(x, z, c + dc, r + dr));
    }
    // Crags: two scales of roughness so a lone rock reads as a rugged outcrop, not a cone.
    if (code === "r") h += (smooth(x * 2.3, z * 2.3) * 0.2 + (smooth(x * 6.1 + 9, z * 6.1) - 0.5) * 0.14) * Math.min(1, (h - FLOOR) / 0.6);
    // Gentle hills far inland (never on a tile anyone could build on).
    if (code === "g" && h >= own - 1e-6) {
      var far = nearest(map, x, z, 2, function (t) { return !EE.map.isLand(t); });
      if (far > 1.6) h += smooth(x * 0.45 + 3, z * 0.45) * 0.35 * Math.min(1, (far - 1.6) / 0.4);
    }
    return h;
  }

  var LAND_COL = {
    sand: new THREE.Color(0xe6d09a), wet: new THREE.Color(0xb89e6c), grass: new THREE.Color(0x6f9a4a), grass2: new THREE.Color(0x87a856),
    rock: new THREE.Color(0x8c867a), cliff: new THREE.Color(0x7a6a58), crag: new THREE.Color(0x6b6760), bed: new THREE.Color(0xc8b080)
  };
  var LAND_TINT = { nile: 0xf0e0c0, copenhagen: 0xd8e2d8, trafalgar: 0xf4ecd8 };

  function buildLand(rd) {
    var map = rd.map, R = 4;
    var x0 = -LAND_PAD, z0 = -LAND_PAD;
    var nx = (map.cols + LAND_PAD * 2) * R, nz = (map.rows + LAND_PAD * 2) * R;
    var pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), hs = new Float32Array(nx * nz);
    var tint = new THREE.Color(LAND_TINT[map.id] || 0xffffff), c = new THREE.Color();
    var i, j, k;
    for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) {
      k = j * nx + i;
      var x = x0 + (i + 0.5) / R, z = z0 + (j + 0.5) / R;
      // Jitter breaks the grid, but stays inside the vertex's own tile.
      var jx = (hash(i, j) - 0.5) * 0.08, jz = (hash(j + 17, i) - 0.5) * 0.08;
      x += jx; z += jz;
      var h = landHeight(map, x, z);
      // Past the map's edge the coast sinks away into the sea.
      var out = Math.max(0, -x, -z, x - map.cols, z - map.rows);
      if (out > LAND_PAD - 3) h = h + (FLOOR - 0.3 - h) * Math.min(1, (out - (LAND_PAD - 3)) / 2);
      hs[k] = h;
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    }
    for (j = 0; j < nz; j++) for (i = 0; i < nx; i++) {
      k = j * nx + i;
      var px = pos[k * 3], pz = pos[k * 3 + 2], hh = hs[k];
      var code = codeAt(map, Math.floor(px), Math.floor(pz));
      var steep = 0;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (o) {
        var ii = i + o[0], jj = j + o[1];
        if (ii >= 0 && jj >= 0 && ii < nx && jj < nz) steep = Math.max(steep, Math.abs(hs[jj * nx + ii] - hh) * R);
      });
      var n = smooth(px * 1.7, pz * 1.7);
      if (hh < 0.03) c.copy(hh < -0.1 ? LAND_COL.bed : LAND_COL.wet);
      else if (code === "g") c.copy(LAND_COL.grass).lerp(LAND_COL.grass2, n);
      else if (code === "r") c.copy(LAND_COL.rock).offsetHSL(0, 0, (n - 0.5) * 0.12);
      else c.copy(LAND_COL.sand).offsetHSL(0, 0, (n - 0.5) * 0.05);
      if (steep > 1.4 && hh > 0.03) c.lerp(code === "s" ? LAND_COL.wet : code === "r" ? LAND_COL.crag : LAND_COL.cliff, Math.min(1, (steep - 1.4) / 1.2));
      c.offsetHSL(0, 0, (hash(i * 3, j * 7) - 0.5) * 0.03);
      c.multiply(tint);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    var idx = [];
    for (j = 0; j < nz - 1; j++) for (i = 0; i < nx - 1; i++) {
      var a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      if (Math.max(hs[a], hs[b], hs[d], hs[e]) < FLOOR - 0.05) continue; // deep water: nothing to see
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

  // ---------- scenery ----------

  // Joins simple coloured shapes into one geometry (one draw call).
  function shape(geo, color, m) {
    var g = geo.index ? geo.toNonIndexed() : geo;
    if (m) g.applyMatrix4(m);
    var n = g.attributes.position.count, cl = new Float32Array(n * 3), c = new THREE.Color(color);
    for (var i = 0; i < n; i++) { cl[i * 3] = c.r; cl[i * 3 + 1] = c.g; cl[i * 3 + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(cl, 3));
    return g;
  }
  function merge(parts) {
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
  function M(x, y, z, rx, ry, rz, sx, sy, sz) {
    var m = new THREE.Matrix4();
    m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
      new THREE.Vector3(sx || 1, sy || sx || 1, sz || sx || 1));
    return m;
  }

  var PROPS = {
    round: function () {
      return merge([shape(new THREE.CylinderGeometry(0.025, 0.04, 0.22, 5), 0x5b3a1e, M(0, 0.11, 0)),
        shape(new THREE.IcosahedronGeometry(0.15, 0), 0x4d7a34, M(0, 0.3, 0, 0, 0, 0, 1, 0.9, 1)),
        shape(new THREE.IcosahedronGeometry(0.1, 0), 0x5e8c3c, M(0.07, 0.4, 0.03))]);
    },
    conifer: function () {
      return merge([shape(new THREE.CylinderGeometry(0.02, 0.03, 0.12, 5), 0x4e321c, M(0, 0.06, 0)),
        shape(new THREE.ConeGeometry(0.14, 0.26, 7), 0x2f5a34, M(0, 0.22, 0)),
        shape(new THREE.ConeGeometry(0.1, 0.22, 7), 0x376a3c, M(0, 0.36, 0))]);
    },
    palm: function () {
      var parts = [shape(new THREE.CylinderGeometry(0.018, 0.03, 0.46, 5), 0x8a6a44, M(0.03, 0.22, 0, 0, 0, -0.14))];
      for (var i = 0; i < 6; i++) {
        var a = i / 6 * Math.PI * 2;
        parts.push(shape(new THREE.ConeGeometry(0.035, 0.24, 4), i % 2 ? 0x5c8a34 : 0x6e9a3c,
          M(0.06 + Math.cos(a) * 0.09, 0.42, Math.sin(a) * 0.09, 0, -a, -Math.PI / 2 - 0.35, 1.3, 1, 0.55)));
      }
      return merge(parts);
    },
    pine: function () { // umbrella pine
      return merge([shape(new THREE.CylinderGeometry(0.02, 0.035, 0.32, 5), 0x6a4a2c, M(0, 0.16, 0, 0.1, 0, 0.08)),
        shape(new THREE.IcosahedronGeometry(0.17, 0), 0x3f6a34, M(0.02, 0.36, 0.02, 0, 0, 0, 1, 0.45, 1))]);
    },
    cypress: function () {
      return merge([shape(new THREE.CylinderGeometry(0.02, 0.025, 0.08, 5), 0x4e321c, M(0, 0.04, 0)),
        shape(new THREE.IcosahedronGeometry(0.07, 1), 0x2e4f2c, M(0, 0.24, 0, 0, 0, 0, 1, 3, 1))]);
    },
    boulder: function () {
      return merge([shape(new THREE.DodecahedronGeometry(0.1, 0), 0x8a857c, M(0, 0.03, 0, 0.3, 0.5, 0.2, 1.2, 0.7, 1))]);
    },
    gable: function () {
      return merge([shape(new THREE.BoxGeometry(0.3, 0.17, 0.2), 0xf0ebe0, M(0, 0.085, 0)),
        shape(new THREE.CylinderGeometry(0.135, 0.135, 0.34, 3), 0xa4482e, M(0, 0.21, 0, Math.PI / 2, 0, Math.PI / 2, 1, 1, 1)),
        shape(new THREE.BoxGeometry(0.04, 0.1, 0.04), 0x8a7a6a, M(0.09, 0.3, 0.04)),
        shape(new THREE.BoxGeometry(0.05, 0.08, 0.005), 0x5a3a24, M(-0.05, 0.04, 0.101))]);
    },
    flat: function () { // mud-brick house with a flat roof
      return merge([shape(new THREE.BoxGeometry(0.28, 0.18, 0.24), 0xe2cfa6, M(0, 0.09, 0)),
        shape(new THREE.BoxGeometry(0.3, 0.025, 0.26), 0xcbb48a, M(0, 0.19, 0)),
        shape(new THREE.BoxGeometry(0.12, 0.08, 0.1), 0xe2cfa6, M(0.06, 0.24, -0.05)),
        shape(new THREE.BoxGeometry(0.05, 0.08, 0.005), 0x5a3a24, M(-0.05, 0.04, 0.121))]);
    },
    dome: function () { // a small fort tower with a dome, Aboukir style
      return merge([shape(new THREE.CylinderGeometry(0.16, 0.18, 0.34, 8), 0xd8c49a, M(0, 0.17, 0)),
        shape(new THREE.SphereGeometry(0.15, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0xc8b08a, M(0, 0.34, 0)),
        shape(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 4), 0x6a5a40, M(0, 0.53, 0))]);
    },
    spire: function () { // church with a green copper spire, as in Copenhagen
      return merge([shape(new THREE.BoxGeometry(0.42, 0.24, 0.24), 0xd9cdb8, M(0, 0.12, 0)),
        shape(new THREE.CylinderGeometry(0.17, 0.17, 0.44, 3), 0x8a4a34, M(0, 0.28, 0, Math.PI / 2, 0, Math.PI / 2, 1, 1, 1)),
        shape(new THREE.BoxGeometry(0.14, 0.5, 0.14), 0xd2c4ac, M(-0.2, 0.25, 0)),
        shape(new THREE.ConeGeometry(0.11, 0.42, 4), 0x5f9a82, M(-0.2, 0.71, 0, 0, Math.PI / 4, 0))]);
    }
  };

  function buildScenery(rd) {
    var map = rd.map, plan = SCENERY[map.id] || SCENERY.nile;
    var placed = {}; // kind -> list of matrices
    var put = function (kind, x, y, z, rot, s) {
      (placed[kind] = placed[kind] || []).push(M(x, y, z, 0, rot, 0, s, s, s));
    };
    var free = []; // land tiles nobody can build on, inside and past the map
    var reach = 4;
    for (var r = -reach; r < map.rows + reach; r++) for (var c = -reach; c < map.cols + reach; c++) {
      var inMap = c >= 0 && r >= 0 && c < map.cols && r < map.rows;
      var code = codeAt(map, c, r);
      if (!EE.map.isLand(code)) continue;
      if (inMap && EE.map.isBuildable(map, c, r)) continue;
      if (inMap && EE.map.besideChannel(map, c, r)) continue;
      free.push({ c: c, r: r, code: code, inMap: inMap });
    }
    var used = {};
    // Keep the signal mast's tile clear (overlay3d stands the mast there).
    var spot = signalSpot(map);
    rd.signalSpot = spot;
    if (spot) used[spot.c + "," + spot.r] = true;
    var tileTop = function (t) { return landHeight(map, t.c + 0.5, t.r + 0.5); };
    var seaSides = function (t) {
      var n = 0;
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) if (!EE.map.isLand(codeAt(map, t.c + dc, t.r + dr))) n++;
      return n;
    };

    // Lighthouse: a free tile in the map with open sea on several sides.
    var light = null, best = -1;
    free.forEach(function (t) {
      if (!t.inMap || used[t.c + "," + t.r]) return;
      var s = seaSides(t);
      var chanNear = nearest(map, t.c + 0.5, t.r + 0.5, 2, function (x) { return x === "C"; }) < 1.2;
      var score = s * 2 + (t.code === "r" ? 3 : 0) + (chanNear ? -4 : 0) + hash(t.c, t.r);
      if (s > 0 && score > best) { best = score; light = t; }
    });
    if (light) { used[light.c + "," + light.r] = true; buildLighthouse(rd, light.c + 0.5, tileTop(light), light.r + 0.5); }

    // Houses: on grass (or sand) tiles, mostly near the coast, in a little cluster.
    var homes = free.filter(function (t) { return t.code !== "r" && !used[t.c + "," + t.r]; });
    homes.sort(function (a, b) {
      var sa = (a.inMap ? 0 : 3) + hash(a.c * 5, a.r) * 2 - Math.min(seaSides(a), 2);
      var sb = (b.inMap ? 0 : 3) + hash(b.c * 5, b.r) * 2 - Math.min(seaSides(b), 2);
      return sa - sb;
    });
    var houses = homes.slice(0, plan.houses);
    rd.windows = [];
    houses.forEach(function (t, i) {
      used[t.c + "," + t.r] = true;
      var kind = i === 0 && plan.extra ? plan.extra : plan.house;
      var rot = Math.floor(hash(t.c, t.r * 7) * 4) * Math.PI / 2 + (hash(t.c, t.r) - 0.5) * 0.3;
      var x = t.c + 0.5 + (hash(t.c + 1, t.r) - 0.5) * 0.2, z = t.r + 0.5 + (hash(t.c, t.r + 1) - 0.5) * 0.2;
      put(kind, x, tileTop(t) - 0.01, z, rot, 1);
      if (kind === plan.house) rd.windows.push(M(x, tileTop(t) + 0.09, z, 0, rot, 0, 1, 1, 1));
      // a second house beside the first on bigger plans
      if (kind === plan.house && hash(t.c * 3, t.r * 5) < 0.5) {
        var x2 = x + Math.cos(rot) * 0.38, z2 = z - Math.sin(rot) * 0.38;
        if (Math.floor(x2) === t.c && Math.floor(z2) === t.r) put(plan.house, x2, tileTop(t) - 0.01, z2, rot, 0.85);
      }
    });

    // Trees and boulders on the rest.
    free.forEach(function (t) {
      if (used[t.c + "," + t.r]) return;
      var top = tileTop(t);
      if (t.code === "r") {
        if (hash(t.c * 11, t.r) < 0.6) put("boulder", t.c + 0.3 + hash(t.c, t.r * 2) * 0.4, top - 0.02, t.r + 0.3 + hash(t.c * 2, t.r) * 0.4, hash(t.c, t.r) * 6, 0.8 + hash(t.r, t.c) * 0.8);
        return;
      }
      var chance = t.code === "g" ? plan.treeChance : plan.treeChance * 0.35;
      if (!t.inMap) chance *= 1.4;
      for (var n = 0; n < 3; n++) {
        if (hash(t.c * 13 + n, t.r * 7 - n) > chance) continue;
        var x = t.c + 0.2 + hash(t.c + n, t.r + 9) * 0.6, z = t.r + 0.2 + hash(t.c + 5, t.r + n) * 0.6;
        var kind = plan.trees[Math.floor(hash(t.c * 7 + n, t.r * 3) * plan.trees.length)];
        put(kind, x, landHeight(map, x, z) - 0.01, z, hash(t.c, t.r + n) * 6.3, 0.8 + hash(t.r + n, t.c) * 0.5);
      }
    });

    var mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true });
    Object.keys(placed).forEach(function (kind) {
      var list = placed[kind];
      var mesh = new THREE.InstancedMesh(PROPS[kind](), mat, list.length);
      list.forEach(function (m, i) { mesh.setMatrixAt(i, m); });
      mesh.castShadow = true; mesh.receiveShadow = true;
      rd.groups.world.add(mesh);
    });

    // Windows that glow after dark (two per gabled or flat house).
    if (rd.windows.length) {
      var wg = merge([shape(new THREE.BoxGeometry(0.05, 0.045, 0.01), 0xffffff, M(0.08, 0, 0.101)),
        shape(new THREE.BoxGeometry(0.05, 0.045, 0.01), 0xffffff, M(-0.08, 0, -0.101))]);
      var wm = new THREE.MeshBasicMaterial({ color: 0x3a3a40 });
      var win = new THREE.InstancedMesh(wg, wm, rd.windows.length);
      rd.windows.forEach(function (m, i) { win.setMatrixAt(i, m); });
      rd.groups.world.add(win);
      rd.windowMat = wm;
    }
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

  function buildLighthouse(rd, x, y, z) {
    var parts = [];
    for (var i = 0; i < 4; i++) {
      var r0 = 0.12 - i * 0.012, r1 = 0.12 - (i + 1) * 0.012;
      parts.push(shape(new THREE.CylinderGeometry(r1, r0, 0.15, 10), i % 2 ? 0xb83a2c : 0xf2efe6, M(0, 0.075 + i * 0.15, 0)));
    }
    parts.push(shape(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 10), 0x3a3a3a, M(0, 0.615, 0)));
    parts.push(shape(new THREE.ConeGeometry(0.08, 0.1, 10), 0x2c2c2c, M(0, 0.76, 0)));
    parts.push(shape(new THREE.CylinderGeometry(0.16, 0.18, 0.06, 10), 0x9a9286, M(0, 0.03, 0)));
    var tower = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true }));
    tower.position.set(x, y - 0.01, z);
    tower.castShadow = true; tower.receiveShadow = true;
    rd.groups.world.add(tower);
    var lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffd27a, emissiveIntensity: 0.3, roughness: 0.3 });
    var lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.1, 8), lampMat);
    lamp.position.set(x, y + 0.67, z);
    rd.groups.world.add(lamp);
    // A soft beam that sweeps round after dark or in the mist.
    var bg = new THREE.ConeGeometry(0.5, 5, 16, 1, true);
    bg.translate(0, -2.5, 0); bg.rotateZ(Math.PI / 2);
    var bp = bg.attributes.position, bc = new Float32Array(bp.count * 3);
    for (var v = 0; v < bp.count; v++) { var fade = Math.max(0, 1 - bp.getX(v) / 5); bc[v * 3] = bc[v * 3 + 1] = bc[v * 3 + 2] = fade * fade; }
    bg.setAttribute("color", new THREE.BufferAttribute(bc, 3));
    var beamMat = new THREE.MeshBasicMaterial({ color: 0xffe8b0, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    var beam = new THREE.Mesh(bg, beamMat);
    beam.position.copy(lamp.position);
    beam.visible = false;
    rd.groups.world.add(beam);
    rd.lighthouse = { lamp: lampMat, beam: beam, beamMat: beamMat };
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

    if (rd.windowMat) rd.windowMat.color.setRGB(0.23 + env.night * 0.77, 0.23 + env.night * 0.6, 0.25 + env.night * 0.2);
    var lh = rd.lighthouse;
    if (lh) {
      var glow = Math.max(env.night, env.mist * 0.45);
      lh.lamp.emissiveIntensity = 0.3 + glow * 2.5;
      lh.beam.visible = glow > 0.05;
      lh.beamMat.opacity = glow * 0.22;
      lh.beam.rotation.y = time * 0.6;
    }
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
    LIGHTING: LIGHTING, SEA: SEA, HEIGHT: HEIGHT, progressOf: progressOf,
    env: function () { return liveEnv; }
  };
  (window.EE = window.EE || {}).world3d = api;
})();
