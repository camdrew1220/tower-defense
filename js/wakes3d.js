// wakes3d.js: the foam ships leave on the water. Each ship drags a ribbon along
// the path she really sailed, so a wake bends round a corner after her. The
// ribbon starts at the bow, passes under the hull (the white water along her
// sides) and opens into a V behind. All ribbons share one mesh with room for
// a fixed number of ships, so a fleet's wakes are a single draw call, and
// nothing is allocated while they sail.
//   frame(rd, dt, time): called by ships3d after the ships have moved
//   clear(rd): wipes the sea
// Browser only.
(function () {
  "use strict";
  if (typeof THREE === "undefined") return;
  var EE = window.EE;

  var POINTS = 30;     // lengths of ribbon each ship may trail
  var ACROSS = 3;      // vertices across it
  var SLOTS = { high: 72, low: 40 };

  // life: seconds until the foam fades; open: how fast the V spreads (tiles a
  // second); power: how white.
  var WAKE = {
    longboat: { life: 1.5, open: 0.08, power: 0.8 }, gunboat: { life: 2.2, open: 0.11, power: 1.0 },
    cutter: { life: 2.6, open: 0.14, power: 1.15 }, raider: { life: 2.4, open: 0.13, power: 1.1 },
    liner: { life: 3.8, open: 0.1, power: 1.15 }, flagship: { life: 5.0, open: 0.09, power: 1.25 },
    fireship: { life: 1.8, open: 0.1, power: 1.0 }
  };

  var VERT = [
    "attribute vec4 aFoam;", // across -1..1, how old 0..1, strength, distance along
    "varying vec4 vFoam; varying vec2 vXZ;",
    "#include <common>", "#include <fog_pars_vertex>",
    "void main() { vFoam = aFoam; vXZ = position.xz; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;",
    "#include <fog_vertex>", "}"
  ].join("\n");
  var FRAG = [
    "varying vec4 vFoam; varying vec2 vXZ; uniform vec3 uFoam; uniform float uTime;",
    "#include <common>", "#include <fog_pars_fragment>",
    "float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }",
    "float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }",
    "void main() {",
    "  float a = abs(vFoam.x), old = clamp(vFoam.y, 0.0, 1.0);",
    "  float churn = n2(vXZ * 9.0 + vec2(uTime * 0.12, 0.0)) * 0.6 + n2(vXZ * 21.0 - uTime * 0.2) * 0.4;",
    "  float arm = smoothstep(0.42, 0.8, a) * (1.0 - smoothstep(0.9, 1.0, a));",         // the two arms of the V
    "  float mid = (1.0 - smoothstep(0.15, 0.6, a)) * (1.0 - smoothstep(0.1, 0.85, old));", // broken water astern
    "  float foam = arm * smoothstep(0.12 + old * 0.42, 0.42 + old * 0.36, churn + 0.12) + mid * smoothstep(0.22 + old * 0.45, 0.5 + old * 0.3, churn) * 0.9;",
    "  float alpha = min(0.92, foam * vFoam.z * (1.0 - old * old) * 0.9);",
    "  if (alpha < 0.01) discard;",
    "  gl_FragColor = vec4(uFoam, alpha);",
    "  #include <tonemapping_fragment>", "  #include <colorspace_fragment>", "  #include <fog_fragment>",
    "}"
  ].join("\n");

  function init(rd) {
    var slots = SLOTS[rd.quality] || SLOTS.high, n = slots * POINTS * ACROSS, idx = [], s, i, j;
    for (s = 0; s < slots; s++) for (i = 0; i < POINTS - 1; i++) for (j = 0; j < ACROSS - 1; j++) {
      var a = (s * POINTS + i) * ACROSS + j; idx.push(a, a + ACROSS, a + 1, a + 1, a + ACROSS, a + ACROSS + 1);
    }
    var g = new THREE.BufferGeometry();
    var pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage), foam = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", pos); g.setAttribute("aFoam", foam); g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : idx);
    var mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uFoam: { value: new THREE.Color(1, 1, 1) }, uTime: { value: 0 } }]),
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12, fog: true, side: THREE.DoubleSide
    });
    var mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 0;
    rd.groups.ships.add(mesh);
    var trails = [];
    for (s = 0; s < slots; s++) trails.push({ key: null, slot: s, n: 0, head: 0, x: new Float32Array(POINTS), z: new Float32Array(POINTS), nx: new Float32Array(POINTS), nz: new Float32Array(POINTS), age: new Float32Array(POINTS), run: new Float32Array(POINTS) });
    return rd.wakes = { mesh: mesh, pos: pos, foam: foam, trails: trails, by: new Map(), clock: 0 };
  }

  function trailFor(W, key, type, beam, len) {
    var t = W.by.get(key);
    if (t) return t;
    t = W.trails.find(function (q) { return q.key === null; });
    if (!t) return null; // more ships than wakes: the last ones go without
    t.key = key; t.n = 0; t.last = null; t.total = 0; t.kind = WAKE[type] || WAKE.gunboat; t.beam = beam; t.len = len;
    // Points are laid far enough apart that a ribbon lasts the foam's life.
    W.by.set(key, t);
    return t;
  }

  // Pushes the ship's bow onto her trail. Points sit at a set spacing; the
  // newest one moves with the bow until it is that far from the one before.
  function lay(t, x, z, hx, hz, speed) {
    var gap = Math.max(0.09, (t.kind.life * Math.max(speed, 0.25) + t.len) / (POINTS - 3));
    var i = t.head, moved = t.n < 2 ? 1e9 : Math.hypot(x - t.x[(i + POINTS - 1) % POINTS], z - t.z[(i + POINTS - 1) % POINTS]);
    if (moved >= gap) { i = t.head = t.n ? (t.head + 1) % POINTS : 0; t.n = Math.min(POINTS, t.n + 1); }
    if (t.last) t.total += Math.hypot(x - t.last[0], z - t.last[1]);
    t.last = [x, z];
    t.x[i] = x; t.z[i] = z; t.nx[i] = -hz; t.nz[i] = hx; t.age[i] = 0; t.run[i] = t.total;
  }

  function frame(rd, dt, time) {
    var W = rd.wakes || init(rd), S = EE.ships3d.SCALE;
    W.trails.forEach(function (t) { t.fed = false; });
    var feed = function (obj, type) {
      var u = obj.userData, k = u.look, t = trailFor(W, obj, type, k.beam * S, k.len * S);
      if (!t) return;
      t.fed = true;
      var hx = Math.cos(u.heading), hz = Math.sin(u.heading);
      t.power = Math.min(1, (u.speed || 0) / 0.36 + 0.1);
      if (dt > 0) lay(t, obj.position.x + hx * t.len * 0.5, obj.position.z + hz * t.len * 0.5, hx, hz, u.speed || 0);
    };
    Object.keys(rd.ships).forEach(function (id) { feed(rd.ships[id], rd.ships[id].userData.type); });
    var fs = rd.fireships3d;
    if (fs) Object.keys(fs.live).forEach(function (id) { if (fs.live[id].userData.look) feed(fs.live[id], "fireship"); });

    var P = W.pos.array, F = W.foam.array, sea = EE.world3d.seaHeight, env = rd.env;
    W.trails.forEach(function (t) {
      var base = t.slot * POINTS * ACROSS, live = 0;
      if (t.key) {
        for (var i = 0; i < POINTS; i++) {
          // Newest first; unused points repeat the oldest so nothing is drawn.
          var use = Math.min(i, t.n - 1), j = (t.head - use + POINTS * 2) % POINTS;
          if (i < t.n) { t.age[j] += dt; if (t.age[j] < t.kind.life) live++; }
          var behind = Math.max(0, t.total - t.run[j]), hull = Math.min(1, behind / t.len), age = t.age[j];
          // Along the hull the ribbon hugs her side; astern it opens out.
          var half = t.beam * (0.12 + 0.56 * Math.sin(Math.min(1, hull * 1.25) * Math.PI / 2)) + Math.max(0, age - 0.15) * t.kind.open + 0.012;
          var old = Math.min(1, age / t.kind.life), pw = t.kind.power * (t.power || 0) * Math.min(1, behind * 6 + 0.25);
          for (var a = 0; a < ACROSS; a++) {
            var sd = a - 1, v = base + i * ACROSS + a, x = t.x[j] + t.nx[j] * sd * half, z = t.z[j] + t.nz[j] * sd * half;
            P[v * 3] = x; P[v * 3 + 1] = sea(x, z, time) + 0.03; P[v * 3 + 2] = z;
            F[v * 4] = sd; F[v * 4 + 1] = old; F[v * 4 + 2] = pw; F[v * 4 + 3] = t.run[j];
          }
        }
        if (!t.fed) { t.power = Math.max(0, (t.power || 0) - dt * 0.7); if (!live || t.power <= 0) free(W, t); }
      }
      if (!t.key && t.shown) for (var q = base; q < base + POINTS * ACROSS; q++) { P[q * 3] = P[q * 3 + 1] = P[q * 3 + 2] = 0; F[q * 4 + 2] = 0; }
      t.shown = !!t.key;
    });
    W.pos.needsUpdate = true; W.foam.needsUpdate = true;
    var U = W.mesh.material.uniforms;
    U.uTime.value = time;
    if (env) U.uFoam.value.copy(env.look.foam).multiplyScalar(1 - env.night * 0.35);
  }

  function free(W, t) { W.by.delete(t.key); t.key = null; t.n = 0; }
  function clear(rd) { if (rd.wakes) rd.wakes.trails.forEach(function (t) { if (t.key) free(rd.wakes, t); }); }

  EE.wakes3d = { frame: frame, clear: clear, WAKE: WAKE };
})();
