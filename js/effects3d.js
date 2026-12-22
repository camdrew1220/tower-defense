// effects3d.js: shot in flight and everything a fight throws up: muzzle
// flashes, powder smoke drifting on the wind, splashes, splinters, sparks and
// torn canvas, fires aboard, wreckage, and the sea closing over a lost ship.
//
// Driven by state.events (see CLAUDE.md) and by what is read each frame: shot
// in flight, wounded ships, ships going down (rd.sinking), fireships. It never
// writes to the game. Its Math.random() is its own affair: the rules use no
// random numbers at all, so nothing here can change a battle.
//
// Everything is pooled and drawn in a handful of calls:
//   smoke, glow, chips  particles, each pool one THREE.Points
//   planks, casks       wreckage and timber, instanced, that falls and floats
//   rings, plumes       foam rings and columns of water, instanced
//   shot                balls, chain links and their streaks, instanced
// When the pools fill in a big fight, decoration (extra smoke, chips, wreckage)
// is thinned first; flashes, hits and damage smoke keep their share (some()).
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  var K = EE.modelkit3d;
  var SHOT = { marines: 0.016, carronade: 0.072, victory: 0.06, longgun: 0.056, chainshot: 0.042 };
  var SIZE_BOOST = 1.8; // particle sizes below are in tiles before this boost

  // ---------- shared textures and geometry ----------

  var res = null;
  function resources() {
    if (res) return res;
    res = { puff: puffTexture(), glow: glowTexture(), chip: chipTexture() };
    return res;
  }

  // A long angular sliver of oak.
  function chipTexture() {
    var cv = document.createElement("canvas"); cv.width = cv.height = 32;
    var g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.beginPath(); g.moveTo(1, 17); g.lineTo(12, 11); g.lineTo(31, 13); g.lineTo(24, 18); g.lineTo(10, 21); g.fill();
    return new THREE.CanvasTexture(cv);
  }

  function puffTexture() {
    var cv = document.createElement("canvas"); cv.width = cv.height = 64;
    var g = cv.getContext("2d");
    var blob = function (x, y, r, a) {
      var gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255," + a + ")"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    };
    blob(32, 32, 30, 0.75);
    var s = 7;
    for (var i = 0; i < 9; i++) {
      s = (s * 9301 + 49297) % 233280; var a = s / 233280 * Math.PI * 2;
      s = (s * 9301 + 49297) % 233280; var d = 6 + s / 233280 * 10;
      blob(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 12, 0.45);
    }
    var t = new THREE.CanvasTexture(cv);
    return t;
  }

  function glowTexture() {
    var cv = document.createElement("canvas"); cv.width = cv.height = 64;
    var g = cv.getContext("2d");
    var gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,0.75)");
    gr.addColorStop(0.6, "rgba(255,255,255,0.18)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }

  // ---------- particle pools ----------

  var VERT = [
    "attribute vec4 aColor;", "attribute float aSize;", "attribute float aRot;",
    "uniform float uScale;", "varying vec4 vColor;", "varying float vRot;",
    "#include <fog_pars_vertex>",
    "void main() {",
    "  vColor = aColor; vRot = aRot;",
    "  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);",
    "  gl_Position = projectionMatrix * mvPosition;",
    "  gl_PointSize = aSize * uScale / max(0.1, -mvPosition.z);",
    "  #include <fog_vertex>",
    "}"
  ].join("\n");
  var FRAG = [
    "uniform sampler2D uMap;", "varying vec4 vColor;", "varying float vRot;",
    "#include <fog_pars_fragment>",
    "void main() {",
    "  vec2 p = gl_PointCoord - 0.5; float c = cos(vRot), s = sin(vRot);",
    "  p = mat2(c, -s, s, c) * p + 0.5;",
    "  vec4 t = texture2D(uMap, p);",
    "  gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a);",
    "  if (gl_FragColor.a < 0.004) discard;",
    "  #include <tonemapping_fragment>",
    "  #include <colorspace_fragment>",
    "  #include <fog_fragment>",
    "}"
  ].join("\n");

  function Pool(rd, cap, additive, map) {
    var r = resources();
    this.cap = cap; this.next = 0;
    var F = function () { return new Float32Array(cap); };
    this.px = F(); this.py = F(); this.pz = F(); this.vx = F(); this.vy = F(); this.vz = F();
    this.age = F(); this.life = F(); this.s0 = F(); this.s1 = F(); this.a0 = F(); this.fadeIn = F();
    this.drag = F(); this.grav = F(); this.wind = F(); this.spin = F(); this.rot = F();
    this.cr = F(); this.cg = F(); this.cb = F(); this.c2r = F(); this.c2g = F(); this.c2b = F();
    var geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
    this.rotA = new THREE.BufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", this.pos); geo.setAttribute("aColor", this.col);
    geo.setAttribute("aSize", this.size); geo.setAttribute("aRot", this.rotA);
    var mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 }, uMap: { value: null } }]),
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !additive
    });
    mat.uniforms.uMap.value = map || (additive ? r.glow : r.puff);
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 4 : 3;
    this.live = 0;
    rd.groups.effects.add(this.points);
  }

  // o: x y z, vx vy vz, life, size (start), grow (end size), alpha, color,
  // color2 (fades to), drag, grav, wind (0..1), fadeIn (share of life), spin.
  Pool.prototype.spawn = function (o) {
    var i = this.next; this.next = (i + 1) % this.cap;
    this.px[i] = o.x; this.py[i] = o.y; this.pz[i] = o.z;
    this.vx[i] = o.vx || 0; this.vy[i] = o.vy || 0; this.vz[i] = o.vz || 0;
    this.age[i] = 0; this.life[i] = o.life || 0.5;
    this.s0[i] = o.size || 0.1; this.s1[i] = o.grow === undefined ? this.s0[i] : o.grow;
    this.a0[i] = o.alpha === undefined ? 1 : o.alpha; this.fadeIn[i] = o.fadeIn || 0;
    this.drag[i] = o.drag || 0; this.grav[i] = o.grav || 0; this.wind[i] = o.wind || 0;
    this.spin[i] = o.spin === undefined ? (Math.random() - 0.5) * 1.5 : o.spin; this.rot[i] = Math.random() * 6.28;
    var c = o.color, c2 = o.color2 || c;
    this.cr[i] = c.r; this.cg[i] = c.g; this.cb[i] = c.b; this.c2r[i] = c2.r; this.c2g[i] = c2.g; this.c2b[i] = c2.b;
  };

  Pool.prototype.clear = function () { this.life.fill(0); this.size.array.fill(0); this.wiped = true; };

  Pool.prototype.update = function (dt, wind) {
    var P = this.pos.array, C = this.col.array, S = this.size.array, R = this.rotA.array, live = 0;
    for (var i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) { if (S[i] !== 0) { S[i] = 0; C[i * 4 + 3] = 0; } continue; }
      var age = (this.age[i] += dt), life = this.life[i];
      if (age >= life) { this.life[i] = 0; S[i] = 0; C[i * 4 + 3] = 0; continue; }
      live++;
      var t = age / life, k = Math.exp(-this.drag[i] * dt), w = this.wind[i];
      this.vx[i] *= k; this.vz[i] *= k; this.vy[i] = this.vy[i] * k - this.grav[i] * dt;
      this.px[i] += (this.vx[i] + wind.x * w) * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += (this.vz[i] + wind.z * w) * dt;
      if (this.grav[i] > 0 && this.py[i] < -0.05) { this.life[i] = 0; S[i] = 0; C[i * 4 + 3] = 0; continue; } // fell in the sea
      this.rot[i] += this.spin[i] * dt;
      P[i * 3] = this.px[i]; P[i * 3 + 1] = this.py[i]; P[i * 3 + 2] = this.pz[i];
      var e = 1 - (1 - t) * (1 - t);
      S[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * e;
      var fi = this.fadeIn[i] > 0 ? Math.min(1, t / this.fadeIn[i]) : 1;
      C[i * 4] = this.cr[i] + (this.c2r[i] - this.cr[i]) * t;
      C[i * 4 + 1] = this.cg[i] + (this.c2g[i] - this.cg[i]) * t;
      C[i * 4 + 2] = this.cb[i] + (this.c2b[i] - this.cb[i]) * t;
      C[i * 4 + 3] = this.a0[i] * fi * (1 - t) * (1 - t * 0.3);
      R[i] = this.rot[i];
    }
    if (live || this.live || this.wiped) {
      this.wiped = false;
      this.pos.needsUpdate = true; this.col.needsUpdate = true; this.size.needsUpdate = true; this.rotA.needsUpdate = true;
    }
    this.live = live;
  };

  // ---------- wreckage: planks, spars and casks ----------

  var M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  var ZERO = new THREE.Matrix4().makeScale(0, 0, 0), DIR = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);

  function instanced(rd, geo, mat, cap, order) {
    var m = new THREE.InstancedMesh(geo, mat, cap);
    m.frustumCulled = false; m.renderOrder = order || 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (var i = 0; i < cap; i++) m.setMatrixAt(i, ZERO);
    m.count = 0;
    rd.groups.effects.add(m);
    return m;
  }

  // Pieces are thrown up, fall, float for a while and go under (or, on land, lie and fade).
  function Bits(rd, geo, cap) {
    this.mesh = instanced(rd, geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }), cap);
    this.mesh.setColorAt(0, C.setHex(0xffffff));
    this.cap = cap; this.list = [];
  }
  Bits.prototype.spawn = function (o) { if (this.list.length >= this.cap) this.list.shift(); o.age = 0; o.rx = Math.random() * 6.28; o.ry = Math.random() * 6.28; o.rz = Math.random() * 6.28; this.list.push(o); };
  Bits.prototype.update = function (rd, dt, wind) {
    var m = this.mesh, n = 0, high = rd.fx.high;
    this.list = this.list.filter(function (b) { b.age += dt; return b.age < b.life; });
    this.list.forEach(function (b) {
      var floor = b.land !== undefined ? b.land : sea(rd, b.x, b.z) + 0.006;
      if (!b.down) {
        b.vy -= 5.5 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        b.rx += b.spin * dt; b.rz += b.spin * 0.7 * dt;
        if (b.y <= floor && b.vy < 0) {
          b.down = true; b.y = floor;
          if (b.land === undefined && high && b.big) splash(rd, b.x, b.z, 0.32, true);
        }
      } else if (b.land === undefined) { // afloat: settles flat, drifts, bobs
        var k = Math.exp(-dt * 1.6); b.vx *= k; b.vz *= k;
        b.x += (b.vx + wind.x * 0.06) * dt; b.z += (b.vz + wind.z * 0.06) * dt; b.ry += b.spin * 0.05 * dt;
        b.rx += (Math.round(b.rx / Math.PI) * Math.PI - b.rx) * Math.min(1, dt * 4); b.rz += (Math.round(b.rz / Math.PI) * Math.PI - b.rz) * Math.min(1, dt * 4);
        b.y = floor;
      }
      var end = Math.min(1, (b.life - b.age) / 0.9), sc = b.land !== undefined ? end : 0.4 + 0.6 * end;
      M.compose(P.set(b.x, b.y - (b.land === undefined ? (1 - end) * 0.05 : 0), b.z), Q.setFromEuler(E.set(b.rx, b.ry, b.rz)), S.set(b.sx * sc, b.sy * sc, b.sz * sc));
      m.setMatrixAt(n, M); m.setColorAt(n, C.setHex(b.color)); n++;
    });
    if (n || m.count) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    m.count = n;
  };

  // ---------- foam rings and columns of water ----------

  // Rings and plumes share a shader: instance colour times instance alpha.
  // foam: feathers a ring's edges and breaks it into lace as it fades.
  var FOAM = [
    "vec2 q = vRing; float r = length(q);",
    "float lace = eeN(q * 5.0 + vTurn) * 0.6 + eeN(q * 13.0 - vTurn) * 0.4;",
    "diffuseColor.a *= smoothstep(0.5, 0.8, r + (lace - 0.5) * 0.3) * (1.0 - smoothstep(0.84, 1.0, r + (lace - 0.5) * 0.12)) * smoothstep(0.62 - vFade * 0.62, 0.92 - vFade * 0.62, lace);"
  ].join("\n");
  var NOISE = [
    "float eeH(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }",
    "float eeN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(eeH(i), eeH(i + vec2(1, 0)), f.x), mix(eeH(i + vec2(0, 1)), eeH(i + vec2(1, 1)), f.x), f.y); }", ""
  ].join("\n");
  function fadeMaterial(foam) {
    var m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: !!foam, polygonOffsetFactor: -8, polygonOffsetUnits: -16 });
    m.onBeforeCompile = function (sh) {
      sh.vertexShader = "attribute float aFade; varying float vFade, vTurn; varying vec2 vRing;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvFade = aFade; vRing = position.xz; vTurn = instanceMatrix[3].x * 7.0 + instanceMatrix[3].z * 13.0;");
      sh.fragmentShader = "varying float vFade, vTurn; varying vec2 vRing;\n" + (foam ? NOISE : "") + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vFade;" + (foam ? FOAM : ""));
    };
    m.customProgramCacheKey = function () { return foam ? "ee-foam" : "ee-fade"; };
    return m;
  }
  // each(item, t) returns [height, opacity]; the matrix is set from item.
  function Fading(rd, geo, cap, order, pose, foam) {
    this.mesh = instanced(rd, geo, fadeMaterial(foam), cap, order);
    this.mesh.setColorAt(0, C.setHex(0xffffff));
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aFade", this.fade);
    this.cap = cap; this.list = []; this.pose = pose;
  }
  Fading.prototype.spawn = function (o) { if (this.list.length >= this.cap) this.list.shift(); o.age = 0; this.list.push(o); };
  Fading.prototype.update = function (rd, dt) {
    var m = this.mesh, n = 0, self = this;
    this.list = this.list.filter(function (r) { r.age += dt; return r.age < r.life; });
    this.list.forEach(function (r) {
      self.fade.array[n] = self.pose(rd, r, r.age / r.life);
      m.setMatrixAt(n, M); m.setColorAt(n, r.color); n++;
    });
    if (n || m.count) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; this.fade.needsUpdate = true; }
    m.count = n;
  };
  function poseRing(rd, r, t) {
    var s = r.size + r.grow * (1 - (1 - t) * (1 - t)), y = r.land !== undefined ? r.land : sea(rd, r.x, r.z) + 0.02;
    M.makeScale(s, 1, s); M.setPosition(r.x, y, r.z);
    return r.alpha * (1 - t);
  }
  function posePlume(rd, r, t) { // shoots up, hangs, collapses
    var h = r.h * Math.sin(Math.min(1, t * 1.15 + 0.08) * Math.PI * 0.92), w = r.w * (0.55 + 0.75 * t);
    M.makeRotationY(r.turn); M.scale(S.set(w, Math.max(0.001, h), w)); M.setPosition(r.x, sea(rd, r.x, r.z), r.z);
    return 0.9 * (1 - t * t);
  }
  function plumeGeometry() { // a ragged, flaring crown of water
    var pos = [], n = 9, i;
    var pt = function (i, top) { var a = i / n * Math.PI * 2, r = top ? 1 : 0.42, y = top ? 0.72 + 0.28 * K.rand(i % n, 3) : 0; return [Math.cos(a) * r * (top ? 0.8 + 0.35 * K.rand(i % n, 9) : 1), y, Math.sin(a) * r]; };
    for (i = 0; i < n; i++) { var a = pt(i), b = pt(i + 1), c = pt(i, 1), m = [Math.cos((i + 0.5) / n * 6.283) * 0.7, 0.42, Math.sin((i + 0.5) / n * 6.283) * 0.7]; [a, b, m, a, m, c, b, pt(i + 1, 1), m].forEach(function (p) { pos.push(p[0], p[1], p[2]); }); }
    // and a jet up the middle
    for (i = 0; i < 4; i++) { var q = i * Math.PI / 2; pos.push(Math.cos(q) * 0.3, 0, Math.sin(q) * 0.3, Math.cos(q + 1.6) * 0.3, 0, Math.sin(q + 1.6) * 0.3, 0, 1.25, 0); }
    var g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }

  // ---------- setup ----------

  function init(rd) {
    var r = resources(), high = rd.quality !== "low";
    var streak = new THREE.CylinderGeometry(1, 0.05, 1, 6, 1, true); streak.rotateZ(-Math.PI / 2); streak.translate(-0.5, 0, 0); // from the ball (x 0) back to a point
    rd.fx = {
      smoke: new Pool(rd, high ? 3000 : 1100, false), glow: new Pool(rd, high ? 1500 : 600, true), chips: new Pool(rd, high ? 700 : 220, false, r.chip),
      planks: new Bits(rd, new THREE.BoxGeometry(1, 1, 1), high ? 170 : 60), casks: new Bits(rd, new THREE.CylinderGeometry(0.42, 0.42, 1, 7), high ? 26 : 10),
      rings: new Fading(rd, new THREE.RingGeometry(0.5, 1, 40).rotateX(-Math.PI / 2), 70, 2, poseRing, true),
      plumes: new Fading(rd, plumeGeometry(), 44, 3, posePlume),
      balls: instanced(rd, new THREE.SphereGeometry(1, 10, 7), new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.38, metalness: 0.5, emissive: 0x30261c, emissiveIntensity: 0.4 }), 220),
      links: instanced(rd, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.4, metalness: 0.6 }), 60),
      streaks: instanced(rd, streak, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false }), 160, 3),
      pending: [], burn: {}, high: high, trailTick: 0, time: 0, load: 0, slow: 0, lastReal: 0
    };
    rd.fx.streaks.setColorAt(0, C.setHex(0xffffff));
    rd.shots = new Map(); // projectile -> where it left the gun
    // One light that flares with the biggest gun of the moment.
    var flash = new THREE.PointLight(0xffb060, 0, 3.5, 2);
    rd.groups.effects.add(flash);
    rd.fx.flash = flash;
  }

  // Wipes everything: a new battle, a reset or a cleared sea starts clean.
  function clear(rd) {
    var fx = rd.fx;
    [fx.smoke, fx.glow, fx.chips].forEach(function (p) { p.clear(); });
    [fx.planks, fx.casks, fx.rings, fx.plumes].forEach(function (p) { p.list = []; });
    fx.pending = []; fx.burn = {}; fx.flash.intensity = 0; rd.shots.clear();
  }

  // ---------- helpers ----------

  var V = new THREE.Vector3(), colours = {};
  function col(hex) { return colours[hex] || (colours[hex] = new THREE.Color(hex)); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function env(rd) { return rd.env || { wind: { x: 0.3, z: 0 }, smoke: col(0xffffff), night: 0 }; }
  var litC = {}, litAt = -1;
  function lit(rd, hex) { // a colour under this battle's light, worked out once a frame
    if (litAt !== rd.fx.time) { litC = {}; litAt = rd.fx.time; }
    return litC[hex] || (litC[hex] = col(hex).clone().multiply(env(rd).smoke));
  }
  function sea(rd, x, z) { return EE.world3d.seaHeight(x, z, rd.time || 0); }
  function later(rd, delay, fn) { if (delay <= 0) fn(); else rd.fx.pending.push({ at: rd.fx.time + delay, fn: fn }); }
  // How many of `count` to make. Low quality halves it; a crowded sky thins it
  // further, decoration (deco) long before anything that tells the player something.
  function some(rd, count, deco) {
    var fx = rd.fx, k = fx.high ? 1 : 0.5;
    k *= 1 - fx.load * (deco ? 0.85 : 0.35);
    var v = count * k, whole = Math.floor(v);
    return whole + (Math.random() < v - whole ? 1 : 0);
  }
  function ring(rd, x, z, size, grow, life, alpha, hex, land) { rd.fx.rings.spawn({ x: x, z: z, size: size, grow: grow, life: life, alpha: alpha, color: lit(rd, hex || 0xffffff).clone(), land: land }); }
  function lightFlash(rd, x, y, z, power) {
    var f = rd.fx.flash, nightBoost = 1 + env(rd).night * 1.5;
    if (f.intensity > power * nightBoost * 0.6) return; // a bigger flash is still showing
    f.position.set(x, y + 0.25, z);
    f.intensity = power * nightBoost;
  }
  // A point of a ship's model in the world. p: { x, y, z } in the model's axes.
  function shipPoint(obj, p) { return obj.userData.body.localToWorld(V.set(p.x, p.y, p.z)); }

  // ---------- recipes ----------

  // Powder smoke blown out along (dx, dz), spreading and drifting.
  var POWDER = [0xf6f1e6, 0xd6d0c6, 0xb4aea6];
  function smokePuffs(rd, x, y, z, dx, dz, count, o) {
    var fx = rd.fx, a0 = Math.atan2(dz, dx), aim = dx || dz, sp0 = o.speed, wide = o.spread || 0.35;
    for (var i = 0, c = some(rd, count, o.deco); i < c; i++) {
      var f = Math.random(), sp = sp0 * (0.25 + 0.75 * f), a = aim ? a0 + rnd(-wide, wide) * (1.2 - f * 0.6) : Math.random() * 6.283;
      fx.smoke.spawn({ x: x + rnd(-0.02, 0.02), y: y + rnd(-0.015, 0.03), z: z + rnd(-0.02, 0.02),
        vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(0.04, 0.2) + (o.rise || 0), drag: o.drag || 2.6, wind: 1,
        life: rnd(o.life * 0.65, o.life), size: o.size, grow: rnd(o.grow * 0.65, o.grow), alpha: Math.min(0.95, o.alpha * 1.45),
        fadeIn: 0.05, color: lit(rd, o.tint || POWDER[i % 3]), color2: lit(rd, o.tint2 || 0xbdb8b0) }); // mixed greys give the cloud body
    }
  }

  // A tongue of flame: bright at the muzzle, long or broad to suit the gun.
  function muzzleFlash(rd, x, y, z, dx, dz, size, long, broad) {
    var g = rd.fx.glow, i;
    g.spawn({ x: x + dx * size * 0.2, y: y, z: z + dz * size * 0.2, life: 0.1, size: size, grow: size * 1.35, color: col(0xfff4d0), color2: col(0xff9a30), spin: 0 });
    for (i = 1; i <= 4; i++) g.spawn({ x: x + dx * i * long * 0.25, y: y, z: z + dz * i * long * 0.25, vx: dx * long * 2, vz: dz * long * 2, drag: 6, life: 0.075 + i * 0.012, size: size * (0.85 - i * 0.14), grow: size * 0.2, color: col(0xffd060), color2: col(0xff5a10), spin: 0 });
    for (i = 0; i < some(rd, 5); i++) { // sparks of burning wad
      var a = Math.atan2(dz, dx) + rnd(-broad, broad), sp = rnd(1.5, 4.5);
      g.spawn({ x: x, y: y, z: z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(-0.1, 0.9), drag: 3, grav: 3, life: rnd(0.14, 0.32), size: 0.035, grow: 0.012, color: col(0xffd070), color2: col(0xff4a08) });
    }
  }

  // The signal fort's alarm gun, fired blank: all flash and smoke, no shot.
  function alarmGun(rd, p, dx, dz) {
    muzzleFlash(rd, p.x, p.y, p.z, dx, dz, 0.46, 0.3, 0.4);
    smokePuffs(rd, p.x, p.y, p.z, dx, dz, 12, { speed: 2, spread: 0.45, life: 2.8, size: 0.2, grow: 0.8, alpha: 0.72 });
    lightFlash(rd, p.x, p.y, p.z, 5);
  }

  // Where a battery's shot leaves the gun, once the gun has swung to it.
  function muzzlePoint(rd, e) {
    var obj = rd.towers && rd.towers[e.towerId], p = obj && EE.towers3d.fire(obj, e);
    if (p) return { x: p.x, y: p.y, z: p.z };
    return { x: e.x + Math.cos(e.angle) * 0.3, y: EE.world3d.heightAt(rd, Math.floor(e.x), Math.floor(e.y)) + 0.2, z: e.y + Math.sin(e.angle) * 0.3 };
  }

  function onFire(rd, e) {
    if (e.side) { broadside(rd, e); return; }
    var dx = Math.cos(e.angle), dz = Math.sin(e.angle), m = muzzlePoint(rd, e);
    switch (e.towerType) {
      case "marines": // a sharp snap and a small puff
        rd.fx.glow.spawn({ x: m.x, y: m.y, z: m.z, life: 0.07, size: 0.13, grow: 0.17, color: col(0xfff4c0), color2: col(0xffa040), spin: 0 });
        rd.fx.glow.spawn({ x: m.x + dx * 0.05, y: m.y, z: m.z + dz * 0.05, vx: dx, vz: dz, life: 0.06, size: 0.08, grow: 0.04, color: col(0xffd070), spin: 0 });
        smokePuffs(rd, m.x, m.y, m.z, dx, dz, 3, { speed: 0.8, life: 1.5, size: 0.06, grow: 0.26, alpha: 0.55 });
        break;
      case "carronade": // short, broad and heavy
        muzzleFlash(rd, m.x, m.y, m.z, dx, dz, 0.42, 0.14, 0.7);
        smokePuffs(rd, m.x, m.y, m.z, dx, dz, 9, { speed: 1.7, spread: 0.75, life: 2.6, size: 0.2, grow: 0.78, alpha: 0.72 });
        smokePuffs(rd, m.x, m.y, m.z, dx, dz, 5, { speed: 0.7, spread: 1.2, life: 1.8, size: 0.12, grow: 0.5, alpha: 0.5, deco: true });
        lightFlash(rd, m.x, m.y, m.z, 3.2);
        break;
      case "longgun": // a narrow jet, thrown far
        muzzleFlash(rd, m.x, m.y, m.z, dx, dz, 0.3, 0.42, 0.16);
        smokePuffs(rd, m.x, m.y, m.z, dx, dz, 11, { speed: 4.2, spread: 0.13, life: 3, size: 0.11, grow: 0.62, alpha: 0.62, drag: 3.2 });
        lightFlash(rd, m.x, m.y, m.z, 3);
        break;
      default: // chain shot: a flash and a spray of sparks
        muzzleFlash(rd, m.x, m.y, m.z, dx, dz, 0.27, 0.16, 0.5);
        smokePuffs(rd, m.x, m.y, m.z, dx, dz, 7, { speed: 2, spread: 0.45, life: 2.4, size: 0.11, grow: 0.52, alpha: 0.55 });
        lightFlash(rd, m.x, m.y, m.z, 2);
    }
  }

  // HMS Victory: a rolling broadside, bow to stern, along the side that fired.
  // It is one shot to the game; the ripple is only how it is shown.
  var RIPPLE = 0.42; // seconds from her bow gun to her stern gun
  function broadside(rd, e) {
    var h = e.heading || 0, cx = Math.cos(h), cz = Math.sin(h), nx = -cz * e.side, nz = cx * e.side, obj = rd.towers[e.towerId], N = rd.fx.high ? 11 : 7;
    if (obj) EE.towers3d.fire(obj, e);
    var y0 = sea(rd, e.x, e.y);
    for (var k = 0; k < N; k++) (function (k) {
      later(rd, k / (N - 1) * RIPPLE, function () {
        var f = 0.5 - k / (N - 1), deck = (k * 2) % 3, along = f * 1.06, out = 0.235 - 0.05 * Math.abs(f) - deck * 0.012, y = y0 + 0.05 + deck * 0.062;
        var x = e.x + cx * along + nx * out, z = e.y + cz * along + nz * out;
        muzzleFlash(rd, x, y, z, nx, nz, 0.22, 0.16, 0.3);
        rd.fx.glow.spawn({ x: x + cx * 0.05, y: y0 + 0.05 + ((deck + 1) % 3) * 0.062, z: z + cz * 0.05, life: 0.1, size: 0.15, grow: 0.2, color: col(0xffe090), color2: col(0xff7a20), spin: 0 });
        smokePuffs(rd, x, y, z, nx, nz, 4.5, { speed: 2.3, spread: 0.3, life: 3.2, size: 0.13, grow: 0.62, alpha: 0.6 });
        if (k % 3 === 0) lightFlash(rd, x, y, z, 3.6);
      });
    })(k);
  }

  // Oak splinters: angular slivers, and at full power a few whole planks.
  function splinters(rd, x, y, z, count, power, planks) {
    var fx = rd.fx, i, a, sp;
    for (i = 0; i < some(rd, count); i++) {
      a = Math.random() * 6.283; sp = rnd(0.4, 1.7) * power;
      fx.chips.spawn({ x: x, y: y, z: z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(1, 2.6) * power, grav: 6, life: rnd(0.6, 1.1), size: rnd(0.045, 0.085), alpha: 1.6, spin: rnd(-14, 14), color: lit(rd, [0x8a5a2c, 0xc89a62, 0x5a3a20][i % 3]) });
    }
    for (i = 0; i < some(rd, planks || 0, true); i++) plank(rd, x, y, z, power, 2.6);
  }
  function plank(rd, x, y, z, power, life, land) {
    var a = Math.random() * 6.283, sp = rnd(0.3, 1.1) * power, long = Math.random() < 0.25;
    rd.fx.planks.spawn({ x: x, y: y, z: z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(1.1, 2.2) * power, spin: rnd(-9, 9), life: rnd(life * 0.7, life), land: land, big: long,
      sx: long ? rnd(0.18, 0.3) : rnd(0.06, 0.12), sy: long ? 0.014 : 0.01, sz: long ? 0.014 : rnd(0.018, 0.032), color: long ? 0x5a3d22 : [0x8a6238, 0x6b4526, 0xb98a55, 0x2a2018][Math.floor(Math.random() * 4)] });
  }

  function onHit(rd, e) {
    var obj = rd.ships[e.enemyId], fx = rd.fx, x = e.x, z = e.y, y = sea(rd, x, z) + 0.16, i, a, sp;
    if (obj) {
      EE.ships3d.hit(obj, e);
      var W = obj.userData.wounds, p = shipPoint(obj, W[Math.floor(Math.random() * W.length)]);
      x = p.x; y = p.y; z = p.z;
    }
    switch (e.towerType) {
      case "marines": // a tick of dust and a chip or two
        fx.smoke.spawn({ x: x, y: y, z: z, vy: 0.2, wind: 0.5, life: 0.5, size: 0.04, grow: 0.13, alpha: 0.5, color: lit(rd, 0xb8a88c) });
        splinters(rd, x, y, z, 2, 0.5);
        return;
      case "chainshot": // sparks, and canvas and cordage cut from the rigging
        var top = obj ? obj.userData.look.mastH * 0.6 : 0.3;
        for (i = 0; i < some(rd, 9); i++) {
          a = Math.random() * 6.283; sp = rnd(1, 2.6);
          fx.glow.spawn({ x: x, y: y + top * 0.5, z: z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(0.3, 1.6), grav: 4, drag: 1, life: rnd(0.16, 0.32), size: 0.05, grow: 0.015, color: col(0xfff0b0), color2: col(0xff7020) });
        }
        for (i = 0; i < some(rd, 6); i++) {
          a = Math.random() * 6.283;
          fx.chips.spawn({ x: x, y: y + top * rnd(0.4, 1.1), z: z, vx: Math.cos(a) * 0.5, vz: Math.sin(a) * 0.5, vy: rnd(0.2, 0.7), grav: 1, drag: 2, wind: 0.8, life: rnd(1, 1.7), size: rnd(0.06, 0.12), alpha: 1.3, spin: rnd(-6, 6), color: lit(rd, i % 3 ? 0xf3ead2 : 0x6b5434) });
        }
        return;
    }
    var pw = e.towerType === "victory" ? 1.25 : e.towerType === "longgun" ? 1.05 : 0.9;
    splinters(rd, x, y, z, 11 * pw, pw, 2 * pw);
    smokePuffs(rd, x, y, z, 0, 0, 3, { speed: 0.35, life: 1.1, size: 0.1, grow: 0.34 * pw, alpha: 0.5, tint: 0x9a8f80, tint2: 0x7a7268 });
    fx.glow.spawn({ x: x, y: y, z: z, life: 0.1, size: 0.2 * pw, grow: 0.3 * pw, color: col(0xffc070), color2: col(0xff6018), spin: 0 });
  }

  // A column of water, droplets and rings of foam.
  function splash(rd, x, z, scale, small) {
    var y = sea(rd, x, z) + 0.02, foam = lit(rd, 0xf4f8fa);
    if (!small) rd.fx.plumes.spawn({ x: x, z: z, h: 0.62 * scale, w: 0.13 * scale, life: 0.5 + 0.2 * scale, turn: Math.random() * 6.3, color: foam.clone() });
    for (var i = 0; i < some(rd, (small ? 5 : 11) * scale, small); i++) {
      var a = Math.random() * 6.283, sp = rnd(0.15, 0.6) * scale;
      rd.fx.smoke.spawn({ x: x, y: y, z: z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(1.3, 2.8) * Math.sqrt(scale), grav: 7, life: rnd(0.5, 0.8), size: rnd(0.035, 0.065) * Math.sqrt(scale), grow: 0.02, alpha: 1.2, color: foam });
    }
    ring(rd, x, z, 0.05 * scale, 0.4 * scale, 1.1, 0.75);
    if (!small) later(rd, 0.16, function () { ring(rd, x, z, 0.05 * scale, 0.62 * scale, 1.5, 0.42); });
  }

  function burst(rd, e) {
    var r = e.radius || 0.8, i;
    if (e.towerType === "chainshot") { // the chain lashes round
      for (i = 0; i < some(rd, 14); i++) {
        var a = i / 14 * 6.283;
        rd.fx.glow.spawn({ x: e.x + Math.cos(a) * r * 0.3, y: sea(rd, e.x, e.y) + 0.26, z: e.y + Math.sin(a) * r * 0.3,
          vx: -Math.sin(a) * 2 + Math.cos(a) * 0.8, vz: Math.cos(a) * 2 + Math.sin(a) * 0.8, vy: rnd(0, 0.6), drag: 3, grav: 1, life: rnd(0.18, 0.32), size: 0.042, color: col(0xfff0c0), color2: col(0xff8030) });
      }
      return;
    }
    var y = sea(rd, e.x, e.y) + 0.15;
    rd.fx.glow.spawn({ x: e.x, y: y, z: e.y, life: 0.16, size: r * 0.6, grow: r * 1.0, color: col(0xffdc90), color2: col(0xff6a18), spin: 0 });
    for (var k = 0; k < some(rd, 4); k++) { var b = Math.random() * 6.283, d = rnd(r * 0.35, r * 0.85); splash(rd, e.x + Math.cos(b) * d, e.y + Math.sin(b) * d, 0.62); }
    splinters(rd, e.x, y, e.y, 7, 1.1, 2);
    smokePuffs(rd, e.x, y, e.y, 0, 0, 6, { speed: 1.1, life: 2, size: 0.15, grow: 0.55, alpha: 0.5, tint: 0xb4aca0, tint2: 0x8f887e });
    ring(rd, e.x, e.y, r * 0.25, r * 0.8, 0.9, 0.6);
    lightFlash(rd, e.x, y, e.y, 2.6);
  }

  function fireball(rd, x, z, power, y) {
    y = y === undefined ? sea(rd, x, z) + 0.12 : y;
    var g = rd.fx.glow, i;
    g.spawn({ x: x, y: y + 0.08, z: z, life: 0.2, size: 0.42 * power, grow: 0.72 * power, color: col(0xffe6b0), color2: col(0xff5010), spin: 0 });
    for (i = 0; i < some(rd, 9 * power); i++) { // rolling fire
      var a = Math.random() * 6.283;
      g.spawn({ x: x + Math.cos(a) * 0.06, y: y, z: z + Math.sin(a) * 0.06, vx: Math.cos(a) * rnd(0.3, 0.9) * power, vz: Math.sin(a) * rnd(0.3, 0.9) * power, vy: rnd(0.5, 1.4) * power, drag: 2.5, life: rnd(0.35, 0.7), size: rnd(0.16, 0.26) * power, grow: 0.06, color: col(0xffc050), color2: col(0xc82400) });
    }
    for (i = 0; i < some(rd, 12 * power); i++) { // embers
      var b = Math.random() * 6.283, sp = rnd(0.5, 2.2) * power;
      g.spawn({ x: x, y: y, z: z, vx: Math.cos(b) * sp, vz: Math.sin(b) * sp, vy: rnd(1, 2.6) * power, grav: 3.5, drag: 0.8, life: rnd(0.4, 1), size: rnd(0.03, 0.05), color: col(0xffd070), color2: col(0xff3000) });
    }
    smokePuffs(rd, x, y + 0.1, z, 0, 0, 6 * power, { speed: 0.5, rise: 0.2, life: 2.6, size: 0.16, grow: 0.7, alpha: 0.6, tint: 0x4a423a, tint2: 0x78706a });
    lightFlash(rd, x, y, z, 3.4 * power);
  }

  // ---------- a ship lost ----------

  var BULK = { flagship: 1.7, liner: 1.35, longboat: 0.55, gunboat: 0.85, cutter: 0.8, raider: 0.95 };

  // The blow that finishes her. What follows is played out by sinking().
  function sunk(rd, e) {
    var big = BULK[e.enemyType] || 1, y = sea(rd, e.x, e.y) + 0.12, burn = e.towerType;
    splinters(rd, e.x, y, e.y, 16 * big, 1.1, 5 * big);
    smokePuffs(rd, e.x, y, e.y, 0, 0, 6 * big, { speed: 0.7, life: 1.8, size: 0.14, grow: 0.5 * big, alpha: 0.55, tint: 0xa89f92, tint2: 0x857e74 });
    ring(rd, e.x, e.y, 0.2 * big, 0.8 * big, 1.4, 0.6);
    if (big > 0.6) rd.fx.glow.spawn({ x: e.x, y: y, z: e.y, life: 0.14, size: 0.34 * big, grow: 0.5 * big, color: col(0xffd890), color2: col(0xff6018), spin: 0 });
  }

  // The magazine goes up: a white-hot flash, a pillar of fire and smoke, and
  // half her timbers in the air. Only for show; nothing near her is touched.
  function magazine(rd, x, z, big) {
    var y = sea(rd, x, z) + 0.15, g = rd.fx.glow, i;
    g.spawn({ x: x, y: y + 0.15, z: z, life: 0.24, size: 1.1 * big, grow: 1.7 * big, color: col(0xfff8e0), color2: col(0xff9a30), spin: 0 });
    g.spawn({ x: x, y: y + 0.3, z: z, life: 0.5, size: 0.7 * big, grow: 1.0 * big, color: col(0xffc860), color2: col(0xd83a00), spin: 0 });
    for (i = 0; i < some(rd, 34); i++) { // the pillar
      var a = Math.random() * 6.283, h = Math.random();
      g.spawn({ x: x + Math.cos(a) * 0.1, y: y, z: z + Math.sin(a) * 0.1, vx: Math.cos(a) * rnd(0.1, 0.9) * (1.3 - h), vz: Math.sin(a) * rnd(0.1, 0.9) * (1.3 - h), vy: 0.8 + h * 2.4, drag: 1.7, life: rnd(0.5, 1.1), size: rnd(0.2, 0.4) * big, grow: 0.1, color: col(0xffd060), color2: col(0xb82000) });
    }
    for (i = 0; i < some(rd, 26, true); i++) { var b = Math.random() * 6.283, sp = rnd(0.8, 3); g.spawn({ x: x, y: y, z: z, vx: Math.cos(b) * sp, vz: Math.sin(b) * sp, vy: rnd(1.5, 4), grav: 3.6, drag: 0.6, life: rnd(0.7, 1.5), size: rnd(0.03, 0.055), color: col(0xffd070), color2: col(0xff3000) }); }
    for (i = 0; i < some(rd, 20); i++) { // the cloud
      var c = Math.random() * 6.283, u = Math.random();
      rd.fx.smoke.spawn({ x: x, y: y + 0.1 + u * 0.3, z: z, vx: Math.cos(c) * rnd(0.2, 1.1), vz: Math.sin(c) * rnd(0.2, 1.1), vy: 0.35 + u * 1.3, drag: 1.8, wind: 0.8, life: rnd(1.7, 3), size: 0.26, grow: rnd(0.7, 1.15) * big, alpha: 0.72, fadeIn: 0.08, color: lit(rd, i % 3 ? 0x4a423b : 0x6e655b), color2: lit(rd, 0x8f887f) });
    }
    splinters(rd, x, y, z, 26, 1.7, 0);
    for (i = 0; i < some(rd, 16); i++) plank(rd, x + rnd(-0.2, 0.2), y + 0.1, z + rnd(-0.2, 0.2), 1.7, 5);
    [[0.3, 1.9, 1.5, 0.85], [0.2, 2.6, 2.3, 0.5]].forEach(function (r) { ring(rd, x, z, r[0] * big, r[1] * big, r[2], r[3]); });
    for (i = 0; i < some(rd, 6); i++) { var q = i / 6 * 6.283; splash(rd, x + Math.cos(q) * 0.55 * big, z + Math.sin(q) * 0.55 * big, 0.9); }
    lightFlash(rd, x, y, z, 11);
  }

  // Each frame, for every ship on her way down: foam and bubbles where the sea
  // comes in, fire until it is drowned, the magazine, and what floats off.
  function sinking(rd, dt) {
    rd.sinking.forEach(function (obj) {
      var u = obj.userData, p = u.pose, plan = u.plan;
      if (!p || dt <= 0) return;
      var big = BULK[u.type] || 1, k = u.look, S0 = EE.ships3d.SCALE, x = obj.position.x, z = obj.position.z, ca = Math.cos(u.heading || 0), sa = Math.sin(u.heading || 0);
      if (plan.boom && p.f >= plan.boom && !u.boomed) { u.boomed = true; magazine(rd, x, z, big); }
      if (!u.floats && p.f > 0.3) { // timber, casks and a spar work loose
        u.floats = true;
        for (var i = 0; i < some(rd, 3 + 6 * big, true); i++) { var d0 = rnd(-0.4, 0.4) * k.len; plank(rd, x + ca * d0, sea(rd, x, z) + 0.02, z + sa * d0, 0.45, 5.5); }
        for (i = 0; i < some(rd, 2.4 * big, true); i++) { var a = Math.random() * 6.283; rd.fx.casks.spawn({ x: x, y: sea(rd, x, z), z: z, vx: Math.cos(a) * 0.4, vz: Math.sin(a) * 0.4, vy: 0.8, spin: rnd(-4, 4), life: rnd(3, 5.5), sx: 0.05, sy: 0.065, sz: 0.05, color: 0x7a4f2a }); }
      }
      // white water along the part of her still showing
      var wash = tick(rd, "w" + u.seed, dt, (14 + 26 * big) * Math.sin(Math.min(1, p.f * 1.1) * Math.PI), true);
      while (wash-- > 0) {
        var d = rnd(-0.5, 0.5) * k.len * S0, s = (Math.random() < 0.5 ? -1 : 1) * k.beam * S0 * rnd(0.3, 0.6), wx = x + ca * d - sa * s, wz = z + sa * d + ca * s;
        rd.fx.smoke.spawn({ x: wx, y: sea(rd, wx, wz) + 0.02, z: wz, vy: rnd(0.05, 0.3), vx: rnd(-0.12, 0.12), vz: rnd(-0.12, 0.12), life: rnd(0.4, 0.9), size: rnd(0.04, 0.08), grow: rnd(0.12, 0.24), alpha: 0.75, color: lit(rd, 0xf4f8fa) });
      }
      if (p.depth < 0.45 && (plan.style === "wreck" || plan.style === "magazine" || u.burning || (u.fires && p.f < 0.4))) burnAt(rd, obj, dt, "k" + u.seed, plan.style === "magazine" && p.f < plan.boom ? 0.6 : 1.1 * big, 1 - p.depth * 2);
      if (!u.gone && p.f > 0.86) { // the sea closes
        u.gone = true;
        ring(rd, x, z, 0.12 * big, 0.95 * big, 2, 0.6);
        later(rd, 0.35, function () { ring(rd, x, z, 0.1 * big, 1.2 * big, 2.4, 0.35); });
        for (i = 0; i < some(rd, 9 * big, true); i++) later(rd, rnd(0, 1.1), function () { var bx = x + rnd(-0.2, 0.2) * big, bz = z + rnd(-0.2, 0.2) * big; rd.fx.smoke.spawn({ x: bx, y: sea(rd, bx, bz) + 0.01, z: bz, vy: 0.07, life: rnd(0.4, 0.8), size: rnd(0.025, 0.05), grow: 0.09, alpha: 0.95, color: lit(rd, 0xffffff) }); });
      }
    });
  }

  // ---------- building and the yard ----------

  function works(rd, x, z, big) {
    var sx = Math.floor(x), sz = Math.floor(z), y = EE.world3d.heightAt(rd, sx, sz), water = y <= 0.01, i;
    if (water) { splash(rd, x + 0.3, z, 0.6); splash(rd, x - 0.35, z + 0.1, 0.5); ring(rd, x, z, 0.4, 0.9, 1.2, 0.6); y = 0.15; }
    else for (i = 0; i < some(rd, 9 * big); i++) {
      var a = Math.random() * 6.283;
      rd.fx.smoke.spawn({ x: x + Math.cos(a) * 0.3, y: y + 0.04, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * 0.55, vz: Math.sin(a) * 0.55, vy: rnd(0.1, 0.4), drag: 2, wind: 0.4, life: rnd(0.7, 1.3), size: 0.12, grow: 0.36, alpha: 0.6, color: lit(rd, 0xe2cfa4) });
    }
    for (i = 0; i < some(rd, 8 * big); i++) { var b = Math.random() * 6.283; rd.fx.chips.spawn({ x: x, y: y + 0.2, z: z, vx: Math.cos(b) * rnd(0.4, 1.2), vz: Math.sin(b) * rnd(0.4, 1.2), vy: rnd(1.2, 2.2), grav: 6, life: rnd(0.5, 0.8), size: rnd(0.05, 0.09), alpha: 1.5, spin: rnd(-12, 12), color: lit(rd, i % 2 ? 0xc89a62 : 0x8a5a2c) }); }
    if (!water) { for (i = 0; i < some(rd, 3 * big, true); i++) plank(rd, x, y + 0.15, z, 0.8, 1.1, y + 0.03); ring(rd, x, z, 0.25, 0.4, 0.5, 0.55, 0xe9d3a0, y + 0.03); }
    K.G.uBuilt.value.set(x, z, 0, big > 1 ? 1 : 0.55); // a brief glint on the new work
  }

  // England Expects: as the gold light reaches each battery the signal quickens
  // (never a Semaphore station, which has no guns to quicken), a ring of gold
  // opens at its foot and a few glints rise. Timed to towers3d's sweep.
  function hail(rd, state) {
    var from = rd.signalSpot ? rd.signalSpot.c + 0.5 : rd.map.cols;
    state.towers.forEach(function (t) {
      if (t.type === "semaphore") return;
      later(rd, Math.abs(from - t.x) / (rd.map.cols + 3) * 1.5, function () {
        if (!rd.towers[t.id]) return;
        var y = t.type === "victory" ? undefined : rd.towers[t.id].position.y + 0.035;
        ring(rd, t.x, t.y, 0.45, 0.4, 1.3, 1, 0xffc23c, y); ring(rd, t.x, t.y, 0.35, 0.2, 0.8, 0.9, 0xffe08a, y);
        for (var i = 0; i < some(rd, 8, true); i++) { var a = Math.random() * 6.283; rd.fx.glow.spawn({ x: t.x + Math.cos(a) * 0.4, y: (y || 0.1) + 0.05, z: t.y + Math.sin(a) * 0.4, vy: rnd(0.3, 0.7), drag: 0.8, life: rnd(0.8, 1.4), size: 0.045, grow: 0.015, color: col(0xffd060), color2: col(0xff9a20) }); }
      });
    });
  }

  function handleEvents(rd, events, state) {
    events.forEach(function (e) {
      switch (e.type) {
        case "fire": onFire(rd, e); break;
        case "hit": onHit(rd, e); break;
        case "miss": if (e.towerType === "marines") splash(rd, e.x, e.y, 0.35, true); else splash(rd, e.x, e.y, e.towerType === "chainshot" ? 0.7 : 1.05); break;
        case "burst": burst(rd, e); break;
        case "sunk": sunk(rd, e); break;
        case "build": works(rd, e.x, e.y, 1); break;
        case "upgrade": works(rd, e.x, e.y, 1.5); break;
        case "sell": works(rd, e.x, e.y, 0.9); K.G.uBuilt.value.w = 0; break;
        case "signal": hail(rd, state); break;
        case "ram": fireball(rd, e.x, e.y, 1.25); splinters(rd, e.x, 0.2, e.y, 14, 1.2, 5); ring(rd, e.x, e.y, 0.2, 0.9, 1, 0.7); break;
        case "ignite": fireball(rd, e.x, e.y, e.spread ? 0.45 : 0.7); break;
        case "fireshipLost": splash(rd, e.x, e.y, 0.7); fireball(rd, e.x, e.y, 0.5); splinters(rd, e.x, 0.12, e.y, 6, 0.8, 3); break;
        case "launch": splash(rd, e.x, e.y, 0.5); break;
      }
    });
  }

  // ---------- continuous effects ----------

  // How many particles a steady source owes this frame.
  function tick(rd, key, dt, perSec, deco) {
    var fx = rd.fx, rate = (fx.high ? 1 : 0.5) * (1 - fx.load * (deco ? 0.8 : 0.45)), acc = (fx.burn[key] || 0) + dt * perSec * rate, count = Math.floor(acc);
    fx.burn[key] = acc - count; fx.seen[key] = true;
    return Math.min(count, 12);
  }

  // A blaze over a whole ship. fade: 1 full, 0 out.
  function burnAt(rd, obj, dt, key, size, fade) {
    var fx = rd.fx, u = obj.userData, W = u.wounds, len = u.look.len, wind = env(rd).wind;
    var i, p, f = tick(rd, "f" + key, dt, (26 + len * 46) * fade);
    for (i = 0; i < f; i++) {
      p = shipPoint(obj, W[Math.floor(Math.random() * W.length)]);
      fx.glow.spawn({ x: p.x + rnd(-0.05, 0.05), y: p.y + rnd(0, 0.06), z: p.z + rnd(-0.05, 0.05), vy: rnd(0.35, 0.9), vx: wind.x * 0.3, vz: wind.z * 0.3, life: rnd(0.28, 0.55), size: rnd(0.13, 0.24) * (0.7 + size * 0.3), grow: 0.04, color: col(Math.random() < 0.5 ? 0xffca58 : 0xff8c30), color2: col(0xc02000) });
    }
    for (i = tick(rd, "s" + key, dt, 7 * fade); i > 0; i--) {
      p = shipPoint(obj, W[Math.floor(Math.random() * W.length)]);
      fx.smoke.spawn({ x: p.x, y: p.y + 0.12, z: p.z, vy: rnd(0.35, 0.6), wind: 1, drag: 0.5, life: rnd(1.8, 2.8), size: 0.12, grow: rnd(0.42, 0.7), alpha: 0.5, fadeIn: 0.1, color: lit(rd, 0x3a3430), color2: lit(rd, 0x7a736c) });
    }
    if (Math.random() < dt * 3 * fade) { p = shipPoint(obj, W[0]); fx.glow.spawn({ x: p.x, y: p.y + 0.1, z: p.z, vy: rnd(0.8, 1.5), vx: rnd(-0.4, 0.4), vz: rnd(-0.4, 0.4), wind: 0.6, life: rnd(0.6, 1.1), size: 0.03, color: col(0xffd070), color2: col(0xff3000) }); }
  }

  // Wounded ships: wisps, then steady smoke and small fires, then dark smoke.
  function emitters(rd, state, dt) {
    var fx = rd.fx;
    state.enemies.forEach(function (e) {
      var obj = rd.ships[e.id];
      if (!obj) return;
      var u = obj.userData, W = u.wounds, len = u.look.len, i, p, w;
      if (u.burning) burnAt(rd, obj, dt, "b" + e.id, 1, 1);
      if (!u.stage || u.type === "longboat" && u.stage < 3) return;
      // Smoke comes and goes, each ship to her own rhythm.
      var gust = Math.sin(fx.time * 0.9 + e.id * 1.9) * 0.5 + 0.5, rate = u.stage === 1 ? 1.1 * gust * gust : u.stage === 2 ? 2.6 * (0.3 + gust) : 4.6;
      for (i = tick(rd, "d" + e.id, dt, rate * (0.6 + len * 0.7), u.stage < 3); i > 0; i--) {
        w = W[Math.floor(Math.random() * Math.min(W.length, u.stage * 2))]; p = shipPoint(obj, w);
        var dark = u.stage === 3;
        fx.smoke.spawn({ x: p.x, y: p.y + 0.03, z: p.z, vy: rnd(0.22, 0.42), wind: 1, drag: 0.6, life: rnd(1.3, 2.1), size: 0.06, grow: (dark ? 0.42 : 0.28) * (0.6 + len * 0.5), alpha: dark ? 0.5 : 0.36, fadeIn: 0.15, color: lit(rd, dark ? 0x37322d : 0x8a837a), color2: lit(rd, dark ? 0x6f6962 : 0xa8a198) });
      }
      for (var n = 0; n < (u.burning ? 0 : u.fires); n++) { // each small fire keeps its place
        w = W[n];
        for (i = tick(rd, "l" + n + "_" + e.id, dt, 13); i > 0; i--) {
          p = shipPoint(obj, w);
          fx.glow.spawn({ x: p.x + rnd(-0.025, 0.025), y: p.y + 0.01, z: p.z + rnd(-0.025, 0.025), vy: rnd(0.25, 0.55), life: rnd(0.22, 0.42), size: rnd(0.08, 0.14) * w.size * (0.75 + len * 0.35), grow: 0.02, color: col(i % 2 ? 0xffca58 : 0xff8c30), color2: col(0xc02000) });
        }
      }
    });
    var B = rd.beacon, q; // the signal fort's beacon, lit when a ship escapes (exit3d)
    if (B && B.power > 0) {
      for (q = tick(rd, "beacon", dt, 60 * B.power); q > 0; q--) fx.glow.spawn({ x: B.x + rnd(-0.06, 0.06), y: B.y + rnd(0, 0.05), z: B.z + rnd(-0.06, 0.06), vy: rnd(0.5, 1.25) * (0.5 + 0.5 * B.power), wind: 0.35, life: rnd(0.3, 0.6), size: rnd(0.16, 0.28), grow: 0.04, color: col(Math.random() < 0.5 ? 0xffca58 : 0xff8c30), color2: col(0xc02000) });
      for (q = tick(rd, "beaconS", dt, 9 * B.power, true); q > 0; q--) fx.smoke.spawn({ x: B.x, y: B.y + 0.3, z: B.z, vy: rnd(0.5, 0.8), wind: 1, drag: 0.4, life: rnd(1.8, 2.8), size: 0.12, grow: rnd(0.45, 0.7), alpha: 0.5, fadeIn: 0.15, color: lit(rd, 0x3a3430), color2: lit(rd, 0x7a736c) });
    }
    (state.fireships || []).forEach(function (s) {
      var y = sea(rd, s.x, s.y), i;
      for (i = tick(rd, "x" + s.id, dt, 9); i > 0; i--) fx.smoke.spawn({ x: s.x + rnd(-0.05, 0.05), y: y + 0.26, z: s.y + rnd(-0.05, 0.05), vy: rnd(0.3, 0.5), wind: 1, life: rnd(1.3, 2.1), size: 0.1, grow: 0.42, alpha: 0.5, fadeIn: 0.1, color: lit(rd, 0x3a3430), color2: lit(rd, 0x7a736c) });
      for (i = tick(rd, "y" + s.id, dt, 26); i > 0; i--) fx.glow.spawn({ x: s.x + rnd(-0.12, 0.12) * Math.cos(s.angle) + rnd(-0.03, 0.03), y: y + rnd(0.1, 0.2), z: s.y + rnd(-0.12, 0.12) * Math.sin(s.angle) + rnd(-0.03, 0.03), vy: rnd(0.4, 0.8), life: rnd(0.25, 0.45), size: rnd(0.1, 0.17), grow: 0.03, color: col(i % 2 ? 0xffca58 : 0xff8c30), color2: col(0xc02000) });
    });
  }

  // Shot in flight: exactly where the game has it over the ground, lifted in an
  // arc between gun and target, with a pale streak to follow it by.
  function syncShots(rd, state) {
    var fx = rd.fx, balls = 0, links = 0, streaks = 0, night = env(rd).night, seen = rd.shotsSeen || (rd.shotsSeen = new Set());
    seen.clear(); fx.trailTick++;
    state.projectiles.forEach(function (p) {
      var u = rd.shots.get(p);
      if (!u) {
        var land = EE.world3d.heightAt(rd, Math.floor(p.x), Math.floor(p.y));
        rd.shots.set(p, u = { sx: p.x, sy: p.y, h0: p.towerType === "victory" ? 0.14 : land + 0.24, turn: Math.random() * 6 });
      }
      seen.add(p);
      var done = Math.hypot(p.x - u.sx, p.y - u.sy), left = Math.hypot(p.tx - p.x, p.ty - p.y), all = done + left, f = all > 0 ? done / all : 1, r = SHOT[p.towerType] || 0.04;
      var musket = p.towerType === "marines", arc = musket ? 0.02 : p.towerType === "carronade" ? 0.17 : 0.1;
      var y = u.h0 * (1 - f) + 0.15 * f + Math.sin(f * Math.PI) * all * arc, slope = (0.15 - u.h0) / Math.max(0.1, all) + Math.cos(f * Math.PI) * Math.PI * arc;
      var a = left > 1e-6 ? Math.atan2(p.ty - p.y, p.tx - p.x) : p.angle;
      if (p.towerType === "chainshot") { // two balls whirling on a chain
        var w = (rd.time || 0) * 15 + u.turn, ox = Math.cos(w) * 0.085, oz = Math.sin(w) * 0.085;
        if (balls < 218) [1, -1].forEach(function (s) { M.makeScale(r, r, r); M.setPosition(p.x + ox * s, y, p.y + oz * s); fx.balls.setMatrixAt(balls++, M); });
        if (links < 58) for (var k = -1; k <= 1; k++) { M.compose(P.set(p.x + ox * k * 0.5, y, p.y + oz * k * 0.5), Q.setFromEuler(E.set(k ? 0.6 : 0, -w, 0)), S.set(0.045, 0.012, 0.02)); if (links < 60) fx.links.setMatrixAt(links++, M); }
      } else if (balls < 220) { M.makeScale(r, r, r); M.setPosition(p.x, y, p.y); fx.balls.setMatrixAt(balls++, M); }
      if (done > 0.12 && streaks < 160) {
        var long = Math.min(done - 0.05, musket ? 0.4 : p.towerType === "longgun" ? 0.85 : 0.5);
        DIR.set(Math.cos(a), slope, Math.sin(a)).normalize();
        M.compose(P.set(p.x, y, p.y), Q.setFromUnitVectors(X, DIR), S.set(long, r * 0.8, r * 0.8));
        fx.streaks.setMatrixAt(streaks, M);
        fx.streaks.setColorAt(streaks++, musket ? C.setHex(0xffe2a0) : C.copy(env(rd).smoke).multiplyScalar(1 + night * 0.4));
      }
      if (!musket && done > 0.3 && (fx.trailTick & 1) && fx.high && fx.load < 0.6) fx.smoke.spawn({ x: p.x, y: y, z: p.y, vy: 0.04, wind: 0.5, life: 0.5, size: 0.04, grow: 0.11, alpha: 0.3, color: lit(rd, 0xe8e4dc) });
    });
    rd.shots.forEach(function (u, p) { if (!seen.has(p)) rd.shots.delete(p); });
    fx.balls.material.emissiveIntensity = 0.4 + night * 1.6; // a touch of glow so shot shows on black water
    [[fx.balls, balls], [fx.links, links], [fx.streaks, streaks]].forEach(function (m) { if (m[1] || m[0].count) { m[0].instanceMatrix.needsUpdate = true; if (m[0].instanceColor) m[0].instanceColor.needsUpdate = true; } m[0].count = m[1]; });
  }

  // How crowded things are, 0 to 1: from full pools and from slow frames.
  function measure(rd, dt) {
    var fx = rd.fx, now = performance.now(), real = now - fx.lastReal;
    fx.lastReal = now;
    if (dt > 0 && real > 0 && real < 250) fx.slow += ((real > 24 ? Math.min(1, (real - 24) / 22) : 0) - fx.slow) * 0.03;
    var full = Math.max(fx.smoke.live / fx.smoke.cap, fx.glow.live / fx.glow.cap);
    fx.load = Math.max(0, Math.min(1, Math.max((full - 0.45) / 0.45, fx.slow)));
  }

  var tmpV2 = new THREE.Vector2();
  function update(rd, state, dt, time) {
    var fx = rd.fx;
    fx.time += dt; fx.seen = {};
    measure(rd, dt);
    if (fx.pending.length) {
      var due = fx.pending.filter(function (p) { return p.at <= fx.time; });
      if (due.length) { fx.pending = fx.pending.filter(function (p) { return p.at > fx.time; }); due.forEach(function (p) { p.fn(); }); }
    }
    syncShots(rd, state);
    if (dt > 0) {
      emitters(rd, state, dt);
      sinking(rd, dt);
      Object.keys(fx.burn).forEach(function (k) { if (!fx.seen[k]) delete fx.burn[k]; });
    }

    // pixels per world unit at distance 1, for point sizes
    var buf = rd.gl.getDrawingBufferSize(tmpV2), scale = buf.y / (2 * Math.tan(rd.camera.fov * Math.PI / 360)), wind = env(rd).wind;
    [fx.smoke, fx.glow, fx.chips].forEach(function (pool) { pool.points.material.uniforms.uScale.value = scale * SIZE_BOOST; pool.update(dt, wind); });
    fx.planks.update(rd, dt, wind); fx.casks.update(rd, dt, wind);
    fx.rings.update(rd, dt); fx.plumes.update(rd, dt);

    fx.flash.intensity *= Math.exp(-dt * 16);
    if (fx.flash.intensity < 0.02) fx.flash.intensity = 0;
    K.G.uBuilt.value.w = Math.max(0, K.G.uBuilt.value.w - dt * 1.6);
  }

  var api = { init: init, handleEvents: handleEvents, update: update, clear: clear, magazine: magazine, alarmGun: alarmGun };
  (window.EE = window.EE || {}).effects3d = api;
})();
