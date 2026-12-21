// title3d.js: the scene behind the title menu, composed like a Romantic
// painting of Trafalgar. Seen from a boat low on the swell: HMS Victory on
// the right at her stern quarter, the hoist flying, the French and Spanish
// line hazed against a low sun under storm clouds, Collingwood's column
// engaged far off to the left, Cape Trafalgar on the horizon and a shore
// battery on its rock in the foreground.
// Own scene, renderer and models (titlemodels3d.js) on #title3d, so nothing
// here touches a battle; it runs only while the title shows.
//   - sky: gradient, sun, a storm deck lit gold from below, low streaks
//     across the sun, faint rays; the same colours make the sea's horizon
//     and the models' haze, so everything melts into one atmosphere.
//   - sea: Gerstner swell (seaHeight() is its JS twin), ripples near by, a
//     golden path to the sun, foam at the hulls, wakes and on the rocks.
//   - life: Victory's rolling broadside now and then, distant gunfire and
//     smoke banks drifting downwind, splashes, gulls, slowly moving clouds.
//   - High quality renders to an HDR target and adds bloom, tone mapping,
//     a warm grade, vignette and grain; Low draws straight to the screen.
// Browser only; does nothing when WebGL or Three.js is missing.
(function () {
  "use strict";
  var EE = window.EE;
  var THREE = window.THREE;

  var t3 = null;
  var M = function () { return EE.titleModels; };

  // ---------- look ----------

  var SUN = [-0.03, 0.058, -0.99];   // a little left of the view, just above the sea
  var WIND = [-0.78, -0.62];         // where the air goes (smoke, flags, sails)
  var WIND_SPEED = 0.9;
  var COL = {
    zenith: [0.035, 0.05, 0.09], mid: [0.2, 0.22, 0.27], horWarm: [1.35, 0.6, 0.2], horCool: [0.3, 0.31, 0.35],
    glow: [1.9, 0.72, 0.2], sun: [6.0, 4.2, 2.4],
    cloudDark: [0.06, 0.065, 0.085], cloudMid: [0.22, 0.2, 0.22], cloudLit: [1.4, 0.66, 0.24],
    deep: [0.012, 0.03, 0.05], scatter: [0.04, 0.12, 0.12], foam: [0.95, 0.9, 0.8]
  };
  function v3(a) { return new THREE.Vector3(a[0], a[1], a[2]); }
  function c3(a) { return new THREE.Color(a[0], a[1], a[2]); }

  // Swell: [dirX, dirZ, k (2π/λ), amplitude, steepness]. Shared by the vertex
  // shader, the fragment normals and seaHeight().
  var WAVES = [
    [0.28, 0.96, 0.4, 0.17, 0.5],
    [-0.35, 0.94, 0.72, 0.075, 0.5],
    [0.7, 0.71, 1.35, 0.03, 0.45],
    [0.05, 1.0, 2.6, 0.012, 0.4]
  ];
  function omega(k) { return Math.sqrt(9.8 * k) * 0.55; }

  function seaHeight(x, z, time) {
    var h = 0;
    for (var i = 0; i < WAVES.length; i++) {
      var w = WAVES[i], len = Math.hypot(w[0], w[1]);
      h += w[3] * Math.sin(w[2] * (x * w[0] + z * w[1]) / len - omega(w[2]) * time);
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

  // The sky's colour without clouds: used by the dome, the sea's reflections
  // and the horizon haze, so they all agree.
  var SKY_GLSL = [
    "uniform vec3 uSun; uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorWarm; uniform vec3 uHorCool; uniform vec3 uGlow;",
    "vec3 skyCol(vec3 d) {",
    "  float e = clamp(d.y, -0.05, 1.0);",
    "  vec2 sf = normalize(uSun.xz); vec2 df = normalize(d.xz + 1e-5);",
    "  float az = pow(dot(sf, df) * 0.5 + 0.5, 14.0);",
    "  vec3 hor = mix(uHorCool, uHorWarm, az);",
    "  vec3 c = mix(hor, uMid, smoothstep(0.0, 0.16, e));",
    "  c = mix(c, uZenith, smoothstep(0.12, 0.6, e));",
    "  float s = max(dot(d, uSun), 0.0);",
    "  c += uGlow * (pow(s, 18.0) * 0.45 + pow(s, 120.0) * 1.0 + pow(s, 900.0) * 2.2) * (0.35 + 0.65 * smoothstep(0.35, 0.0, e));",
    "  return c;",
    "}"
  ].join("\n");

  var NOISE_GLSL = [
    "uniform sampler2D uNoise;",
    "float nz(vec2 p) { return texture2D(uNoise, p).r; }",
    "float nz2(vec2 p) { return texture2D(uNoise, p).g; }"
  ].join("\n");

  // Tiling fractal value noise in two channels (two different fields).
  function noiseTexture() {
    var N = 256, data = new Uint8Array(N * N * 4);
    function field(seed) {
      var out = new Float32Array(N * N), amp = 0.5, total = 0;
      for (var o = 0; o < 6; o++) {
        var cells = 4 << o, grid = new Float32Array(cells * cells), step = N / cells;
        for (var gi = 0; gi < grid.length; gi++) { var h = Math.sin(gi * 127.1 + o * 311.7 + seed * 74.7) * 43758.5453; grid[gi] = h - Math.floor(h); }
        for (var y = 0; y < N; y++) {
          for (var x = 0; x < N; x++) {
            var fx = x / step, fy = y / step, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
            tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
            var x1 = (ix + 1) % cells, y1 = (iy + 1) % cells;
            var a = grid[iy * cells + ix], b = grid[iy * cells + x1], c = grid[y1 * cells + ix], d = grid[y1 * cells + x1];
            out[y * N + x] += amp * ((a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty);
          }
        }
        total += amp; amp *= 0.5;
      }
      for (var i = 0; i < out.length; i++) out[i] /= total;
      return out;
    }
    var f1 = field(1), f2 = field(2);
    for (var i = 0; i < N * N; i++) {
      // Stretch the contrast: fbm sits near 0.5.
      data[i * 4] = Math.max(0, Math.min(255, Math.round(((f1[i] - 0.5) * 1.8 + 0.5) * 255)));
      data[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(((f2[i] - 0.5) * 1.8 + 0.5) * 255)));
      data[i * 4 + 2] = 0; data[i * 4 + 3] = 255;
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
    "  vDir = position;",
    "  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
    "  gl_Position = p.xyww;",
    "}"
  ].join("\n");

  var SKY_FRAG = [
    "uniform float uTime; uniform vec3 uSunCol; uniform vec3 uCloudDark; uniform vec3 uCloudMid; uniform vec3 uCloudLit;",
    SKY_GLSL, NOISE_GLSL,
    "varying vec3 vDir;",
    "float deck(vec2 uv, float t) {",
    // Billowing storm cloud: two noise fields warping each other, drifting slowly.
    "  vec2 w = vec2(nz(uv * 0.38 + vec2(t * 0.0021, 0.0)), nz2(uv * 0.38 - vec2(0.0, t * 0.0017))) - 0.5;",
    "  float n = nz(uv * 0.8 + w * 0.5 + vec2(t * 0.0035, t * 0.001)) * 0.6 + nz2(uv * 2.1 + w * 0.3 - vec2(t * 0.005, 0.0)) * 0.4;",
    "  return n;",
    "}",
    "void main() {",
    "  vec3 d = normalize(vDir);",
    "  vec3 c = skyCol(d);",
    "  float s = max(dot(d, uSun), 0.0);",
    "  float e = d.y;",
    "  float up = max(e, 0.0);",
    // Storm deck overhead, densest high up and to the left, breaking near the sun.
    "  vec2 uv = d.xz / (up + 0.085) * 0.32;",
    "  float n = deck(uv, uTime);",
    "  vec2 toSun = normalize(uSun.xz / (uSun.y + 0.085) * 0.32 - uv + 1e-4);",
    "  float nl = deck(uv + toSun * 0.03, uTime);",
    "  float cov = smoothstep(0.0, 0.2, up) * (0.62 + 0.38 * smoothstep(0.05, 0.5, up));",
    "  cov *= 1.0 - 0.55 * pow(s, 10.0) * (1.0 - smoothstep(0.06, 0.22, up));",
    "  float edge0 = 0.4 - 0.14 * smoothstep(0.1, 0.5, up) + 0.05 * d.x;",
    "  float dens = smoothstep(edge0, edge0 + 0.26, n) * cov;",
    "  float lit = clamp((n - nl) * 4.0 + 0.45, 0.0, 1.0);",
    "  float warm = pow(s, 14.0) * (1.0 - smoothstep(0.04, 0.3, up));",
    "  vec3 cloud = mix(uCloudDark, uCloudMid, lit * 0.7 + 0.3 * smoothstep(0.35, 0.0, up));",
    "  cloud += uCloudLit * (warm * (0.25 + 0.9 * lit) + pow(s, 60.0) * 1.4 * (1.0 - dens));",
    "  cloud += uGlow * 0.5 * pow(s, 8.0) * smoothstep(0.75, 0.0, dens) * (1.0 - smoothstep(0.0, 0.25, up));",
    "  c = mix(c, cloud, dens * 0.96);",
    // Rays fanning up from the sun through the gaps.
    "  vec3 r = normalize(d - uSun * dot(d, uSun) + 1e-5);",
    "  float ang = atan(r.y, dot(r, normalize(cross(uSun, vec3(0.0, 1.0, 0.0)))));",
    "  float rays = smoothstep(0.4, 0.9, nz(vec2(ang * 0.9, uTime * 0.004))) * pow(s, 9.0) * (1.0 - dens) * smoothstep(-0.01, 0.12, e - uSun.y + 0.04);",
    "  c += uGlow * rays * 0.16;",
    // Low streaks of cloud across the sun near the horizon.
    "  float az = atan(d.x, -d.z);",
    "  float st = nz2(vec2(az * 2.2 + uTime * 0.002, e * 26.0)) * 0.7 + nz(vec2(az * 6.0 - uTime * 0.003, e * 70.0)) * 0.3;",
    "  float band = smoothstep(0.012, 0.03, e) * (1.0 - smoothstep(0.075, 0.13, e));",
    "  float sd = smoothstep(0.5, 0.72, st) * band;",
    "  vec3 streak = mix(vec3(0.25, 0.17, 0.16), uCloudLit * 1.6, pow(s, 30.0) * 0.9 + pow(s, 4.0) * 0.25);",
    "  c = mix(c, streak, sd * 0.85);",
    // The sun: a hot disc veiled by the streaks.
    "  float disc = smoothstep(0.99955, 0.99975, s);",
    "  c += uSunCol * disc * (1.0 - sd * 0.75) * (1.0 - dens);",
    "  gl_FragColor = vec4(c, 1.0);",
    "  #include <tonemapping_fragment>",
    "  #include <colorspace_fragment>",
    "}"
  ].join("\n");

  var SEA_VERT = [
    "uniform float uTime;",
    "WAVES_GLSL",
    "varying vec3 vWorld; varying vec2 vP; varying float vH;",
    "void main() {",
    "  vec4 world = modelMatrix * vec4(position, 1.0);",
    "  vec2 p = world.xz;",
    "  vec3 o = swell(p);",
    "  world.xyz += o;",
    "  vH = o.y; vP = p; vWorld = world.xyz;",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}"
  ].join("\n");

  var SEA_FRAG = [
    "uniform float uTime;",
    "uniform vec3 uDeep; uniform vec3 uScatter; uniform vec3 uSunCol; uniform vec3 uFoam;",
    "uniform vec4 uShipA[SHIPS]; uniform vec4 uShipB[SHIPS];", // A: x, z, cos h, sin h; B: length, beam, wake speed, 0
    "uniform vec4 uRocks[ROCKS];",
    SKY_GLSL, NOISE_GLSL, "WAVES_GLSL",
    "varying vec3 vWorld; varying vec2 vP; varying float vH;",
    "vec2 ripple(vec2 p, vec2 d, float k, float a, float w) { return d * (a * k * cos(k * dot(d, p) - w * uTime)); }",
    "void main() {",
    "  vec3 toCam = cameraPosition - vWorld;",
    "  float dist = length(toCam);",
    "  vec3 v = toCam / dist;",
    "  vec2 p = vP;",
    "  vec2 sl = swellSlope(p);",
    "  float near = 1.0 - smoothstep(8.0, 70.0, dist);",
    "  vec2 r = ripple(p, vec2(0.80, 0.60), 3.1, 0.02, 5.4) + ripple(p, vec2(-0.45, 0.89), 4.7, 0.012, 6.6);",
    "  #ifndef LOW",
    "  r += ripple(p, vec2(0.99, -0.12), 7.3, 0.007, 8.3) + ripple(p, vec2(0.28, -0.96), 10.0, 0.0045, 9.7)",
    "     + ripple(p, vec2(-0.85, -0.53), 15.0, 0.0028, 11.9) + ripple(p, vec2(0.6, 0.8), 21.0, 0.0018, 14.1);",
    "  #endif",
    "  sl += r * near;",
    "  vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y));",
    "  vec3 refl = reflect(-v, n); refl.y = abs(refl.y);",
    "  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);",
    "  vec2 sunFlat = normalize(uSun.xz);",
    "  float back = pow(max(dot(-v.xz, sunFlat), 0.0), 12.0);",
    "  float crest = clamp(vH * 4.0 + 0.4, 0.0, 1.0);",
    "  vec3 water = uDeep + uScatter * crest * (0.15 + 0.45 * back);",
    // Reflected sky, darkened a little where the storm deck would be.
    "  vec3 sky = skyCol(refl) * (0.3 + 0.32 * smoothstep(0.3, 0.02, refl.y));",
    "  vec3 col = mix(water, sky, fres);",
    // The path of light to the sun: sharp glints near by, a broad golden
    // sheen further off where ripples are too small to see.
    "  float sd = max(dot(refl, uSun), 0.0);",
    "  float far = smoothstep(6.0, 140.0, dist);",
    "  float shin = mix(1400.0, 90.0, far);",
    "  col += uSunCol * (pow(sd, shin) * mix(26.0, 2.4, far) + pow(sd, 60.0) * 0.3 + pow(sd, 12.0) * 0.04);",
    // Foam: crest caps, the ships' bow waves and wakes, surf on the rocks.
    "  float fn = nz(vP * 0.09 + vec2(uTime * 0.004, 0.0));",
    "  float fn2 = nz2(vP * 0.33 - vec2(0.0, uTime * 0.01));",
    "  float foam = smoothstep(0.78, 0.98, crest) * smoothstep(0.6, 0.85, fn * 0.6 + fn2 * 0.4) * 0.22;",
    "  vec2 w = vWorld.xz;",
    "  for (int i = 0; i < SHIPS; i++) {",
    "    vec4 a = uShipA[i]; vec4 b = uShipB[i];",
    "    if (b.x <= 0.0) continue;",
    "    vec2 dd = w - a.xy;",
    "    vec2 lp = vec2(dot(dd, vec2(a.z, -a.w)), dot(dd, vec2(a.w, a.z)));",
    "    float hl = b.x * 0.5;",
    "    if (lp.x > hl * 1.6 || lp.x < -hl - 22.0 || abs(lp.y) > b.y + 5.0) continue;",
    "    float e = length(vec2(lp.x / (hl * 1.04), lp.y / (b.y * 0.56)));",
    "    float bow = smoothstep(-0.2, 1.0, lp.x / hl);",
    "    float churn = nz2(vec2(lp.x * 0.35 - uTime * b.z * 0.35, lp.y * 0.9));",
    "    foam += (1.0 - smoothstep(0.92, 1.2 + bow * 0.35, e)) * (0.3 + 0.7 * bow) * smoothstep(0.3, 0.62, churn + 0.12);",
    "    float aft = -lp.x - hl * 0.85;",
    "    if (aft > 0.0) {",
    "      float width = b.y * 0.4 + aft * 0.14;",
    "      float bandw = 1.0 - smoothstep(width * 0.5, width, abs(lp.y));",
    "      float edge = smoothstep(width * 0.55, width * 0.95, abs(lp.y)) * bandw;",
    "      float streak = nz(vec2((lp.x + uTime * b.z) * 0.05, lp.y * 0.45));",
    "      foam += (bandw * 0.35 + edge * 0.8) * smoothstep(0.35, 0.72, streak) * exp(-aft * 0.12);",
    "    }",
    "  }",
    "  for (int j = 0; j < ROCKS; j++) {",
    "    vec4 rk = uRocks[j];",
    "    float rd = length(w - rk.xy) - rk.z;",
    "    float surge = 0.5 + 0.5 * sin(uTime * 1.3 + rk.x * 2.0 - rd * 3.0);",
    "    foam += (1.0 - smoothstep(0.0, 0.5 + 0.6 * surge, rd)) * smoothstep(0.25, 0.6, nz2(w * 0.6 + uTime * 0.03)) * 1.2;",
    "  }",
    "  foam = clamp(foam, 0.0, 1.0) * (1.0 - smoothstep(40.0, 120.0, dist));",
    "  float sunLit = 0.35 + 0.4 * max(dot(n, uSun), 0.0) + 0.6 * back;",
    "  col = mix(col, uFoam * sunLit, foam);",
    // Into the haze at the horizon: the sky's own colour in that direction.
    "  vec3 hor = normalize(vec3(-v.x, 0.0, -v.z));",
    "  float hz = 1.0 - exp(-dist * 0.0075);",
    "  col = mix(col, skyCol(hor), clamp(hz * hz * 1.15, 0.0, 1.0));",
    "  gl_FragColor = vec4(col, 1.0);",
    "  #include <tonemapping_fragment>",
    "  #include <colorspace_fragment>",
    "}"
  ].join("\n");

  // Billboards for smoke, spray and flashes (instanced quads, not points, so
  // big smoke never meets a point-size limit).
  var PUFF_VERT = [
    "attribute vec3 iPos; attribute vec4 iData;", // size, alpha, tone, spin
    "varying vec2 vUv; varying float vAlpha; varying float vTone; varying vec3 vW;",
    "void main() {",
    "  vec4 mv = viewMatrix * vec4(iPos, 1.0);",
    "  float cs = cos(iData.w), sn = sin(iData.w);",
    "  vec2 c = position.xy;",
    "  mv.xy += vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * iData.x;",
    "  vUv = position.xy + 0.5; vAlpha = iData.y; vTone = iData.z; vW = iPos;",
    "  gl_Position = projectionMatrix * mv;",
    "}"
  ].join("\n");
  var PUFF_FRAG = [
    "uniform sampler2D uTex; uniform vec3 uSmokeLit; uniform vec3 uSmokeShade; uniform vec3 uSpray; uniform vec3 uHot; uniform float uAdd;",
    "uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uHazeFar; uniform vec3 uHazeSun; uniform float uHazeDensity;",
    "varying vec2 vUv; varying float vAlpha; varying float vTone; varying vec3 vW;",
    "void main() {",
    "  vec4 t = texture2D(uTex, vUv);",
    "  float a = t.a * vAlpha;",
    "  if (a < 0.003) discard;",
    "  vec3 dir = normalize(vW - cameraPosition);",
    "  float toward = max(dot(dir, uSunDir), 0.0);",
    "  vec3 col;",
    "  if (vTone >= 1.0) col = uHot * (vTone - 0.5) * (0.6 + 0.4 * t.r);",
    "  else {",
    "    float above = texture2D(uTex, vUv + vec2(0.0, 0.09)).a;",
    "    float lit = clamp(0.45 + (t.a - above) * 2.2 + (vUv.y - 0.5) * 0.7, 0.0, 1.0);",
    "    vec3 smoke = mix(uSmokeShade, uSmokeLit, lit);",
    "    smoke += uSunCol * pow(toward, 6.0) * (0.35 + 0.5 * (1.0 - t.a)) * 0.7;", // glowing where it veils the sun
    "    col = mix(smoke, uSpray, vTone);",
    "    float d = length(vW - cameraPosition);",
    "    col = mix(col, mix(uHazeFar, uHazeSun, pow(toward, 5.0)), clamp(1.0 - exp(-d * uHazeDensity * 0.8), 0.0, 0.9));",
    "  }",
    "  gl_FragColor = uAdd > 0.5 ? vec4(col * a, 1.0) : vec4(col, a);",
    "  #include <tonemapping_fragment>",
    "  #include <colorspace_fragment>",
    "}"
  ].join("\n");

  function puffTexture() {
    var c = document.createElement("canvas");
    c.width = c.height = 128;
    var g = c.getContext("2d");
    var rnd = 0.37;
    function r() { rnd = (rnd * 9301 + 49297) % 233280 / 233280; return rnd; }
    for (var i = 0; i < 26; i++) { // lumpy cloud from soft blobs, all inside the square
      var a = r() * Math.PI * 2, d = r() * 20, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d * 0.8, rad = 14 + r() * 26;
      var grad = g.createRadialGradient(x, y, 0, x, y, rad);
      var k = 0.18 + r() * 0.2;
      grad.addColorStop(0, "rgba(255,255,255," + k.toFixed(3) + ")");
      grad.addColorStop(0.5, "rgba(255,255,255," + (k * 0.45).toFixed(3) + ")");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    }
    // Fade the whole puff to nothing well inside its square.
    g.globalCompositeOperation = "destination-in";
    var m = g.createRadialGradient(64, 64, 8, 64, 64, 62);
    m.addColorStop(0, "rgba(0,0,0,1)"); m.addColorStop(0.55, "rgba(0,0,0,0.75)"); m.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = m; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }

  // ---------- post-processing (High) ----------

  var FS_VERT = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
  var BRIGHT_FRAG = [
    "uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;",
    "void main() {",
    "  vec3 c = vec3(0.0);",
    "  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb; c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;",
    "  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb; c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;",
    "  c *= 0.25;",
    "  float l = max(c.r, max(c.g, c.b));",
    "  float k = max(l - 1.5, 0.0); k = k * k / (k + 1.0);",
    "  gl_FragColor = vec4(c * (k / max(l, 1e-4)), 1.0);",
    "}"
  ].join("\n");
  var BLUR_FRAG = [
    "uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;",
    "void main() {",
    "  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270;",
    "  c += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.3162;",
    "  c += (texture2D(tSrc, vUv + uDir * 3.2308).rgb + texture2D(tSrc, vUv - uDir * 3.2308).rgb) * 0.0703;",
    "  gl_FragColor = vec4(c, 1.0);",
    "}"
  ].join("\n");
  var FINAL_FRAG = [
    "uniform sampler2D tScene; uniform sampler2D tBloom1; uniform sampler2D tBloom2; uniform float uExposure; uniform float uTime; uniform vec2 uRes;",
    "varying vec2 vUv;",
    "vec3 aces(vec3 x) { x *= 0.6; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }",
    "vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }",
    "float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }",
    "void main() {",
    "  vec3 c = texture2D(tScene, vUv).rgb;",
    "  vec3 b = texture2D(tBloom1, vUv).rgb * 0.35 + texture2D(tBloom2, vUv).rgb * 0.5;",
    "  c += b;",
    "  c = aces(c * uExposure);",
    // A painter's grade: shadows toward navy, highlights toward antique gold, a little less saturated.
    "  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));",
    "  c = mix(vec3(l), c, 0.86);",
    "  c += vec3(-0.012, -0.004, 0.022) * (1.0 - smoothstep(0.0, 0.35, l));",
    "  c *= mix(vec3(1.0), vec3(1.04, 1.0, 0.9), smoothstep(0.45, 1.0, l));",
    // Vignette, heavier at the bottom corners.
    "  vec2 q = vUv - vec2(0.5, 0.55);",
    "  float vg = 1.0 - smoothstep(0.38, 0.95, length(q * vec2(1.0, 1.25)));",
    "  c *= mix(0.55, 1.0, vg);",
    "  c = toSRGB(clamp(c, 0.0, 1.0));",
    "  c += (hash(vUv * uRes + fract(uTime) * 61.0) - 0.5) * 0.022;",
    "  gl_FragColor = vec4(c, 1.0);",
    "}"
  ].join("\n");

  function makePost(t) {
    var gl = t.gl, caps = gl.capabilities, ext = gl.extensions;
    var hdr = caps.isWebGL2 && (ext.has("EXT_color_buffer_float") || ext.has("EXT_color_buffer_half_float"));
    var type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    function rt(samples) {
      var o = { type: type, depthBuffer: !!samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      if (samples && caps.isWebGL2) o.samples = 4;
      return new THREE.WebGLRenderTarget(4, 4, o);
    }
    var tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    var cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    var quad = new THREE.Mesh(tri, null);
    quad.frustumCulled = false;
    var scene = new THREE.Scene();
    scene.add(quad);
    function mat(frag, uniforms) { return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms: uniforms, depthTest: false, depthWrite: false, toneMapped: false }); }
    var post = {
      hdr: hdr, scene: scene, cam: cam, quad: quad,
      main: rt(true), a: rt(false), b: rt(false), c: rt(false), d: rt(false),
      bright: mat(BRIGHT_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }),
      blur: mat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }),
      final: mat(FINAL_FRAG, { tScene: { value: null }, tBloom1: { value: null }, tBloom2: { value: null }, uExposure: { value: 0.72 }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2() } })
    };
    return post;
  }

  function sizePost(t, w, h) {
    var P = t.post, pr = t.gl.getPixelRatio();
    var W = Math.max(4, Math.round(w * pr)), H = Math.max(4, Math.round(h * pr));
    P.main.setSize(W, H);
    P.a.setSize(Math.max(2, W >> 2), Math.max(2, H >> 2)); P.b.setSize(Math.max(2, W >> 2), Math.max(2, H >> 2));
    P.c.setSize(Math.max(2, W >> 3), Math.max(2, H >> 3)); P.d.setSize(Math.max(2, W >> 3), Math.max(2, H >> 3));
    P.final.uniforms.uRes.value.set(W, H);
  }

  function pass(t, material, target) {
    var P = t.post;
    P.quad.material = material;
    t.gl.setRenderTarget(target);
    t.gl.render(P.scene, P.cam);
  }

  function renderPost(t) {
    var P = t.post, gl = t.gl;
    gl.setRenderTarget(P.main);
    gl.render(t.scene, t.camera);
    P.bright.uniforms.tSrc.value = P.main.texture;
    P.bright.uniforms.uTexel.value.set(1 / P.main.width, 1 / P.main.height);
    pass(t, P.bright, P.a);
    function blur(src, tmp) {
      P.blur.uniforms.tSrc.value = src.texture; P.blur.uniforms.uDir.value.set(1 / src.width, 0); pass(t, P.blur, tmp);
      P.blur.uniforms.tSrc.value = tmp.texture; P.blur.uniforms.uDir.value.set(0, 1 / tmp.height); pass(t, P.blur, src);
    }
    blur(P.a, P.b);
    P.blur.uniforms.tSrc.value = P.a.texture; P.blur.uniforms.uDir.value.set(0.5 / P.a.width, 0.5 / P.a.height); pass(t, P.blur, P.c);
    blur(P.c, P.d);
    blur(P.c, P.d);
    var f = P.final.uniforms;
    f.tScene.value = P.main.texture; f.tBloom1.value = P.a.texture; f.tBloom2.value = P.c.texture; f.uTime.value = t.time;
    pass(t, P.final, null);
  }

  // ---------- the scene ----------

  // Where everything sits. The camera looks along -z from a boat 1.6 above
  // the water; the sun is a little left of centre, Victory right of it.
  var FLEET = [
    // British: Victory, Temeraire astern, Royal Sovereign's column far off left.
    { type: "victory", x: 5.6, z: -31, head: [-0.52, -0.85], detail: 2, hero: true, hoist: true, wake: 1.0 },
    { type: "three", x: 34, z: -74, head: [-0.5, -0.86], detail: 1, wake: 0.9 },
    { type: "three", x: -40, z: -98, head: [-0.56, -0.83], detail: 1, wake: 0.8 },
    { type: "frigate", x: -3, z: -64, head: [-0.9, -0.42], detail: 1, wake: 1.2 },
    // The combined fleet in a ragged line across the horizon.
    { type: "french74", x: -15, z: -80, head: [-0.98, 0.2], detail: 1, wake: 0.4 },
    { type: "french80", x: -2, z: -92, head: [-0.97, 0.24], detail: 1, wake: 0.4 },
    { type: "spanish4", x: 11, z: -101, head: [-0.98, 0.18], detail: 1, wake: 0.4 },
    { type: "french74", x: 26, z: -110, head: [-0.96, 0.26], detail: 0, wake: 0.4 },
    { type: "french74", x: 44, z: -122, head: [-0.98, 0.2], detail: 0, wake: 0.4 },
    { type: "french80", x: -34, z: -120, head: [-0.97, 0.24], detail: 0, wake: 0.4 },
    { type: "french74", x: -58, z: -136, head: [-0.98, 0.18], detail: 0, wake: 0.4 },
    { type: "french74", x: 64, z: -140, head: [-0.98, 0.2], detail: 0, wake: 0.4 }
  ];
  var FOAM_SHIPS = 8, ROCKS = 10;
  var CAMERA = { pos: [0, 1.6, 0], look: [3.0, 3.1, -40], fov: 30 };

  function build(canvas) {
    var quality = EE.render3d ? EE.render3d.loadQuality() : "high";
    var high = quality === "high";
    var gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, powerPreference: "high-performance" });
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = high ? 1.0 : 0.72; // Low draws straight to the screen
    gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.5 : 1));
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(CAMERA.fov, 16 / 9, 0.1, 900);
    var U = M().U;

    var sunDir = v3(SUN).normalize();
    U.uSunDir.value.copy(sunDir);
    U.uHazeFar.value.setRGB(0.26, 0.27, 0.31);
    U.uHazeSun.value.setRGB(1.1, 0.6, 0.24);

    // Light: the low sun behind the fleet, the slate sky over us, and a
    // little warm light off the sea toward the camera.
    scene.add(new THREE.HemisphereLight(0x7a7e8c, 0x5a4430, 1.0));
    var sun = new THREE.DirectionalLight(0xffb070, 3.2);
    sun.position.copy(sunDir).multiplyScalar(100);
    scene.add(sun);
    var fill = new THREE.DirectionalLight(0xc8b090, 1.5);
    fill.position.set(2, 3, 10);
    scene.add(fill);
    var flash = new THREE.PointLight(0xffb060, 0, 14, 2);
    scene.add(flash);

    var skyU = {
      uSun: { value: sunDir }, uZenith: { value: c3(COL.zenith) }, uMid: { value: c3(COL.mid) },
      uHorWarm: { value: c3(COL.horWarm) }, uHorCool: { value: c3(COL.horCool) }, uGlow: { value: c3(COL.glow) }
    };
    var time = U.uTime, noise = { value: noiseTexture() };

    var sky = new THREE.Mesh(new THREE.SphereGeometry(800, 64, 32), new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
      uniforms: Object.assign({
        uTime: time, uNoise: noise, uSunCol: { value: c3(COL.sun) },
        uCloudDark: { value: c3(COL.cloudDark) }, uCloudMid: { value: c3(COL.cloudMid) }, uCloudLit: { value: c3(COL.cloudLit) }
      }, skyU)
    }));
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    scene.add(sky);

    var shipA = [], shipB = [], rocksU = [];
    for (var i = 0; i < FOAM_SHIPS; i++) { shipA.push(new THREE.Vector4()); shipB.push(new THREE.Vector4()); }
    var seaMat = new THREE.ShaderMaterial({
      vertexShader: SEA_VERT.replace("WAVES_GLSL", waveGLSL()),
      fragmentShader: SEA_FRAG.replace("WAVES_GLSL", waveGLSL()),
      defines: seaDefines(high),
      uniforms: Object.assign({
        uTime: time, uNoise: noise, uShipA: { value: shipA }, uShipB: { value: shipB }, uRocks: { value: rocksU },
        uDeep: { value: c3(COL.deep) }, uScatter: { value: c3(COL.scatter) },
        uSunCol: { value: c3([2.4, 1.5, 0.75]) }, uFoam: { value: c3(COL.foam) }
      }, skyU)
    });
    var sea = new THREE.Mesh(warpedSea(high ? 320 : 160), seaMat);
    sea.frustumCulled = false;
    scene.add(sea);

    var t = {
      gl: gl, scene: scene, camera: camera, sea: sea, sky: sky, canvas: canvas, quality: quality, high: high,
      time: 0, raf: 0, last: 0, w: 0, h: 0, shipA: shipA, shipB: shipB, rocksU: rocksU, sunDir: sunDir, flash: flash, sunLight: sun,
      ships: [], gulls: [], mouse: { x: 0, y: 0, sx: 0, sy: 0 }, nextDistant: 3, nextBank: 0, banks: 0
    };
    if (high) t.post = makePost(t);

    buildFleet(t);
    buildCoast(t);
    buildForeground(t);
    buildPuffs(t);
    for (var g = 0; g < (high ? 5 : 3); g++) {
      var gull = M().gull();
      gull.scale.setScalar(0.55);
      gull.userData.phase = g * 2.1;
      gull.userData.r = 2.2 + (g % 3) * 1.1;
      gull.userData.h = 4.6 + (g % 2) * 1.2 + g * 0.25;
      gull.userData.speed = 0.22 + (g % 3) * 0.05;
      gull.userData.c = [-6 + g * 2.6, -20 - g * 3];
      scene.add(gull);
      t.gulls.push(gull);
    }
    // Lay down the distant battle's smoke before the first frame.
    for (var b = 0; b < 16; b++) smokeBank(t, true);

    window.addEventListener("pointermove", function (ev) {
      t.mouse.x = (ev.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      t.mouse.y = (ev.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    });
    return t;
  }

  function seaDefines(high) { return high ? { SHIPS: FOAM_SHIPS, ROCKS: ROCKS } : { SHIPS: FOAM_SHIPS, ROCKS: ROCKS, LOW: 1 }; }

  // A grid with small cells near the camera that grow toward the horizon.
  function warpedSea(seg) {
    var g = new THREE.PlaneGeometry(2, 2, seg, seg).rotateX(-Math.PI / 2);
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), z = pos.getZ(i);
      var u = (z + 1) / 2; // 0 far, 1 near
      var zz = -Math.pow(1 - u, 2.2) * 760 + 14 * u; // from 14 behind the camera to 760 out
      var spread = 18 + Math.abs(zz) * 1.35;
      pos.setXYZ(i, Math.sign(x) * Math.pow(Math.abs(x), 1.4) * spread, 0, zz);
    }
    g.computeBoundingSphere();
    return g;
  }

  function buildFleet(t) {
    var wind = new THREE.Vector2(WIND[0], WIND[1]).normalize();
    FLEET.forEach(function (f, i) {
      var len = Math.hypot(f.head[0], f.head[1]), hx = f.head[0] / len, hz = f.head[1] / len;
      var h = Math.atan2(-hz, hx); // rotation.y so that +x points along the heading
      // The wind in the ship's own frame.
      var wx = wind.x * hx + wind.y * hz, wz = wind.x * (Math.sin(h)) + wind.y * Math.cos(h);
      var detail = t.high ? f.detail : Math.max(0, f.detail - (f.hero ? 0 : 1));
      var obj;
      try {
        obj = M().ship(f.type, {
          detail: detail, hoist: f.hoist, wind: Math.atan2(-wz, wx), lee: wz >= 0 ? 1 : -1,
          brace: Math.max(-0.45, Math.min(0.45, Math.atan2(-wz, Math.max(0.2, wx)) * 0.55)), courses: f.type !== "french74" && f.type !== "spanish4",
          guns: f.hero
        });
      } catch (err) { console.warn("Title ship left out:", err && err.message); return; }
      obj.position.set(f.x, 0, f.z);
      obj.rotation.y = h;
      t.scene.add(obj);
      var u = obj.userData;
      t.ships.push({
        f: f, obj: obj, body: u.body, x: f.x, z: f.z, h: h, fwd: [hx, hz], side: [Math.sin(h), Math.cos(h)],
        len: u.len, beam: u.beam, heel: (wz >= 0 ? 1 : -1) * 0.03 * Math.min(1, Math.abs(wz) * 1.5 + 0.3), seed: i * 1.37,
        hero: !!f.hero, guns: u.guns, kick: 0, kickSide: 0, next: f.hero ? 7 : 1e9, wake: f.wake || 0.6, lanterns: u.lanterns
      });
    });
    t.hero = t.ships.filter(function (s) { return s.hero; })[0];
    t.ships.forEach(function (s, i) {
      if (i < FOAM_SHIPS) { t.shipA[i].set(s.x, s.z, Math.cos(s.h), Math.sin(s.h)); t.shipB[i].set(s.len, s.beam, s.wake, 0); }
    });
    // Lantern glows at the sterns.
    t.glowsFixed = [];
    t.ships.forEach(function (s) {
      (s.lanterns || []).forEach(function (p) { t.glowsFixed.push({ s: s, p: p }); });
    });
  }

  function buildCoast(t) {
    var mdl = M();
    // Cape Trafalgar on the right, low hills fading away on the left.
    var cape = mdl.headland({ width: 150, depth: 40, height: 10, seed: 3, shape: 0.5, taper: true });
    cape.position.set(150, 0, -300); cape.rotation.y = 0.05;
    t.scene.add(cape);
    var tw = mdl.tower(3.4, 1.0);
    tw.position.set(97, cape.userData.heightAt(-53) - 0.3, -296);
    t.scene.add(tw);
    var hills = mdl.headland({ width: 260, depth: 50, height: 9, seed: 7, shape: 0.9 });
    hills.position.set(-210, -0.5, -420); hills.rotation.y = -0.08;
    t.scene.add(hills);
    var far = mdl.headland({ width: 200, depth: 40, height: 6, seed: 11, shape: 0.8 });
    far.position.set(20, -0.6, -620);
    t.scene.add(far);
  }

  function buildForeground(t) {
    var mdl = M();
    var oc = mdl.bastion([[12.5, -8.5], [7.6, -17], [15, -25]], [-10, -70]);
    t.scene.add(oc);
    var flag = oc.userData.flag;
    var wind = new THREE.Vector2(WIND[0], WIND[1]).normalize();
    if (flag) flag.rotation.y = Math.atan2(-wind.y, wind.x);
    oc.userData.rocks.slice(0, ROCKS).forEach(function (r) { t.rocksU.push(new THREE.Vector4(r[0], r[1], r[2], 0)); });
    while (t.rocksU.length < ROCKS) t.rocksU.push(new THREE.Vector4(0, 0, -100, 0));
    t.fort = oc;
  }

  // ---------- smoke, spray and flashes ----------

  var CAP = { smoke: 700, glow: 240 };

  function buildPuffs(t) {
    var tex = puffTexture(), U = M().U;
    function batch(additive, cap) {
      var geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
      geo.setIndex([0, 1, 2, 0, 2, 3]);
      var iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3), iData = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      iPos.setUsage(THREE.DynamicDrawUsage); iData.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("iPos", iPos); geo.setAttribute("iData", iData);
      geo.instanceCount = 0;
      var mat = new THREE.ShaderMaterial({
        vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG, transparent: true, depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uTex: { value: tex }, uAdd: { value: additive ? 1 : 0 },
          uSmokeLit: { value: new THREE.Color(0.62, 0.56, 0.5) }, uSmokeShade: { value: new THREE.Color(0.16, 0.16, 0.19) },
          uSpray: { value: new THREE.Color(0.85, 0.82, 0.78) }, uHot: { value: new THREE.Color(9.0, 4.6, 1.5) },
          uSunDir: U.uSunDir, uSunCol: U.uSunCol, uHazeFar: U.uHazeFar, uHazeSun: U.uHazeSun, uHazeDensity: U.uHazeDensity
        }
      });
      var mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      t.scene.add(mesh);
      return { mesh: mesh, geo: geo, list: [], cap: cap };
    }
    t.smoke = batch(false, CAP.smoke);
    t.glow = batch(true, CAP.glow);
    t.smoke.mesh.renderOrder = 2;
    t.glow.mesh.renderOrder = 3;
  }

  function emit(pool, p) {
    if (pool.list.length >= pool.cap) pool.list.shift();
    p.age = p.age || 0;
    pool.list.push(p);
  }

  function rand(a, b) { return a + Math.random() * (b - a); }

  // A ship's point in the world (from its own frame).
  function shipPoint(s, p) {
    var v = new THREE.Vector3(p.x, p.y, p.z);
    s.body.updateMatrixWorld(true);
    return v.applyMatrix4(s.body.matrixWorld);
  }

  // Victory's broadside: guns along her near side fire one after another,
  // bow to stern, with flashes, rolling smoke, her lurch and a boom.
  function broadside(t, s) {
    var cam = t.camera.position;
    var toCam = [cam.x - s.x, cam.z - s.z];
    var side = (toCam[0] * s.side[0] + toCam[1] * s.side[1]) > 0 ? 1 : -1; // local +z faces the camera?
    var guns = s.guns.filter(function (g) { return g.side === side; });
    var xs = guns.map(function (g) { return g.x; }), maxX = Math.max.apply(null, xs), minX = Math.min.apply(null, xs);
    var out = new THREE.Vector3(s.side[0] * side, 0, s.side[1] * side);
    guns.forEach(function (g) {
      var order = (maxX - g.x) / Math.max(0.1, maxX - minX);
      var delay = order * 2.4 + g.deck * 0.07 + rand(0, 0.08);
      var p = shipPoint(s, g);
      emit(t.glow, { x: p.x, y: p.y, z: p.z, vx: out.x * 2, vy: 0, vz: out.z * 2, age: -delay, life: 0.12, s0: 0.5, s1: 1.1, tone: 1.6, a: 1, spin: rand(0, 6) });
      for (var k = 0; k < 2; k++) {
        emit(t.smoke, {
          x: p.x, y: p.y, z: p.z, vx: out.x * rand(2.5, 6) + rand(-0.4, 0.4), vy: rand(0.1, 0.6), vz: out.z * rand(2.5, 6) + rand(-0.4, 0.4),
          drag: 0.9, age: -delay - k * 0.05, life: rand(18, 26), s0: 1.1, s1: rand(7, 12), tone: 0, a: 0.6, spin: rand(0, 6), spinV: rand(-0.06, 0.06), rise: 0.14
        });
      }
    });
    t.flashSeq = { s: s, side: side, start: t.time, dur: 2.7 };
    s.kick = 1; s.kickSide = side;
    // Shot falling short of the enemy line, a moment later.
    for (var j = 0; j < 9; j++) {
      var tgt = t.ships[6 + Math.floor(Math.random() * 3)] || s;
      splash(t, tgt.x + rand(-6, 6), tgt.z + rand(5, 12), 2.5 + j * 0.25 + rand(0, 0.3), 1.0);
    }
    boom(t, s.x, s.z, 0.9, 0);
  }

  function splash(t, x, z, delay, scale) {
    var y = 0.05;
    for (var m = 0; m < 10; m++) {
      emit(t.smoke, { x: x + rand(-0.15, 0.15) * scale, y: y, z: z + rand(-0.15, 0.15) * scale, vx: rand(-0.3, 0.3) * scale, vy: rand(2.4, 4.2) * scale, vz: rand(-0.3, 0.3) * scale,
        gravity: 6.5, age: -delay - m * 0.015, life: 1.1, s0: 0.35 * scale, s1: 1.1 * scale, tone: 0.92, a: 0.8, spin: rand(0, 6) });
    }
    emit(t.smoke, { x: x, y: 0.2, z: z, vx: 0, vy: 0.1, vz: 0, drag: 0.5, age: -delay - 0.2, life: 2.6, s0: 0.8 * scale, s1: 2.6 * scale, tone: 0.85, a: 0.35, spin: rand(0, 6) });
  }

  // A distant ship lets fly a few guns: a flash, then smoke that spreads.
  function distantFire(t) {
    var far = t.ships.filter(function (s) { return !s.hero; });
    if (!far.length) return;
    var s = far[Math.floor(Math.random() * far.length)];
    var n = 1 + Math.floor(Math.random() * 4), side = Math.random() < 0.5 ? 1 : -1;
    var guns = s.guns.filter(function (g) { return g.side === side; });
    if (!guns.length) return;
    var start = Math.floor(Math.random() * Math.max(1, guns.length - n));
    var dist = Math.hypot(s.x, s.z);
    for (var i = 0; i < n; i++) {
      var g = guns[Math.min(guns.length - 1, start + i * 2)], p = shipPoint(s, g), delay = i * rand(0.15, 0.35);
      var sc = 0.6 + dist / 70;
      emit(t.glow, { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, age: -delay, life: 0.18, s0: 0.9 * sc, s1: 1.6 * sc, tone: 1.4, a: 1, spin: rand(0, 6) });
      emit(t.smoke, { x: p.x, y: p.y, z: p.z, vx: s.side[0] * side * 2.5, vy: 0.3, vz: s.side[1] * side * 2.5, drag: 0.6, age: -delay, life: rand(22, 34),
        s0: 0.6 * sc, s1: rand(6, 10) * sc, tone: 0, a: 0.55, spin: rand(0, 6), spinV: rand(-0.05, 0.05), rise: 0.15 });
    }
    if (dist < 120 && Math.random() < 0.6) boom(t, s.x, s.z, 0.35, 0.1);
  }

  // The haze of a great battle: big slow banks around the distant lines.
  function smokeBank(t, initial) {
    var cx = rand(-60, 70), cz = rand(-150, -70);
    var life = rand(60, 90);
    emit(t.smoke, { x: cx, y: rand(1, 4), z: cz, vx: 0, vy: 0.02, vz: 0, drag: 0.15, age: initial ? rand(0, life * 0.8) : 0, life: life,
      s0: rand(14, 20), s1: rand(26, 40), tone: 0, a: rand(0.12, 0.22), spin: rand(0, 6), spinV: rand(-0.01, 0.01), rise: 0.03, bank: true });
  }

  function boom(t, x, z, gain, extraDelay) {
    var a = EE.audio;
    if (!a || !a.play) return;
    var v = new THREE.Vector3(x, 1, z).project(t.camera);
    var eng = a.engine && a.engine();
    var cols = (eng && eng.mapCols) || 20;
    var px = (Math.max(-1, Math.min(1, v.x)) + 1) / 2 * cols;
    var dist = Math.hypot(x - t.camera.position.x, z - t.camera.position.z);
    var g = Math.max(0.08, gain / (1 + dist * 0.025));
    setTimeout(function () {
      if (t3 === t && t.raf) try { a.play("broadside", { x: px, gain: g }); } catch (err) { /* sound is optional */ }
    }, Math.min(2500, dist * 18 + extraDelay * 1000));
  }

  function updatePuffs(t, dt) {
    var wind = { x: WIND[0] * WIND_SPEED, z: WIND[1] * WIND_SPEED };
    [t.smoke, t.glow].forEach(function (pool) {
      var geo = pool.geo, pos = geo.attributes.iPos.array, data = geo.attributes.iData.array, n = 0;
      pool.list = pool.list.filter(function (p) {
        p.age += dt;
        if (p.age >= p.life) { if (p.bank) smokeBank(t, false); return false; }
        if (p.age < 0) return true;
        var f = p.age / p.life;
        if (p.gravity) p.vy -= p.gravity * dt;
        else if (p.drag != null) {
          var dk = Math.exp(-p.drag * dt);
          p.vx = wind.x + (p.vx - wind.x) * dk; p.vz = wind.z + (p.vz - wind.z) * dk;
          p.vy = (p.rise || 0) + (p.vy - (p.rise || 0)) * dk;
        }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.gravity && p.y < 0) { p.y = 0; p.age = p.life; }
        if (p.spinV) p.spin += p.spinV * dt;
        var grow = 1 - Math.pow(1 - f, 2.2);
        pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
        data[n * 4] = p.s0 + (p.s1 - p.s0) * grow;
        data[n * 4 + 1] = p.a * (p.tone >= 1 ? 1 - f : Math.min(1, p.age * (p.bank ? 0.08 : 5)) * Math.pow(1 - f, 1.4));
        data[n * 4 + 2] = p.tone;
        data[n * 4 + 3] = p.spin;
        n++;
        return true;
      });
      // Stern lanterns glow among the flashes.
      if (pool === t.glow) {
        t.glowsFixed.forEach(function (L, i) {
          if (n >= pool.cap) return;
          var w = shipPoint(L.s, L.p);
          var d = Math.hypot(w.x - t.camera.position.x, w.z - t.camera.position.z);
          pos[n * 3] = w.x; pos[n * 3 + 1] = w.y; pos[n * 3 + 2] = w.z;
          data[n * 4] = 0.5 + d * 0.012; data[n * 4 + 1] = 0.5 + 0.1 * Math.sin(t.time * 3.1 + i * 1.7); data[n * 4 + 2] = 1.15; data[n * 4 + 3] = 0;
          n++;
        });
      }
      geo.instanceCount = n;
      geo.attributes.iPos.needsUpdate = true;
      geo.attributes.iData.needsUpdate = true;
    });
  }

  // ---------- each frame ----------

  function resize(t) {
    var w = window.innerWidth, h = window.innerHeight;
    if (w === t.w && h === t.h) return;
    t.w = w; t.h = h;
    t.gl.setSize(w, h, false);
    var aspect = w / h;
    t.camera.aspect = aspect;
    // Keep at least the reference width of the scene in view on narrow
    // windows, and frame Victory a little left of centre there instead.
    var ref = 16 / 9, fov = CAMERA.fov;
    if (aspect < ref) fov = Math.min(64, 2 * Math.atan(Math.tan(CAMERA.fov * Math.PI / 360) * Math.pow(ref / aspect, 0.75)) * 180 / Math.PI);
    t.camera.fov = fov;
    if (aspect < 1.25) t.camera.setViewOffset(w, h, w * 0.16 * Math.min(1, (1.25 - aspect) * 2.5), 0, w, h);
    else t.camera.clearViewOffset();
    t.camera.updateProjectionMatrix();
    if (t.post) sizePost(t, w, h);
  }

  function frame(now) {
    var t = t3;
    if (!t || !t.raf) return;
    var dt = Math.min(0.05, t.last ? (now - t.last) / 1000 : 0.016);
    t.last = now;
    t.time += dt;
    step(t, dt, true);
    draw(t);
    t.raf = requestAnimationFrame(frame);
  }

  function updateShips(t, dt, live) {
    var time = t.time;
    t.ships.forEach(function (s) {
      if (live && s.hero) {
        s.next -= dt;
        if (s.next <= 0) { broadside(t, s); s.next = rand(28, 40); }
      }
      s.kick = Math.max(0, s.kick - dt * 0.45);
      var L = s.len * 0.45, B = s.beam * 0.5, fx = s.fwd[0], fz = s.fwd[1], sx = s.side[0], sz = s.side[1];
      var hb = seaHeight(s.x + fx * L, s.z + fz * L, time), hs = seaHeight(s.x - fx * L, s.z - fz * L, time);
      var hp = seaHeight(s.x - sx * B, s.z - sz * B, time), hst = seaHeight(s.x + sx * B, s.z + sz * B, time);
      var body = s.body;
      body.position.y = (hb + hs + hp + hst) / 4 - 0.04;
      body.rotation.z = Math.atan2(hb - hs, L * 2) * 0.85;
      var lurch = Math.sin(Math.min(1, (1 - s.kick)) * Math.PI * 3) * s.kick * 0.035 * -s.kickSide;
      body.rotation.x = Math.atan2(hst - hp, B * 2) * 0.8 + s.heel + Math.sin(time * 0.7 + s.seed) * 0.008 + lurch;
    });
  }

  function updateGulls(t) {
    var time = t.time;
    t.gulls.forEach(function (g) {
      var u = g.userData, a = time * u.speed + u.phase;
      g.position.set(u.c[0] + Math.cos(a) * u.r, u.h + Math.sin(a * 1.7) * 0.3, u.c[1] + Math.sin(a) * u.r * 0.6);
      g.rotation.set(0, -(a + Math.PI / 2), Math.sin(a) * 0.3);
      var flap = Math.sin(time * 7 + u.phase * 3);
      var glide = (Math.sin(time * 0.5 + u.phase) > 0.1) ? 0.12 : 1;
      u.wings[0].rotation.x = flap * 0.5 * glide;
      u.wings[1].rotation.x = -flap * 0.5 * glide;
    });
  }

  // A slow drift, as if from a boat riding the swell: no resets, every
  // movement a sum of slow sines.
  function updateCamera(t, dt) {
    var time = t.time, m = t.mouse;
    m.sx += (m.x - m.sx) * Math.min(1, dt * 1.5);
    m.sy += (m.y - m.sy) * Math.min(1, dt * 1.5);
    var P = CAMERA.pos, L = CAMERA.look;
    var x = P[0] + Math.sin(time * 0.031) * 0.6 + Math.sin(time * 0.017 + 1.3) * 0.3 + m.sx * 0.25;
    var z = P[2] + Math.sin(time * 0.023 + 0.4) * 0.8;
    var y = P[1] + seaHeight(x, z, time) * 0.55 + Math.sin(time * 0.041 + 2.0) * 0.12 - m.sy * 0.08;
    t.camera.position.set(x, y, z);
    t.camera.up.set(Math.sin(time * 0.37) * 0.006 + (seaHeight(x + 1, z, time) - seaHeight(x - 1, z, time)) * 0.03, 1, 0);
    t.camera.lookAt(L[0] + Math.sin(time * 0.027 + 0.8) * 0.5, L[1] + Math.sin(time * 0.033) * 0.18, L[2]);
  }

  function updateLight(t) {
    var U = M().U, time = t.time;
    // Light comes and goes a little as cloud passes the sun.
    var veil = 0.82 + 0.1 * Math.sin(time * 0.05) + 0.08 * Math.sin(time * 0.13 + 1.1);
    t.sunLight.intensity = 3.2 * veil;
    U.uSunView.value.copy(t.sunDir).transformDirection(t.camera.matrixWorldInverse);
    // The broadside's guns light the hull as they fire.
    var fs = t.flashSeq;
    if (fs) {
      var k = (t.time - fs.start) / fs.dur;
      if (k > 1.1) { t.flash.intensity = 0; t.flashSeq = null; }
      else {
        var s = fs.s, f = Math.max(0, Math.min(1, k));
        var p = shipPoint(s, { x: s.len * (0.42 - 0.84 * f), y: 0.9, z: fs.side * (s.beam * 0.5 + 1.2) });
        t.flash.position.copy(p);
        t.flash.intensity = k < 0 ? 0 : 40 * (0.55 + 0.45 * Math.abs(Math.sin(t.time * 40)));
      }
    }
  }

  function step(t, dt, live) {
    if (live) {
      t.nextDistant -= dt;
      if (t.nextDistant <= 0) { distantFire(t); t.nextDistant = rand(2.0, 6.5); }
    }
    updateShips(t, dt, live);
    updatePuffs(t, dt);
  }

  function draw(t) {
    resize(t);
    var U = M().U;
    U.uTime.value = t.time;
    updateCamera(t, 0.016);
    t.camera.updateMatrixWorld();
    t.sky.position.copy(t.camera.position);
    t.sea.position.set(t.camera.position.x, 0, t.camera.position.z);
    updateLight(t);
    updateGulls(t);
    if (t.post) renderPost(t);
    else t.gl.render(t.scene, t.camera);
  }

  function available() {
    return !!(window.THREE && EE.titleModels && EE.render && EE.render.want3d && EE.render.want3d());
  }

  function start(canvas) {
    if (!canvas || !available()) { if (canvas) canvas.hidden = true; return false; }
    try {
      if (!t3 || t3.canvas !== canvas) t3 = build(canvas);
    } catch (err) {
      console.warn("Title scene unavailable:", err && err.message);
      canvas.hidden = true;
      return false;
    }
    canvas.hidden = false;
    var screen = canvas.parentNode;
    if (screen) screen.classList.add("has-3d");
    if (!t3.raf) { t3.last = 0; t3.raf = requestAnimationFrame(frame); }
    return true;
  }

  // Leaving the title: stop drawing and animating entirely.
  function stop() {
    if (t3 && t3.raf) { cancelAnimationFrame(t3.raf); t3.raf = 0; }
  }

  // Graphics quality changed: adjust in place (a canvas keeps its first
  // WebGL context, so the renderer itself is kept). Ship detail stays as built.
  function setQuality(q) {
    if (!t3) return;
    var high = q !== "low";
    t3.quality = high ? "high" : "low";
    t3.high = high;
    t3.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.5 : 1));
    t3.gl.toneMappingExposure = high ? 1.0 : 0.72;
    t3.sea.geometry.dispose();
    t3.sea.geometry = warpedSea(high ? 320 : 160);
    t3.sea.material.defines = seaDefines(high);
    t3.sea.material.needsUpdate = true;
    if (high && !t3.post) t3.post = makePost(t3);
    if (!high && t3.post) {
      ["main", "a", "b", "c", "d"].forEach(function (k) { t3.post[k].dispose(); });
      t3.post = null;
    }
    t3.w = 0; // resize on the next frame
  }

  // Draws one frame at a given time (for checks and screenshots). With
  // `warm`, steps the scene up to that time so smoke and broadsides show.
  function renderAt(time, warm) {
    if (!t3) return;
    if (warm) {
      var from = Math.max(0, time - warm);
      t3.time = from;
      while (t3.time < time) { t3.time += 1 / 30; t3.camera.updateMatrixWorld(); step(t3, 1 / 30, true); }
    }
    t3.time = time;
    step(t3, 0, false);
    draw(t3);
  }

  // Fires Victory's broadside now (for checks and screenshots).
  function fireBroadside() { if (t3 && t3.hero) broadside(t3, t3.hero); }

  var api = {
    start: start, stop: stop, setQuality: setQuality, renderAt: renderAt, fireBroadside: fireBroadside, seaHeight: seaHeight, WAVES: WAVES,
    isRunning: function () { return !!(t3 && t3.raf); }
  };
  (window.EE = window.EE || {}).title3d = api;
})();
