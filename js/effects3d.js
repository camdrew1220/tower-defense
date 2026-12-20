// effects3d.js: shot in flight and combat effects in 3D: muzzle flashes,
// thick cannon smoke that drifts on the battle's wind, shot trails, water
// splashes on a miss, splinters on a hit, sparks and torn canvas from chain
// shot, carronade bursts, and fire and smoke on burning ships.
// Driven by state.events (see CLAUDE.md for the list) plus a few things read
// each frame (shot in flight, burning or badly damaged ships, fireships).
// Particles live in two pools drawn as one THREE.Points each (smoke and
// spray with normal blending, flashes, fire and sparks additive), so a big
// fight costs two draw calls. Expanding foam rings are small meshes.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  var SHOT_SIZE = { marines: 0.035, carronade: 0.07, victory: 0.065, longgun: 0.055, chainshot: 0.05 };
  var GUN_REACH = { marines: 0.24, carronade: 0.3, longgun: 0.42, chainshot: 0.32 };
  var SIZE_BOOST = 1.8; // particle sizes below are in tiles before this boost
  var HULL = { gunboat: 0.16, cutter: 0.16, longboat: 0.08, raider: 0.18, liner: 0.32, flagship: 0.42 };

  // ---------- shared textures and geometry ----------

  var res = null;
  function resources() {
    if (res) return res;
    res = {
      ball: new THREE.SphereGeometry(1, 8, 6),
      ring: new THREE.RingGeometry(0.72, 1, 32).rotateX(-Math.PI / 2),
      puff: puffTexture(), glow: glowTexture()
    };
    res.ball.userData.shared = true; res.ring.userData.shared = true;
    return res;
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

  function Pool(rd, cap, additive) {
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
    mat.uniforms.uMap.value = additive ? r.glow : r.puff;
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
    if (live || this.live) {
      this.pos.needsUpdate = true; this.col.needsUpdate = true; this.size.needsUpdate = true; this.rotA.needsUpdate = true;
    }
    this.live = live;
  };

  // ---------- setup ----------

  function init(rd) {
    resources();
    var high = rd.quality !== "low";
    rd.fx = {
      smoke: new Pool(rd, high ? 3600 : 1400, false),
      glow: new Pool(rd, high ? 1600 : 700, true),
      rings: [], pending: [], burn: {}, high: high, trailTick: 0, time: 0
    };
    rd.shots = new Map(); // projectile object -> mesh
    rd.shotMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.4, metalness: 0.6 });
    rd.shotMat.userData.shared = true;
    // One light that flares with the biggest gun of the moment.
    var flash = new THREE.PointLight(0xffb060, 0, 3.5, 2);
    rd.groups.effects.add(flash);
    rd.fx.flash = flash;
  }

  // ---------- helpers ----------

  var tmpC = new THREE.Color(), V = new THREE.Vector3();
  function col(hex) { return new THREE.Color(hex); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function env(rd) { return rd.env || { wind: { x: 0.3, z: 0 }, smoke: col(0xffffff), night: 0 }; }
  function lit(rd, hex) { return col(hex).multiply(env(rd).smoke); }
  function sea(rd, x, z) { return EE.world3d.seaHeight(x, z, rd.time || 0); }
  function later(rd, delay, fn) { if (delay <= 0) fn(); else rd.fx.pending.push({ at: rd.fx.time + delay, fn: fn }); }
  function n(rd, count) { return rd.fx.high ? count : Math.max(1, Math.ceil(count / 2)); }

  function ring(rd, x, y, z, color, size, grow, life, opacity) {
    var m = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, depthWrite: false });
    var mesh = new THREE.Mesh(res.ring, m);
    mesh.position.set(x, y, z); mesh.scale.setScalar(size); mesh.renderOrder = 2;
    rd.groups.effects.add(mesh);
    rd.fx.rings.push({ mesh: mesh, age: 0, life: life, size: size, grow: grow, fade: opacity, water: y < 0.1 });
  }

  function lightFlash(rd, x, y, z, power) {
    var f = rd.fx.flash, nightBoost = 1 + env(rd).night * 1.5;
    if (f.intensity > power * nightBoost * 0.6) return; // a bigger flash is still showing
    f.position.set(x, y + 0.25, z);
    f.intensity = power * nightBoost;
  }

  // ---------- recipes ----------

  function smokePuffs(rd, x, y, z, dx, dz, count, o) {
    var fx = rd.fx, base = o.tint || 0xe9e4da;
    for (var i = 0; i < n(rd, count); i++) {
      var sp = rnd(o.speed * 0.4, o.speed), spread = 0.35;
      var a = Math.atan2(dz, dx) + rnd(-spread, spread);
      fx.smoke.spawn({ x: x + rnd(-0.03, 0.03), y: y + rnd(-0.02, 0.04), z: z + rnd(-0.03, 0.03),
        vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(0.05, 0.22), drag: 2.6, wind: 1,
        life: rnd(o.life * 0.7, o.life), size: o.size, grow: rnd(o.grow * 0.7, o.grow), alpha: o.alpha,
        fadeIn: 0.06, color: lit(rd, base), color2: lit(rd, 0xcfcac2) });
    }
  }

  function muzzleFlash(rd, x, y, z, dx, dz, size) {
    var g = rd.fx.glow;
    g.spawn({ x: x, y: y, z: z, life: 0.09, size: size, grow: size * 1.3, color: col(0xfff2c8), color2: col(0xff9a40), spin: 0 });
    for (var i = 0; i < n(rd, 3); i++) {
      var sp = rnd(1.5, 3.5) * size * 4;
      g.spawn({ x: x, y: y, z: z, vx: dx * sp, vz: dz * sp, vy: rnd(-0.1, 0.2), drag: 9, life: rnd(0.08, 0.14),
        size: size * 0.7, grow: size * 0.3, color: col(0xffc060), color2: col(0xff5010) });
    }
  }

  // Where a battery's shot leaves the gun.
  function muzzlePoint(rd, e) {
    var obj = rd.towers && rd.towers[e.towerId];
    if (obj && obj.userData.muzzle) {
      obj.updateMatrixWorld(true);
      obj.userData.muzzle.getWorldPosition(V);
      return { x: V.x, y: V.y, z: V.z };
    }
    var reach = GUN_REACH[e.towerType] || 0.3;
    var h = EE.world3d.heightAt(rd, Math.floor(e.x), Math.floor(e.y));
    return { x: e.x + Math.cos(e.angle) * reach, y: h + (e.towerType === "marines" ? 0.16 : 0.22), z: e.y + Math.sin(e.angle) * reach };
  }

  function onFire(rd, e) {
    if (e.side) { broadside(rd, e); return; }
    var dx = Math.cos(e.angle), dz = Math.sin(e.angle), m = muzzlePoint(rd, e);
    if (e.towerType === "marines") {
      rd.fx.glow.spawn({ x: m.x, y: m.y, z: m.z, life: 0.07, size: 0.16, grow: 0.2, color: col(0xfff0b0), color2: col(0xffa040) });
      smokePuffs(rd, m.x, m.y, m.z, dx, dz, 3, { speed: 0.7, life: 1.6, size: 0.08, grow: 0.36, alpha: 0.5 });
      return;
    }
    var big = e.towerType === "longgun" ? 1.25 : e.towerType === "carronade" ? 1.1 : 0.9;
    muzzleFlash(rd, m.x, m.y, m.z, dx, dz, 0.32 * big);
    smokePuffs(rd, m.x, m.y, m.z, dx, dz, Math.round(9 * big), { speed: 2.2 * big, life: 3.4, size: 0.14, grow: 0.75 * big, alpha: 0.6 });
    lightFlash(rd, m.x, m.y, m.z, 2.5 * big);
  }

  // HMS Victory: a rippling broadside down one side.
  function broadside(rd, e) {
    var h = e.heading || 0, cx = Math.cos(h), cz = Math.sin(h);
    var nx = -cz * e.side, nz = cx * e.side;
    var y = sea(rd, e.x, e.y) + 0.12;
    for (var k = -3; k <= 3; k++) {
      (function (k) {
        later(rd, (k + 3) * 0.045, function () {
          var bx = e.x + cx * k * 0.13 + nx * 0.22, bz = e.y + cz * k * 0.13 + nz * 0.22;
          muzzleFlash(rd, bx, y, bz, nx, nz, 0.26);
          smokePuffs(rd, bx, y, bz, nx, nz, 5, { speed: 2.0, life: 3.6, size: 0.14, grow: 0.7, alpha: 0.55 });
          if (k === 0) lightFlash(rd, bx, y, bz, 4);
        });
      })(k);
    }
  }

  function splinters(rd, x, y, z, count, power) {
    for (var i = 0; i < n(rd, count); i++) {
      var a = Math.random() * Math.PI * 2, sp = rnd(0.6, 1.8) * power;
      rd.fx.smoke.spawn({ x: x, y: y, z: z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(1.2, 2.6) * power,
        grav: 6, life: rnd(0.6, 1), size: rnd(0.035, 0.06), alpha: 1, spin: rnd(-12, 12),
        color: lit(rd, Math.random() < 0.5 ? 0x7a4a22 : 0xb88a58) });
    }
  }

  function onHit(rd, e) {
    var y = sea(rd, e.x, e.y) + 0.16;
    if (e.towerType === "chainshot") {
      for (var i = 0; i < n(rd, 10); i++) {
        var a = Math.random() * Math.PI * 2, sp = rnd(1, 2.6);
        rd.fx.glow.spawn({ x: e.x, y: y + 0.08, z: e.y, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(0.5, 1.8),
          grav: 4, drag: 1, life: rnd(0.18, 0.34), size: 0.06, grow: 0.02, color: col(0xfff0b0), color2: col(0xff7020) });
      }
      for (var j = 0; j < n(rd, 6); j++) { // torn sailcloth fluttering down
        var b = Math.random() * Math.PI * 2;
        rd.fx.smoke.spawn({ x: e.x, y: y + 0.25, z: e.y, vx: Math.cos(b) * 0.6, vz: Math.sin(b) * 0.6, vy: rnd(0.4, 0.9),
          grav: 1.2, drag: 2, wind: 0.6, life: rnd(1, 1.5), size: rnd(0.05, 0.08), alpha: 0.9, spin: rnd(-8, 8), color: lit(rd, 0xefe6cf) });
      }
      return;
    }
    var marines = e.towerType === "marines";
    splinters(rd, e.x, y, e.y, marines ? 4 : 10, marines ? 0.6 : 1);
    if (!marines) {
      smokePuffs(rd, e.x, y, e.y, 0, 0, 2, { speed: 0.2, life: 1.2, size: 0.1, grow: 0.3, alpha: 0.4, tint: 0x8a8076 });
      rd.fx.glow.spawn({ x: e.x, y: y, z: e.y, life: 0.1, size: 0.2, grow: 0.3, color: col(0xffb060) });
    }
  }

  function splash(rd, x, z, scale) {
    var y = sea(rd, x, z) + 0.02, foam = lit(rd, 0xf4f8fa);
    for (var i = 0; i < n(rd, Math.round(14 * scale)); i++) {
      var a = Math.random() * Math.PI * 2, sp = rnd(0.1, 0.5) * scale;
      rd.fx.smoke.spawn({ x: x + Math.cos(a) * 0.03, y: y, z: z + Math.sin(a) * 0.03, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp,
        vy: rnd(1.4, 2.8) * Math.sqrt(scale), grav: 7, life: rnd(0.5, 0.8), size: rnd(0.05, 0.09) * scale, grow: 0.03, alpha: 0.95, color: foam });
    }
    rd.fx.smoke.spawn({ x: x, y: y + 0.05, z: z, vy: 1.1 * scale, grav: 3, life: 0.55, size: 0.12 * scale, grow: 0.34 * scale, alpha: 0.7, color: foam });
    ring(rd, x, y, z, 0xffffff, 0.06 * scale, 0.42 * scale, 1.1, 0.7);
  }

  function burst(rd, e) {
    var r = e.radius || 0.8;
    if (e.towerType === "chainshot") {
      for (var i = 0; i < n(rd, 16); i++) {
        var a = i / 16 * Math.PI * 2;
        rd.fx.glow.spawn({ x: e.x + Math.cos(a) * r * 0.3, y: sea(rd, e.x, e.y) + 0.2, z: e.y + Math.sin(a) * r * 0.3,
          vx: -Math.sin(a) * 2 + Math.cos(a) * 0.8, vz: Math.cos(a) * 2 + Math.sin(a) * 0.8, vy: rnd(0, 0.6), drag: 3, grav: 1,
          life: rnd(0.2, 0.35), size: 0.05, color: col(0xfff0c0), color2: col(0xff8030) });
      }
      return;
    }
    var y = sea(rd, e.x, e.y) + 0.15;
    rd.fx.glow.spawn({ x: e.x, y: y, z: e.y, life: 0.16, size: r * 0.9, grow: r * 1.3, color: col(0xffd080), color2: col(0xff5010) });
    for (var k = 0; k < 4; k++) {
      var b = Math.random() * Math.PI * 2, d = rnd(0.1, r * 0.8);
      splash(rd, e.x + Math.cos(b) * d, e.y + Math.sin(b) * d, 0.7);
    }
    smokePuffs(rd, e.x, y, e.y, 0, 0, 6, { speed: 0.9, life: 2.4, size: 0.15, grow: 0.6, alpha: 0.5, tint: 0xa09890 });
    lightFlash(rd, e.x, y, e.y, 3);
  }

  function fireball(rd, x, z, power) {
    var y = sea(rd, x, z) + 0.12;
    rd.fx.glow.spawn({ x: x, y: y + 0.1, z: z, life: 0.25, size: 0.5 * power, grow: 0.9 * power, color: col(0xffe0a0), color2: col(0xff4010) });
    for (var i = 0; i < n(rd, Math.round(18 * power)); i++) {
      var a = Math.random() * Math.PI * 2, sp = rnd(0.5, 2.2) * power;
      rd.fx.glow.spawn({ x: x, y: y, z: z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: rnd(1, 2.6) * power, grav: 3.5, drag: 0.8,
        life: rnd(0.4, 0.9), size: rnd(0.04, 0.07), color: col(0xffd070), color2: col(0xff3000) });
    }
    smokePuffs(rd, x, y + 0.1, z, 0, 0, Math.round(7 * power), { speed: 0.5, life: 3, size: 0.18, grow: 0.8, alpha: 0.6, tint: 0x3a3430 });
    lightFlash(rd, x, y, z, 4 * power);
  }

  function sunk(rd, e) {
    var big = e.enemyType === "flagship" ? 1.8 : e.enemyType === "liner" ? 1.4 : e.enemyType === "longboat" ? 0.6 : 1;
    splash(rd, e.x, e.y, 1.2 * big);
    ring(rd, e.x, sea(rd, e.x, e.y) + 0.02, e.y, 0xffffff, 0.2 * big, 0.9 * big, 1.8, 0.45);
    later(rd, 0.4, function () { ring(rd, e.x, 0.02, e.y, 0xffffff, 0.3 * big, 1.3 * big, 2.2, 0.3); });
    // bubbles as she goes down
    for (var i = 0; i < n(rd, Math.round(14 * big)); i++) {
      later(rd, rnd(0.3, 2.4), function () {
        var bx = e.x + rnd(-0.2, 0.2) * big, bz = e.y + rnd(-0.2, 0.2) * big;
        rd.fx.smoke.spawn({ x: bx, y: sea(rd, bx, bz) + 0.01, z: bz, vy: 0.08, life: rnd(0.4, 0.8), size: rnd(0.03, 0.06), grow: 0.08, alpha: 0.9, color: lit(rd, 0xffffff) });
      });
    }
    smokePuffs(rd, e.x, sea(rd, e.x, e.y) + 0.1, e.y, 0, 0, 4, { speed: 0.3, life: 2.4, size: 0.15, grow: 0.5 * big, alpha: 0.35, tint: 0xb0aca6 });
  }

  function dust(rd, x, z, count, wide) {
    var y = EE.world3d.heightAt(rd, Math.floor(x), Math.floor(z)) + 0.03;
    for (var i = 0; i < n(rd, count); i++) {
      var a = Math.random() * Math.PI * 2;
      rd.fx.smoke.spawn({ x: x + Math.cos(a) * 0.2 * wide, y: y, z: z + Math.sin(a) * 0.2 * wide, vx: Math.cos(a) * 0.5, vz: Math.sin(a) * 0.5,
        vy: rnd(0.1, 0.35), drag: 2, wind: 0.4, life: rnd(0.8, 1.3), size: 0.1, grow: 0.3, alpha: 0.5, color: lit(rd, 0xd8c59a) });
    }
    ring(rd, x, y, z, 0xd9c08a, 0.2, 0.8 * wide, 0.5, 0.8);
  }

  function handleEvents(rd, events, state) {
    events.forEach(function (e) {
      switch (e.type) {
        case "fire": onFire(rd, e); break;
        case "hit": onHit(rd, e); break;
        case "miss": splash(rd, e.x, e.y, e.towerType === "marines" ? 0.5 : 1); break;
        case "burst": burst(rd, e); break;
        case "sunk": sunk(rd, e); break;
        case "build": case "upgrade": dust(rd, e.x, e.y, 8, 1); break;
        case "sell": dust(rd, e.x, e.y, 10, 1.2); break;
        case "ram": fireball(rd, e.x, e.y, 1.2); break;
        case "ignite": fireball(rd, e.x, e.y, e.spread ? 0.45 : 0.7); break;
        case "fireshipLost": splash(rd, e.x, e.y, 0.8); fireball(rd, e.x, e.y, 0.5); break;
        case "launch": splash(rd, e.x, e.y, 0.5); break;
      }
    });
  }

  // ---------- continuous effects ----------

  function isBurning(e) { return e.burnTimer > 0 || (e.burning && e.burning !== 0); }

  // Fire on burning ships, smoke from badly damaged ones and from fireships.
  function emitters(rd, state, dt) {
    var fx = rd.fx, rate = fx.high ? 1 : 0.5, seen = {};
    var tick = function (key, perSec) {
      var acc = (fx.burn[key] || 0) + dt * perSec * rate;
      var count = Math.floor(acc);
      fx.burn[key] = acc - count; seen[key] = true;
      return count;
    };
    state.enemies.forEach(function (e) {
      var len = HULL[e.type] || 0.2, ca = Math.cos(e.angle || 0), sa = Math.sin(e.angle || 0);
      var y = sea(rd, e.x, e.y);
      var at = function () { var d = rnd(-len, len); return { x: e.x + ca * d + rnd(-0.04, 0.04), z: e.y + sa * d + rnd(-0.04, 0.04) }; };
      if (isBurning(e)) {
        var f = tick("f" + e.id, 40 + len * 60);
        for (var i = 0; i < f; i++) {
          var p = at();
          fx.glow.spawn({ x: p.x, y: y + rnd(0.08, 0.2), z: p.z, vy: rnd(0.4, 0.9), vx: rnd(-0.1, 0.1), vz: rnd(-0.1, 0.1), wind: 0.4,
            life: rnd(0.3, 0.6), size: rnd(0.18, 0.32), grow: 0.06, color: col(Math.random() < 0.5 ? 0xffc050 : 0xff8a30), color2: col(0xc02000) });
        }
        var s = tick("s" + e.id, 9);
        for (var j = 0; j < s; j++) {
          var q = at();
          fx.smoke.spawn({ x: q.x, y: y + 0.3, z: q.z, vy: rnd(0.35, 0.6), wind: 1, drag: 0.5, life: rnd(2.2, 3.2), size: 0.16, grow: rnd(0.6, 0.9),
            alpha: 0.55, fadeIn: 0.1, color: lit(rd, 0x3a3430), color2: lit(rd, 0x6a645e) });
        }
        if (Math.random() < dt * 3) fx.glow.spawn({ x: e.x, y: y + 0.25, z: e.y, vy: rnd(0.8, 1.5), vx: rnd(-0.4, 0.4), vz: rnd(-0.4, 0.4), wind: 0.6,
          life: rnd(0.6, 1.1), size: 0.035, color: col(0xffd070), color2: col(0xff3000) }); // embers
      } else if (e.maxHp && e.hp / e.maxHp < 0.35) {
        var w = tick("d" + e.id, 3);
        for (var k = 0; k < w; k++) {
          var r = at();
          fx.smoke.spawn({ x: r.x, y: y + 0.22, z: r.z, vy: rnd(0.25, 0.45), wind: 1, life: rnd(1.5, 2.2), size: 0.08, grow: 0.4,
            alpha: 0.4, fadeIn: 0.15, color: lit(rd, 0x6a645e) });
        }
      }
    });
    (state.fireships || []).forEach(function (s) {
      var c = tick("x" + s.id, 6);
      for (var i = 0; i < c; i++) {
        fx.smoke.spawn({ x: s.x + rnd(-0.05, 0.05), y: sea(rd, s.x, s.y) + 0.3, z: s.y + rnd(-0.05, 0.05), vy: rnd(0.3, 0.5), wind: 1, life: rnd(1.6, 2.4),
          size: 0.12, grow: 0.55, alpha: 0.5, fadeIn: 0.1, color: lit(rd, 0x3a3430), color2: lit(rd, 0x6a645e) });
      }
    });
    Object.keys(fx.burn).forEach(function (k) { if (!seen[k]) delete fx.burn[k]; });
  }

  // Shot in flight: one ball per projectile, lifted in an arc between gun and
  // target, with a thin trail of powder smoke behind the heavier shot.
  function syncShots(rd, state) {
    var seen = new Set(), fx = rd.fx;
    fx.trailTick++;
    var trail = fx.high || fx.trailTick % 2 === 0;
    state.projectiles.forEach(function (p) {
      var mesh = rd.shots.get(p);
      if (!mesh) {
        mesh = new THREE.Mesh(res.ball, rd.shotMat);
        mesh.scale.setScalar(SHOT_SIZE[p.towerType] || 0.04);
        mesh.userData.sx = p.x; mesh.userData.sy = p.y;
        mesh.userData.h0 = p.towerType === "victory" ? 0.14 : EE.world3d.heightAt(rd, Math.floor(p.x), Math.floor(p.y)) + 0.22;
        rd.shots.set(p, mesh);
        rd.groups.effects.add(mesh);
      }
      seen.add(p);
      var u = mesh.userData;
      var done = Math.hypot(p.x - u.sx, p.y - u.sy), left = Math.hypot(p.tx - p.x, p.ty - p.y);
      var f = done + left > 0 ? done / (done + left) : 1;
      var px = mesh.position.x, py = mesh.position.y, pz = mesh.position.z, had = u.placed;
      mesh.position.set(p.x, u.h0 * (1 - f) + 0.15 * f + Math.sin(f * Math.PI) * (done + left) * 0.12, p.y);
      u.placed = true;
      if (had && trail && p.towerType !== "marines") {
        fx.smoke.spawn({ x: (px + mesh.position.x) / 2, y: (py + mesh.position.y) / 2, z: (pz + mesh.position.z) / 2, vy: 0.04, wind: 0.5,
          life: 0.5, size: 0.04, grow: 0.12, alpha: 0.32, color: lit(rd, 0xdedad2) });
      } else if (had && trail && fx.trailTick % 2 === 0) { // a faint streak behind musket balls
        fx.glow.spawn({ x: mesh.position.x, y: mesh.position.y, z: mesh.position.z, life: 0.08, size: 0.05, color: col(0x806040) });
      }
    });
    rd.shots.forEach(function (mesh, p) {
      if (!seen.has(p)) { rd.groups.effects.remove(mesh); rd.shots.delete(p); }
    });
  }

  function update(rd, state, dt, time) {
    var fx = rd.fx;
    fx.time += dt;
    if (fx.pending.length) {
      var due = fx.pending.filter(function (p) { return p.at <= fx.time; });
      if (due.length) {
        fx.pending = fx.pending.filter(function (p) { return p.at > fx.time; });
        due.forEach(function (p) { p.fn(); });
      }
    }
    syncShots(rd, state);
    if (dt > 0) emitters(rd, state, dt);

    // pixels per world unit at distance 1, for point sizes
    var buf = rd.gl.getDrawingBufferSize(tmpV2);
    var scale = buf.y / (2 * Math.tan(rd.camera.fov * Math.PI / 360));
    var wind = env(rd).wind;
    [fx.smoke, fx.glow].forEach(function (pool) {
      pool.points.material.uniforms.uScale.value = scale * SIZE_BOOST;
      pool.update(dt, wind);
    });

    fx.flash.intensity *= Math.exp(-dt * 22);
    if (fx.flash.intensity < 0.02) fx.flash.intensity = 0;

    fx.rings = fx.rings.filter(function (r) {
      r.age += dt;
      if (r.age >= r.life) { rd.groups.effects.remove(r.mesh); r.mesh.material.dispose(); return false; }
      var t = r.age / r.life;
      r.mesh.scale.setScalar(r.size + r.grow * (1 - (1 - t) * (1 - t)));
      r.mesh.material.opacity = r.fade * (1 - t);
      if (r.water) r.mesh.position.y = sea(rd, r.mesh.position.x, r.mesh.position.z) + 0.02;
      return true;
    });
  }
  var tmpV2 = new THREE.Vector2();

  var api = { init: init, handleEvents: handleEvents, update: update };
  (window.EE = window.EE || {}).effects3d = api;
})();
