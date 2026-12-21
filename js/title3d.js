// title3d.js: the 3D scene behind the title menu. HMS Victory leads the
// British line at golden hour, trading broadsides with a French and Spanish
// line against the setting sun, while the camera circles her slowly.
// Own small scene and WebGL renderer on #title3d; runs only while the title
// screen shows. Ships come from towers3d (Victory) and ships3d (the enemy),
// so better models appear here for free.
//   - sky: a dome with a golden-hour gradient, sun disc and drifting clouds;
//     the same sky function colours the sea's reflections and horizon.
//   - sea: Gerstner swell on a mesh that is densest near the ships, per-pixel
//     ripples, sun glitter, light through the crests, crest foam and wakes.
//     seaHeight() is its JS twin, so the ships ride the water drawn.
//   - life: rippling broadsides with muzzle flashes, smoke that drifts aft,
//     shot splashes, distant booms (audio), gulls, a signal hoist on Victory.
// Browser only; does nothing when WebGL or Three.js is missing.
(function () {
  "use strict";
  var EE = window.EE;

  var t3 = null;

  // ---------- look ----------

  var SUN = [-0.82, 0.075, -0.6];   // low in the west, beyond the enemy line
  var COLORS = {
    zenith: 0x2a4a7c, mid: 0x8aa7c4, horizon: 0xf6b66e, haze: 0xf0cc98, glow: 0xff9a40,
    sunCol: 0xffe2b0, cloudLit: 0xffd59a, cloudShade: 0x6a5a6e,
    deep: 0x0b2a44, scatter: 0x2a8c8c, foam: 0xfff4e2,
    smoke: 0xcfc4b4, smokeShade: 0x55525e
  };
  var DRIFT_SPEED = 0.32; // how fast the fleet sails (the water flows past)

  // Swell: [dirX, dirZ, k (2π/λ), amplitude, steepness]. Shared by the vertex
  // shader, the fragment normals and seaHeight().
  var WAVES = [
    [0.94, 0.34, 1.05, 0.075, 0.55],
    [0.5, 0.87, 1.8, 0.035, 0.5],
    [0.96, -0.28, 3.1, 0.014, 0.45]
  ];
  function omega(k) { return Math.sqrt(9.8 * k) * 0.42; }

  function seaHeight(x, z, time) {
    var px = x + time * DRIFT_SPEED, h = 0;
    for (var i = 0; i < WAVES.length; i++) {
      var w = WAVES[i], len = Math.hypot(w[0], w[1]);
      h += w[3] * Math.sin(w[2] * (px * w[0] + z * w[1]) / len - omega(w[2]) * time);
    }
    return h;
  }

  function waveGLSL() {
    var g = "", s = "";
    WAVES.forEach(function (w) {
      var len = Math.hypot(w[0], w[1]);
      var d = "vec2(" + (w[0] / len).toFixed(4) + ", " + (w[1] / len).toFixed(4) + ")";
      var args = d + ", " + w[2].toFixed(4) + ", " + w[3].toFixed(4) + ", " + omega(w[2]).toFixed(4);
      g += "  o += gerst(p, " + args + ", " + w[4].toFixed(3) + ");\n";
      s += "  sl += slope(p, " + args + ");\n";
    });
    return [
      "vec3 gerst(vec2 p, vec2 d, float k, float a, float w, float q) {",
      "  float ph = k * dot(d, p) - w * uTime; float c = cos(ph);",
      "  return vec3(d.x * q * a * c, a * sin(ph), d.y * q * a * c);",
      "}",
      "vec2 slope(vec2 p, vec2 d, float k, float a, float w) { return d * (a * k * cos(k * dot(d, p) - w * uTime)); }",
      "vec3 swell(vec2 p) { vec3 o = vec3(0.0);\n" + g + "  return o; }",
      "vec2 swellSlope(vec2 p) { vec2 sl = vec2(0.0);\n" + s + "  return sl; }"
    ].join("\n");
  }

  var SKY_GLSL = [
    "uniform vec3 uSun; uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uHaze; uniform vec3 uGlow;",
    "vec3 skyCol(vec3 d) {",
    "  float e = clamp(d.y, -0.05, 1.0);",
    "  vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.22, e));",
    "  c = mix(c, uZenith, smoothstep(0.18, 0.85, e));",
    "  float s = max(dot(d, uSun), 0.0);",
    "  float low = 1.0 - smoothstep(0.0, 0.5, e);",
    "  c += uGlow * (pow(s, 4.0) * 0.8 * (0.4 + 0.6 * low) + pow(s, 40.0) * 1.6);",
    "  c = mix(c, uHaze, exp(-max(e, 0.0) * 18.0) * 0.55);",
    "  return c;",
    "}"
  ].join("\n");

  // Noise comes from a small tiling texture made once (noiseTexture), far
  // cheaper per pixel than hashing several octaves in the shader.
  var NOISE_GLSL = [
    "uniform sampler2D uNoise;",
    "float fbm(vec2 p) { return texture2D(uNoise, p * 0.125).r; }"
  ].join("\n");

  // Tiling fractal value noise, 8 cells across at the coarsest octave.
  function noiseTexture() {
    var N = 256, data = new Uint8Array(N * N * 4), field = new Float32Array(N * N);
    var amp = 0.5, total = 0;
    for (var o = 0; o < 5; o++) {
      var cells = 8 << o, grid = new Float32Array(cells * cells), step = N / cells;
      for (var gi = 0; gi < grid.length; gi++) { var h = Math.sin(gi * 127.1 + o * 311.7) * 43758.5453; grid[gi] = h - Math.floor(h); }
      for (var y = 0; y < N; y++) {
        for (var x = 0; x < N; x++) {
          var fx = x / step, fy = y / step, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
          tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
          var x1 = (ix + 1) % cells, y1 = (iy + 1) % cells;
          var a = grid[iy * cells + ix], b = grid[iy * cells + x1], c = grid[y1 * cells + ix], d = grid[y1 * cells + x1];
          field[y * N + x] += amp * ((a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty);
        }
      }
      total += amp; amp *= 0.5;
    }
    for (var i = 0; i < N * N; i++) {
      var v = Math.round(field[i] / total * 255);
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
    }
    var tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  }

  var SKY_VERT = [
    "varying vec3 vDir;",
    "void main() {",
    "  vDir = normalize(position);",
    "  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
    "  gl_Position = p.xyww;", // on the far plane
    "}"
  ].join("\n");

  var SKY_FRAG = [
    "uniform float uTime; uniform vec3 uSunCol; uniform vec3 uCloudLit; uniform vec3 uCloudShade;",
    SKY_GLSL, NOISE_GLSL,
    "varying vec3 vDir;",
    "void main() {",
    "  vec3 d = normalize(vDir);",
    "  vec3 c = skyCol(d);",
    "  float s = max(dot(d, uSun), 0.0);",
    "  float up = max(d.y, 0.0);",
    // Clouds on a plane overhead: wispy bands, lit gold toward the sun.
    "  vec2 uv = d.xz / (up + 0.06) * 0.22 + vec2(uTime * 0.006, uTime * 0.002);",
    "  float n = fbm(uv * vec2(1.0, 2.6));",
    "  float cover = smoothstep(0.52, 0.82, n) * smoothstep(0.015, 0.12, up) * (1.0 - smoothstep(0.55, 0.9, up));",
    "  float lit = pow(s, 3.0);",
    "  vec3 cloud = mix(uCloudShade, uCloudLit, clamp(lit * 1.4 + (1.0 - smoothstep(0.55, 0.8, n)) * 0.45, 0.0, 1.0));",
    "  cloud += uGlow * pow(s, 12.0) * (1.0 - smoothstep(0.6, 0.85, n)) * 1.5;", // silver lining
    "  c = mix(c, cloud, cover * 0.88);",
    // The sun: a hot disc, softened where cloud covers it.
    "  float disc = smoothstep(0.99968, 0.99985, s);",
    "  c += (uSunCol * disc * 9.0 + uGlow * pow(s, 900.0) * 2.0) * (1.0 - cover * 0.8);",
    "  gl_FragColor = vec4(c, 1.0);",
    "  #include <tonemapping_fragment>",
    "  #include <colorspace_fragment>",
    "}"
  ].join("\n");

  var SEA_VERT = [
    "uniform float uTime; uniform float uDrift;",
    "WAVES_GLSL",
    "varying vec3 vWorld; varying vec2 vP; varying float vH;",
    "void main() {",
    "  vec4 world = modelMatrix * vec4(position, 1.0);",
    "  vec2 p = world.xz + vec2(uDrift, 0.0);",
    "  vec3 o = swell(p);",
    "  world.xyz += o;",
    "  vH = o.y; vP = p; vWorld = world.xyz;",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}"
  ].join("\n");

  var SEA_FRAG = [
    "uniform float uTime; uniform float uDrift;",
    "uniform vec3 uDeep; uniform vec3 uScatter; uniform vec3 uSunCol; uniform vec3 uFoam;",
    "uniform vec4 uShips[SHIPS];", // x, z, length, beam (all sail toward +x)
    SKY_GLSL, NOISE_GLSL, "WAVES_GLSL",
    "varying vec3 vWorld; varying vec2 vP; varying float vH;",
    "vec2 ripple(vec2 p, vec2 d, float k, float a, float w) { return d * (a * k * cos(k * dot(d, p) - w * uTime)); }",
    "void main() {",
    "  vec3 toCam = cameraPosition - vWorld;",
    "  float dist = length(toCam);",
    "  vec3 v = toCam / dist;",
    "  vec2 p = vP;",
    "  vec2 sl = swellSlope(p);",
    // Small ripples only in the normals, faded out with distance (no shimmer).
    "  float near = 1.0 - smoothstep(5.0, 32.0, dist);",
    "  vec2 r = ripple(p, vec2(0.80, 0.60), 6.3, 0.010, 7.8) + ripple(p, vec2(-0.45, 0.89), 9.1, 0.006, 9.4);",
    "  #ifndef LOW",
    "  r += ripple(p, vec2(0.99, -0.12), 13.7, 0.0035, 11.6) + ripple(p, vec2(0.28, -0.96), 19.0, 0.0022, 13.7)",
    "     + ripple(p, vec2(-0.85, -0.53), 27.0, 0.0014, 16.3) + ripple(p, vec2(0.6, 0.8), 37.0, 0.0009, 19.1);",
    "  #endif",
    "  sl += r * near;",
    "  vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y));",
    "  vec3 refl = reflect(-v, n); refl.y = abs(refl.y);",
    "  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);",
    // Body colour, with light through the crests when looking toward the sun.
    "  vec2 sunFlat = normalize(uSun.xz);",
    "  float back = pow(max(dot(-v.xz, sunFlat), 0.0), 2.0);",
    "  float crest = clamp(vH * 7.0 + 0.35, 0.0, 1.0);",
    "  vec3 water = uDeep + uScatter * crest * (0.18 + 0.55 * back);",
    "  vec3 col = mix(water, skyCol(refl), fres);",
    // Sun glitter: a hot narrow core and a broad golden sheen.
    "  float sd = max(dot(refl, uSun), 0.0);",
    "  col += uSunCol * (pow(sd, 900.0) * 60.0 + pow(sd, 90.0) * 1.2 + pow(sd, 12.0) * 0.12);",
    // Foam: crest caps, and the ships' bow waves and wakes.
    "  vec2 q = vP * vec2(1.0, 1.0);",
    "  float fn = fbm(q * 2.2);",
    "  float foam = smoothstep(0.62, 0.9, crest) * smoothstep(0.5, 0.75, fn) * 0.6;",
    "  vec2 w = vWorld.xz;",
    "  for (int i = 0; i < FOAM_SHIPS; i++) {",
    "    vec4 s = uShips[i];",
    "    if (s.z <= 0.0) continue;",
    "    vec2 lp = w - s.xy;",
    "    float hl = s.z * 0.5;",
    "    if (lp.x > hl * 1.5 || lp.x < -hl - 16.0 || abs(lp.y) > s.w + 3.5) continue;", // nowhere near this ship
    // Hull ring: an ellipse just bigger than the hull, strongest at the bow.
    "    float e = length(vec2(lp.x / (hl * 1.05), lp.y / (s.w * 0.62)));",
    "    float bow = smoothstep(-0.2, 1.0, lp.x / hl);",
    "    foam += (1.0 - smoothstep(0.95, 1.25 + bow * 0.25, e)) * (0.35 + 0.65 * bow) * smoothstep(0.35, 0.6, fbm(vec2(lp.x * 3.0 - uDrift * 3.0, lp.y * 7.0)) + 0.15);",
    // Wake: a widening, fading band astern, streaked along the course.
    "    float aft = -lp.x - hl * 0.8;",
    "    if (aft > 0.0) {",
    "      float width = s.w * 0.45 + aft * 0.16;",
    "      float band = 1.0 - smoothstep(width * 0.55, width, abs(lp.y));",
    "      float edge = smoothstep(width * 0.6, width * 0.95, abs(lp.y)) * band;",
    "      float streak = fbm(vec2(vP.x * 1.6, lp.y * 9.0));",
    "      float fade = exp(-aft * 0.16);",
    "      foam += (band * 0.45 + edge * 0.9) * smoothstep(0.35, 0.7, streak) * fade;",
    "    }",
    "  }",
    "  foam = clamp(foam, 0.0, 1.0) * near;",
    "  float sunLit = 0.55 + 0.45 * max(dot(n, uSun), 0.0);",
    "  col = mix(col, uFoam * sunLit, foam);",
    // Into the haze at the horizon: the sky's own colour in that direction.
    "  vec3 hor = normalize(vec3(-v.x, 0.0, -v.z));",
    "  #ifdef LOW",
    "  col = mix(col, uHaze, smoothstep(22.0, 95.0, dist));",
    "  #else",
    "  col = mix(col, skyCol(hor), smoothstep(22.0, 95.0, dist));",
    "  #endif",
    "  gl_FragColor = vec4(col, 1.0);",
    "  #include <tonemapping_fragment>",
    "  #include <colorspace_fragment>",
    "}"
  ].join("\n");

  // Smoke, spray and muzzle flashes, as points with per-particle size and alpha.
  var PUFF_VERT = [
    "attribute float aSize; attribute float aAlpha; attribute float aTone; attribute float aSpin;",
    "uniform float uScale;",
    "varying float vAlpha; varying float vTone; varying float vSpin;",
    "void main() {",
    "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
    "  gl_PointSize = aSize * uScale / max(0.1, -mv.z);",
    "  vAlpha = aAlpha; vTone = aTone; vSpin = aSpin;",
    "  gl_Position = projectionMatrix * mv;",
    "}"
  ].join("\n");
  var PUFF_FRAG = [
    "uniform sampler2D uTex; uniform vec3 uSmoke; uniform vec3 uShade; uniform vec3 uSpray; uniform vec3 uHot; uniform float uAdd;",
    "varying float vAlpha; varying float vTone; varying float vSpin;",
    "void main() {",
    "  vec2 c = gl_PointCoord - 0.5;",
    "  float cs = cos(vSpin), sn = sin(vSpin);",
    "  vec2 uv = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) + 0.5;",
    "  vec4 t = texture2D(uTex, uv);",
    "  vec3 smoke = mix(uShade, uSmoke, clamp(1.0 - gl_PointCoord.y * 0.9 + t.r * 0.3, 0.0, 1.0));",
    "  vec3 col = vTone < 1.0 ? mix(smoke, uSpray, vTone) : uHot * (vTone - 0.5);",
    "  float a = t.a * vAlpha;",
    "  if (a < 0.004) discard;",
    "  gl_FragColor = uAdd > 0.5 ? vec4(col * a, 1.0) : vec4(col, a);",
    "  #include <tonemapping_fragment>",
    "  #include <colorspace_fragment>",
    "}"
  ].join("\n");

  function puffTexture() {
    var c = document.createElement("canvas");
    c.width = c.height = 64;
    var g = c.getContext("2d");
    var rnd = 0.37;
    function r() { rnd = (rnd * 9301 + 49297) % 233280 / 233280; return rnd; }
    for (var i = 0; i < 14; i++) { // lumpy cloud from overlapping soft blobs
      var a = r() * Math.PI * 2, d = r() * 12, x = 32 + Math.cos(a) * d, y = 32 + Math.sin(a) * d, rad = 10 + r() * 12;
      var grad = g.createRadialGradient(x, y, 0, x, y, rad);
      var shade = Math.round(200 + r() * 55);
      grad.addColorStop(0, "rgba(" + shade + "," + shade + "," + shade + ",0.6)");
      grad.addColorStop(1, "rgba(" + shade + "," + shade + "," + shade + ",0)");
      g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
    }
    return new THREE.CanvasTexture(c);
  }

  // Popham's code flags for Victory's hoist.
  var HOIST = [["#c8282d", "#f4ecd6", "cross"], ["#1f3a7a", "#f4ecd6", "border"], ["#e8c547", "#1f3a7a", "diag"],
    ["#f4ecd6", "#c8282d", "quarter"], ["#1f3a7a", "#e8c547", "stripe"], ["#c8282d", "#e8c547", "diag"],
    ["#f4ecd6", "#1f3a7a", "cross"], ["#e8c547", "#c8282d", "border"], ["#1f3a7a", "#f4ecd6", "quarter"]];

  function flagTexture(f) {
    var c = document.createElement("canvas");
    c.width = 32; c.height = 24;
    var g = c.getContext("2d");
    g.fillStyle = f[0]; g.fillRect(0, 0, 32, 24);
    g.fillStyle = f[1];
    if (f[2] === "cross") { g.fillRect(12, 0, 8, 24); g.fillRect(0, 8, 32, 8); }
    else if (f[2] === "border") { g.fillRect(0, 0, 32, 24); g.fillStyle = f[0]; g.fillRect(6, 6, 20, 12); }
    else if (f[2] === "diag") { g.beginPath(); g.moveTo(32, 0); g.lineTo(32, 24); g.lineTo(0, 24); g.fill(); }
    else if (f[2] === "quarter") { g.fillRect(16, 0, 16, 12); g.fillRect(0, 12, 16, 12); }
    else { g.fillRect(11, 0, 10, 24); }
    var tex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // ---------- building ----------

  function warpedSea(seg, extent) {
    // A grid whose cells are small near the ships and grow toward the horizon.
    var g = new THREE.PlaneGeometry(2, 2, seg, seg).rotateX(-Math.PI / 2);
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), z = pos.getZ(i);
      pos.setXYZ(i, Math.sign(x) * Math.pow(Math.abs(x), 1.8) * extent, 0, Math.sign(z) * Math.pow(Math.abs(z), 1.8) * extent);
    }
    g.computeBoundingSphere();
    return g;
  }

  function col(hex) { return new THREE.Color(hex); }

  // Low quality: fewer ripples, foam round the two nearest ships only, plain haze.
  function seaDefines(high, ships) { return high ? { SHIPS: ships, FOAM_SHIPS: ships } : { SHIPS: ships, FOAM_SHIPS: 2, LOW: 1 }; }

  function fakeShip(type, id, angle) {
    var def = (EE.enemies && EE.enemies.ENEMY_TYPES[type]) || {};
    return { id: id, type: type, x: 0, y: 0, angle: angle, hp: def.hp || 100, maxHp: def.hp || 100, raider: false };
  }

  function addHoist(body) {
    // A line of signal flags from Victory's main truck down to the taffrail.
    var top = [0.0, 1.58, 0], foot = [-0.72, 0.36, 0], n = 9, flags = [];
    var geo = new THREE.PlaneGeometry(0.075, 0.055);
    for (var i = 0; i < n; i++) {
      var f = (i + 0.5) / n;
      var sag = Math.sin(f * Math.PI) * 0.06;
      var m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: flagTexture(HOIST[(i * 4 + 3) % HOIST.length]), side: THREE.DoubleSide, fog: true }));
      m.position.set(top[0] + (foot[0] - top[0]) * f, top[1] + (foot[1] - top[1]) * f - sag - 0.03, 0);
      m.rotation.z = Math.atan2(foot[1] - top[1], foot[0] - top[0]) + Math.PI;
      body.add(m);
      flags.push(m);
    }
    var line = new THREE.BufferGeometry();
    var pts = [];
    for (var j = 0; j <= 12; j++) {
      var g = j / 12;
      pts.push(top[0] + (foot[0] - top[0]) * g, top[1] + (foot[1] - top[1]) * g - Math.sin(g * Math.PI) * 0.06, 0);
    }
    line.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    body.add(new THREE.Line(line, new THREE.LineBasicMaterial({ color: 0x2a2018 })));
    return flags;
  }

  function makeGull() {
    var g = new THREE.Group();
    var mat = new THREE.MeshLambertMaterial({ color: 0xf4f1ea, side: THREE.DoubleSide });
    var wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, -0.035, 0, 0.11, 0.03, 0, 0.02, 0.03, 0, 0.02, -0.035, 0, 0.11, -0.01, 0, 0.13], 3));
    wingGeo.computeVertexNormals();
    var l = new THREE.Mesh(wingGeo, mat), r = new THREE.Mesh(wingGeo, mat);
    r.scale.z = -1;
    var body = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.07, 4).rotateZ(-Math.PI / 2), mat);
    g.add(l); g.add(r); g.add(body);
    g.userData.wings = [l, r];
    return g;
  }

  function build(canvas) {
    var quality = EE.render3d ? EE.render3d.loadQuality() : "high";
    var high = quality === "high";
    var gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: high });
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 0.95;
    gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.5 : 1));
    var scene = new THREE.Scene();
    scene.fog = new THREE.Fog(COLORS.haze, 22, 90);
    var camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 400);

    var sunDir = new THREE.Vector3(SUN[0], SUN[1], SUN[2]).normalize();
    scene.add(new THREE.HemisphereLight(0xa8c0e0, 0x3a4a58, 1.25));
    var sun = new THREE.DirectionalLight(0xffc27e, 2.7);
    sun.position.copy(sunDir).multiplyScalar(30);
    scene.add(sun);
    var fill = new THREE.DirectionalLight(0x9fb4d8, 0.7); // cool light off the eastern sky
    fill.position.set(6, 4, 8);
    scene.add(fill);

    var skyU = {
      uSun: { value: sunDir }, uZenith: { value: col(COLORS.zenith) }, uMid: { value: col(COLORS.mid) },
      uHorizon: { value: col(COLORS.horizon) }, uHaze: { value: col(COLORS.haze) }, uGlow: { value: col(COLORS.glow) }
    };
    var time = { value: 0 }, drift = { value: 0 }, noise = { value: noiseTexture() };

    var sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
      uniforms: Object.assign({ uTime: time, uNoise: noise, uSunCol: { value: col(COLORS.sunCol) }, uCloudLit: { value: col(COLORS.cloudLit) }, uCloudShade: { value: col(COLORS.cloudShade) } }, skyU)
    }));
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    scene.add(sky);

    var SHIPS = 6;
    var shipU = [];
    for (var i = 0; i < SHIPS; i++) shipU.push(new THREE.Vector4(0, 0, 0, 0));
    var seaMat = new THREE.ShaderMaterial({
      vertexShader: SEA_VERT.replace("WAVES_GLSL", waveGLSL()),
      fragmentShader: SEA_FRAG.replace("WAVES_GLSL", waveGLSL()),
      defines: seaDefines(high, SHIPS),
      uniforms: Object.assign({
        uTime: time, uDrift: drift, uNoise: noise, uShips: { value: shipU },
        uDeep: { value: col(COLORS.deep) }, uScatter: { value: col(COLORS.scatter) },
        uSunCol: { value: col(COLORS.sunCol) }, uFoam: { value: col(COLORS.foam) }
      }, skyU)
    });
    var sea = new THREE.Mesh(warpedSea(high ? 256 : 128, 160), seaMat);
    sea.frustumCulled = false;
    scene.add(sea);

    var t = {
      gl: gl, scene: scene, camera: camera, sea: sea, sky: sky, canvas: canvas, quality: quality,
      time: 0, raf: 0, last: 0, w: 0, h: 0, uTime: time, uDrift: drift, shipU: shipU,
      ships: [], gulls: [], puffs: [], mouse: { x: 0, y: 0, sx: 0, sy: 0 }, sunDir: sunDir
    };

    // The British line: Victory leads, a second three-decker astern.
    addVictory(t, { x: 0, z: 0, scale: 1.4, level: 3, side: -1, hero: true, hoist: true, first: 2.2 });
    addVictory(t, { x: -10.5, z: 1.0, scale: 1.3, level: 2, side: -1, first: 6.5 });
    // The enemy line, further off toward the sun.
    [{ type: "liner", x: -3.5, z: -8.5, id: 900, first: 4.2 }, { type: "liner", x: 3.2, z: -9.2, id: 901, first: 9 },
      { type: "liner", x: 9.5, z: -8.8, id: 902, first: 13 }, { type: "gunboat", x: -9.5, z: -7.5, id: 903, first: 0 }].forEach(function (s) {
      addEnemy(t, s);
    });

    for (var gI = 0; gI < (high ? 6 : 3); gI++) {
      var gull = makeGull();
      gull.userData.phase = gI * 1.7;
      gull.userData.r = 1.6 + (gI % 3) * 0.9;
      gull.userData.h = 2.1 + (gI % 2) * 0.6 + gI * 0.08;
      gull.userData.speed = 0.35 + (gI % 3) * 0.08;
      gull.userData.cx = -0.6 + gI * 0.3;
      scene.add(gull);
      t.gulls.push(gull);
    }

    buildPuffs(t);
    window.addEventListener("pointermove", function (ev) {
      t.mouse.x = (ev.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      t.mouse.y = (ev.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    });
    return t;
  }

  function addVictory(t, s) {
    if (!EE.towers3d) return;
    try {
      var tower = { type: "victory", level: s.level, angle: 0, heading: 0, id: 800 + t.ships.length, x: s.x, y: s.z, cooldown: 0, reload: 1 };
      var obj = EE.towers3d.create(tower);
      obj.scale.setScalar(s.scale);
      obj.position.set(s.x, 0, s.z);
      t.scene.add(obj);
      var flags = s.hoist ? addHoist(obj.userData.body) : [];
      t.ships.push({
        kind: "victory", obj: obj, tower: tower, x: s.x, z: s.z, len: 1.5 * s.scale, beam: 0.42 * s.scale,
        gunY: 0.1 * s.scale, side: s.side, next: s.first, hoist: flags, kick: 0, hero: !!s.hero, seed: t.ships.length * 1.3
      });
    } catch (err) { /* left out if the model can't be built */ }
  }

  function addEnemy(t, s) {
    if (!EE.ships3d) return;
    try {
      var e = fakeShip(s.type, s.id, 0);
      var obj = EE.ships3d.create(s.type, e, { battleId: "trafalgar" });
      obj.userData.heading = 0;
      obj.userData.seaFn = seaHeight;
      obj.scale.multiplyScalar(s.type === "liner" ? 1.55 : 1.4);
      var box = new THREE.Box3().setFromObject(obj);
      var len = Math.max(0.5, (box.max.x - box.min.x) * 0.8);
      var holder = new THREE.Group();
      holder.position.set(s.x, 0, s.z);
      holder.add(obj);
      t.scene.add(holder);
      t.ships.push({
        kind: "enemy", obj: obj, holder: holder, e: e, x: s.x, z: s.z, len: len, beam: len * 0.27,
        gunY: 0.09, side: 1, next: s.first || 5, seed: s.id, big: s.type === "liner"
      });
    } catch (err) { /* left out if the model can't be built */ }
  }

  // ---------- smoke, spray and flashes ----------

  var MAX_PUFFS = 420;

  function buildPuffs(t) {
    var tex = puffTexture();
    function points(additive) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MAX_PUFFS * 3), 3));
      ["aSize", "aAlpha", "aTone", "aSpin"].forEach(function (n) { geo.setAttribute(n, new THREE.BufferAttribute(new Float32Array(MAX_PUFFS), 1)); });
      geo.setDrawRange(0, 0);
      var mat = new THREE.ShaderMaterial({
        vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, transparent: true, depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uTex: { value: tex }, uScale: { value: 400 }, uAdd: { value: additive ? 1 : 0 },
          uSmoke: { value: col(COLORS.smoke) }, uShade: { value: col(COLORS.smokeShade) },
          uSpray: { value: col(0xf6f2ea) }, uHot: { value: new THREE.Color(5.0, 2.6, 0.9) }
        }
      });
      var p = new THREE.Points(geo, mat);
      p.frustumCulled = false;
      t.scene.add(p);
      return { points: p, list: [] };
    }
    t.smoke = points(false);
    t.flash = points(true);
  }

  function emit(pool, p) {
    if (pool.list.length >= MAX_PUFFS) pool.list.shift();
    pool.list.push(p);
  }

  function rand(a, b) { return a + Math.random() * (b - a); }

  // One ship's broadside: a ripple of guns along her side, smoke rolling out,
  // splashes short of the enemy a moment later, and a boom.
  function broadside(t, s) {
    var guns = s.kind === "victory" ? 11 : (s.big ? 8 : 3);
    var sx = s.side;
    for (var g = 0; g < guns; g++) {
      var u = guns === 1 ? 0 : -0.38 + 0.76 * g / (guns - 1);
      var delay = (s.kind === "victory" ? 0.07 : 0.1) * (sx < 0 ? guns - 1 - g : g) + rand(0, 0.04);
      var gx = s.x + u * s.len, gz = s.z + sx * s.beam * 0.55, gy = s.gunY + (s.kind === "victory" ? seaHeight(s.x, s.z, t.time) : 0);
      emit(t.flash, { x: gx, y: gy, z: gz + sx * 0.06, vx: 0, vy: 0, vz: sx * 0.6, age: -delay, life: 0.16, size0: 0.5, size1: 0.9, tone: 1.6, alpha: 1, spin: rand(0, 6) });
      for (var k = 0; k < (t.quality === "high" ? 3 : 2); k++) {
        emit(t.smoke, {
          x: gx + rand(-0.05, 0.05), y: gy + rand(0, 0.05), z: gz, vx: rand(-0.1, 0.1), vy: rand(0.05, 0.18), vz: sx * rand(0.6, 1.6),
          drag: 1.4, age: -delay - k * 0.03, life: rand(9, 14), size0: 0.3, size1: rand(2.6, 4.2), tone: 0, alpha: 0.8, spin: rand(0, 6), spinV: rand(-0.15, 0.15), rise: 0.05
        });
      }
    }
    // Splashes short of the target line.
    var targetZ = s.z + sx * (Math.abs(s.z) > 4 ? 6.5 : 6);
    for (var j = 0; j < (s.big || s.kind === "victory" ? 5 : 2); j++) {
      var sxp = s.x + rand(-1.5, 1.5), szp = targetZ - sx * rand(0.6, 2.4), sd = 0.6 + j * 0.12 + rand(0, 0.2);
      for (var m = 0; m < 7; m++) {
        emit(t.smoke, { x: sxp + rand(-0.04, 0.04), y: 0.02, z: szp + rand(-0.04, 0.04), vx: rand(-0.12, 0.12), vy: rand(0.9, 1.6), vz: rand(-0.12, 0.12),
          gravity: 3.2, age: -sd, life: 0.9, size0: 0.12, size1: 0.35, tone: 0.95, alpha: 0.85, spin: rand(0, 6) });
      }
    }
    if (s.kind === "victory") s.kick = 1;
    boom(t, s);
  }

  function boom(t, s) {
    var a = EE.audio;
    if (!a || !a.play) return;
    var cam = t.camera.position;
    var dist = Math.hypot(s.x - cam.x, s.z - cam.z);
    var v = new THREE.Vector3(s.x, 0.3, s.z).project(t.camera);
    var eng = a.engine && a.engine();
    var cols = (eng && eng.mapCols) || 20;
    var x = (Math.max(-1, Math.min(1, v.x)) + 1) / 2 * cols;
    var gain = Math.max(0.12, 0.75 / (1 + dist * 0.14));
    setTimeout(function () {
      if (t3 === t && t.raf) try { a.play("broadside", { x: x, gain: gain }); } catch (err) { /* sound is optional */ }
    }, Math.min(900, dist * 45));
  }

  function updatePuffs(t, dt) {
    var wind = { x: -DRIFT_SPEED - 0.12, z: -0.05 }; // the air flows aft past the fleet
    [t.smoke, t.flash].forEach(function (pool) {
      var geo = pool.points.geometry, pos = geo.attributes.position.array, size = geo.attributes.aSize.array,
        alpha = geo.attributes.aAlpha.array, tone = geo.attributes.aTone.array, spin = geo.attributes.aSpin.array;
      var n = 0;
      pool.list = pool.list.filter(function (p) {
        p.age += dt;
        if (p.age >= p.life) return false;
        if (p.age < 0) return true;
        var f = p.age / p.life;
        if (p.gravity) { p.vy -= p.gravity * dt; }
        else if (p.drag) {
          var dk = Math.exp(-p.drag * dt);
          p.vx = wind.x + (p.vx - wind.x) * dk; p.vz = wind.z + (p.vz - wind.z) * dk;
          p.vy = (p.rise || 0) + (p.vy - (p.rise || 0)) * dk;
        }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.gravity && p.y < 0) { p.y = 0; p.age = p.life; }
        if (p.spinV) p.spin += p.spinV * dt;
        var grow = 1 - Math.pow(1 - f, 2.5);
        pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
        size[n] = p.size0 + (p.size1 - p.size0) * grow;
        alpha[n] = p.alpha * (p.tone >= 1 ? 1 - f : Math.min(1, p.age * 6) * Math.pow(1 - f, 1.6));
        tone[n] = p.tone; spin[n] = p.spin;
        n++;
        return true;
      });
      geo.setDrawRange(0, n);
      ["position", "aSize", "aAlpha", "aTone", "aSpin"].forEach(function (k) { geo.attributes[k].needsUpdate = true; });
    });
  }

  // ---------- each frame ----------

  function resize(t) {
    var w = window.innerWidth, h = window.innerHeight;
    if (w === t.w && h === t.h) return;
    t.w = w; t.h = h;
    t.gl.setSize(w, h, false);
    t.camera.aspect = w / h;
    // On a wide window, frame the ship right of centre, clear of the menu.
    if (w > 900) t.camera.setViewOffset(w, h, -w * 0.12, 0, w, h);
    else t.camera.clearViewOffset();
    t.camera.updateProjectionMatrix();
    var scale = h * t.gl.getPixelRatio() / (2 * Math.tan(t.camera.fov * Math.PI / 360));
    t.smoke.points.material.uniforms.uScale.value = scale;
    t.flash.points.material.uniforms.uScale.value = scale;
  }

  function frame(now) {
    var t = t3;
    if (!t || !t.raf) return;
    var dt = Math.min(0.05, t.last ? (now - t.last) / 1000 : 0.016);
    t.last = now;
    t.time += dt;
    render(t, dt, true);
    t.raf = requestAnimationFrame(frame);
  }

  function updateShips(t, dt, live) {
    var time = t.time;
    t.ships.forEach(function (s, i) {
      if (live) {
        s.next -= dt;
        if (s.next <= 0) { broadside(t, s); s.next = s.kind === "victory" ? rand(9, 14) : rand(8, 16); }
      }
      if (s.kind === "victory") {
        try { EE.towers3d.update(s.obj, s.tower, dt, time); } catch (err) { /* keep sailing */ }
        var body = s.obj.userData.body, L = s.len / s.obj.scale.x;
        s.kick = Math.max(0, s.kick - dt * 1.2);
        var hb = seaHeight(s.x + s.len * 0.45, s.z, time), hs = seaHeight(s.x - s.len * 0.45, s.z, time);
        var hp = seaHeight(s.x, s.z - s.beam * 0.6, time), hst = seaHeight(s.x, s.z + s.beam * 0.6, time);
        body.position.y = ((hb + hs + hp + hst) / 4) / s.obj.scale.x - 0.02;
        body.rotation.z = Math.atan2(hb - hs, s.len * 0.9) * 0.9;
        // Heel to the breeze, roll with the swell, and lurch from her own broadside.
        body.rotation.x = Math.atan2(hst - hp, s.beam * 1.2) * 0.8 + 0.035 + Math.sin(time * 0.9 + s.seed) * 0.012 - Math.sin(s.kick * Math.PI) * 0.03 * s.side;
        s.hoist.forEach(function (f, j) { f.rotation.y = Math.sin(time * 4.2 + j * 0.9) * 0.45; f.rotation.x = Math.sin(time * 6.1 + j) * 0.12; });
        void L;
      } else {
        s.e.x = s.x; s.e.y = s.z;
        try { EE.ships3d.update(s.obj, s.e, dt, time); } catch (err) { /* keep sailing */ }
        s.obj.position.set(0, 0, 0);
      }
      if (i < t.shipU.length) t.shipU[i].set(s.x, s.z, s.len, s.beam);
    });
  }

  function updateGulls(t) {
    var time = t.time;
    t.gulls.forEach(function (g) {
      var u = g.userData, a = time * u.speed + u.phase;
      g.position.set(u.cx + Math.cos(a) * u.r, u.h + Math.sin(a * 2.3) * 0.12, Math.sin(a) * u.r * 0.7);
      g.rotation.set(0, -(a + Math.PI / 2), Math.sin(a) * 0.25);
      var flap = Math.sin(time * 9 + u.phase * 3);
      var glide = (Math.sin(time * 0.7 + u.phase) > 0.2) ? 0.15 : 1; // glide some of the time
      u.wings[0].rotation.x = flap * 0.5 * glide;
      u.wings[1].rotation.x = -flap * 0.5 * glide;
    });
  }

  function updateCamera(t, dt) {
    var time = t.time, m = t.mouse;
    m.sx += (m.x - m.sx) * Math.min(1, dt * 2);
    m.sy += (m.y - m.sy) * Math.min(1, dt * 2);
    // A slow arc round Victory's near side, from bow quarter to stern quarter
    // and back, low over the water, breathing in and out.
    var a = 1.45 + Math.sin(time * 0.035 - 0.95) * 1.05 + m.sx * 0.08;
    var r = 6.8 + Math.sin(time * 0.05) * 0.9;
    var y = 1.1 + Math.sin(time * 0.037 + 1.2) * 0.35 - m.sy * 0.15;
    var cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    y += seaHeight(cx, cz, time) * 0.35; // as if from a boat on the swell
    t.camera.position.set(cx, Math.max(0.35, y), cz);
    t.camera.up.set(Math.sin(time * 0.6) * 0.008, 1, 0);
    t.camera.lookAt(0.15, 1.3 + m.sy * 0.05, 0);
  }

  function render(t, dt, live) {
    resize(t);
    t.uTime.value = t.time;
    t.uDrift.value = t.time * DRIFT_SPEED;
    updateCamera(t, dt);
    t.sky.position.copy(t.camera.position);
    updateShips(t, dt, live);
    updateGulls(t);
    updatePuffs(t, dt);
    t.gl.render(t.scene, t.camera);
  }

  function available() {
    return !!(window.THREE && EE.render && EE.render.want3d && EE.render.want3d());
  }

  function start(canvas) {
    if (!canvas || !available()) { if (canvas) canvas.hidden = true; return false; }
    try {
      if (!t3 || t3.canvas !== canvas) t3 = build(canvas);
    } catch (err) {
      console.warn("Title flyover unavailable:", err && err.message);
      canvas.hidden = true;
      return false;
    }
    canvas.hidden = false;
    var screen = canvas.parentNode;
    if (screen) screen.classList.add("has-3d");
    if (!t3.raf) { t3.last = 0; t3.raf = requestAnimationFrame(frame); }
    return true;
  }

  function stop() {
    if (t3 && t3.raf) { cancelAnimationFrame(t3.raf); t3.raf = 0; }
  }

  // Graphics quality changed: adjust in place (a canvas keeps its first
  // WebGL context, so the renderer itself is kept).
  function setQuality(q) {
    if (!t3) return;
    var high = q !== "low";
    t3.quality = high ? "high" : "low";
    t3.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.5 : 1));
    t3.sea.geometry.dispose();
    t3.sea.geometry = warpedSea(high ? 256 : 128, 160);
    var sd = t3.sea.material.defines;
    t3.sea.material.defines = seaDefines(high, sd.SHIPS);
    t3.sea.material.needsUpdate = true;
    t3.w = 0; // resize on the next frame
  }

  // Draws one frame at a given time (for checks and screenshots). With
  // `warm`, steps the scene up to that time so smoke and broadsides show.
  function renderAt(time, warm) {
    if (!t3) return;
    if (warm) {
      var from = Math.max(0, time - warm);
      t3.time = from;
      while (t3.time < time) { t3.time += 1 / 30; updateShips(t3, 1 / 30, true); updatePuffs(t3, 1 / 30); }
    }
    t3.time = time;
    render(t3, 0.016, false);
  }

  var api = {
    start: start, stop: stop, setQuality: setQuality, renderAt: renderAt, seaHeight: seaHeight, WAVES: WAVES,
    isRunning: function () { return !!(t3 && t3.raf); }
  };
  (window.EE = window.EE || {}).title3d = api;
})();
