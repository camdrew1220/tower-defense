// exit3d.js: the way out, where enemy ships escape, in the 3D battle.
//   - The line: two big red and white buoys with flags, one each side of the
//     channel, and a heavy chain between them. The chain dips to let a hull by.
//   - The signal fort: a round stone fort just past the line with an alarm
//     gun, a beacon and the Union flag on a tall mast. It is what the player
//     is defending.
//   - The alarm: when a ship slips past, the fort fires its gun and lights the
//     beacon, and the water along the line flashes red.
// Where the fort stands and how the alarm runs are rules in route.js.
// Browser only; render3d calls init, handleEvents, update and clear. Keeps its
// state on rd.exit, and tells effects3d about the beacon through rd.beacon.
(function () {
  "use strict";
  var EE = window.EE, K = EE.modelkit3d, KIND = K.KIND, W = EE.towers3d.works;
  var STONE = 0xc9bfa8, STONE_DARK = 0x8d8472, STONE_LIGHT = 0xe6dcc4, TIMBER = 0x5a3c22, IRON = 0x24262b, BRASS = 0xe0ae42, RED = 0xc4261c, WHITE = 0xf6f0e0;
  var SCALE = 1.06, LINKS = 23, HALF = 0.56, HOOK = 0.2; // the chain hangs from HOOK above the water

  var cache = {}, set = null;
  function once(key, make) { return cache[key] || (cache[key] = make()); }
  function mesh(root, geo, mat, high) { var m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = high; root.add(m); return m; }

  // ---------- models ----------

  var FORT = { top: 0.4, mast: [-0.12, 1.5, 0.24], beacon: [-0.1, 0.86, -0.24], muzzle: [0.36, 0.56, 0.02] };

  // Faces the channel along +x. side: which hand (z) the mast stands on, with
  // the beacon opposite.
  function fortGeometry(side) {
    var k = new K.Kit(41), T = FORT.top, i;
    W.stoneWall(k, W.round(0.43, 14), -0.06, 0.13, 1, 0.17, 0.09, STONE_DARK);
    W.prism(k, W.round(0.37, 14), -0.06, T, STONE_DARK, 0xb9a279);
    W.stoneWall(k, W.round(0.375, 14), 0.07, T - 0.09, 4, 0.14, 0.06, STONE);
    W.along(W.round(0.385, 14), 0.2, 0, function (x, z, ry, L) { k.box(STONE_LIGHT, x, T, z, L * 1.05, 0.035, 0.1, ry); });
    k.vary = 0.08;
    W.along(W.round(0.375, 14), 0.09, 0, function (x, z, ry, L, n) { // the parapet, open where the gun looks out
      if (x > 0.33 && Math.abs(z) < 0.11) return;
      k.box(n % 2 ? STONE_LIGHT : STONE, x, T + (n % 2 ? 0.065 : 0.035), z, L * 1.05, n % 2 ? 0.1 : 0.04, 0.065, ry);
    });
    k.vary = 0;
    // A door to the landward side, lit windows to the sea.
    k.box(TIMBER, -0.4, 0.11, 0, 0.05, 0.2, 0.12); k.box(STONE_LIGHT, -0.4, 0.225, 0, 0.07, 0.03, 0.17);
    k.tagged({ glow: 1 }, function () { [-0.7, 0, 0.7, 1.4, -1.4].forEach(function (a) { this.box(0xffd27a, Math.cos(a) * 0.4, 0.235, Math.sin(a) * 0.4, 0.03, 0.085, 0.045, -a); }, this); });
    // The mast, stepped and stayed.
    var m = [FORT.mast[0], FORT.mast[1], FORT.mast[2] * side];
    k.spar(TIMBER, [m[0], T, m[2]], [m[0], m[1], m[2]], 0.03, 0.016, 8);
    k.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, m[0], m[1] + 0.02, m[2], 0.034, 8); });
    [[-0.32, 0.1], [0.12, 0.32], [-0.2, -0.1]].forEach(function (p) { k.spar(0x3a2c1c, [p[0], T, p[1] * side], [m[0], 1.12, m[2]], 0.005, 0.005, 4); });
    // The beacon: an iron basket of cordwood on a stone pier.
    var b = [FORT.beacon[0], 0, FORT.beacon[2] * side];
    k.vary = 0.1; for (i = 0; i < 3; i++) k.box(STONE, b[0], T + 0.05 + i * 0.09, b[2], 0.13, 0.085, 0.13, 0.03 * i); k.vary = 0;
    k.box(STONE_LIGHT, b[0], T + 0.285, b[2], 0.16, 0.025, 0.16);
    k.tagged({ kind: KIND.metal }, function () {
      this.cyl(IRON, b[0], T + 0.29, b[2], 0.02, 0.05, 6);
      for (i = 0; i < 8; i++) { var a = i / 8 * Math.PI * 2; this.spar(IRON, [b[0] + Math.cos(a) * 0.045, T + 0.33, b[2] + Math.sin(a) * 0.045], [b[0] + Math.cos(a) * 0.1, T + 0.47, b[2] + Math.sin(a) * 0.1], 0.009, 0.009, 4); }
    });
    for (i = 0; i < 4; i++) { var t = i * 0.8; k.spar(0x6b4526, [b[0] - Math.cos(t) * 0.075, T + 0.4 + i * 0.012, b[2] - Math.sin(t) * 0.075], [b[0] + Math.cos(t) * 0.075, T + 0.43 + i * 0.012, b[2] + Math.sin(t) * 0.075], 0.018, 0.016, 5); }
    W.shotPile(k, 0.12, T, 0.22, 0.02, 3, 0.4);
    k.man(-0.02, T, -0.05, 0.2, { coat: 0xb3201f, hat: "shako", belts: true, ry: 0.4 });
    return k.merge();
  }

  function gunGeometry() {
    var k = new K.Kit(5);
    W.truckCarriage(k, 0.24, 0.1, 0.05, 0.026, 0x8c2f22, true);
    W.barrel(k, W.CANNON, 0.34, 0.036, 0.115, -0.1, 0.04);
    return k.merge();
  }

  // A tall can buoy in broad red and white bands, a cage and a staff on top.
  function buoyGeometry() {
    var k = new K.Kit(9);
    k.cyl(0x3a3026, 0, -0.12, 0, 0.15, 0.1, 14, 1.13);
    [RED, WHITE, RED].forEach(function (c, i) { var r = 0.165 - i * 0.026; k.cyl(c, 0, -0.02 + i * 0.105, 0, r, 0.105, 14, (r - 0.026) / r); });
    k.tagged({ kind: KIND.metal }, function () {
      this.cyl(IRON, 0, 0.0, 0, 0.172, 0.018, 14); this.cyl(IRON, 0, HOOK - 0.01, 0, 0.122, 0.026, 12);
      for (var i = 0; i < 4; i++) { var a = i * Math.PI / 2 + 0.4; this.spar(IRON, [Math.cos(a) * 0.075, 0.29, Math.sin(a) * 0.075], [0, 0.43, 0], 0.009, 0.009, 4); }
    });
    k.spar(TIMBER, [0, 0.28, 0], [0, 0.86, 0], 0.014, 0.009, 6);
    k.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, 0, 0.87, 0, 0.02, 6); });
    return k.merge();
  }

  // ---------- init ----------

  function init(rd) {
    if (!set) set = K.materials({ flags: "britain", ally: 0, plank: 24 });
    var high = rd.quality === "high", ends = EE.route.routeEnds(rd.map), e = ends.exit, spot = EE.route.fortSpot(rd.map, ends);
    var X = rd.exit = { x: e.x, z: e.y, nx: -Math.sin(e.angle), nz: Math.cos(e.angle), age: Infinity, gun: 9, dip: 0, buoys: [] };

    var fort = X.fort = new THREE.Group();
    fort.position.set(spot.x, EE.world3d.groundAt(spot.x, spot.y), spot.y);
    fort.rotation.y = -spot.angle;
    fort.scale.setScalar(SCALE);
    // The mast goes on the left of the picture, so its flag (flown to the
    // right by every battle's wind) stays inside the view.
    var side = Math.sin(spot.angle) < -0.5 ? -1 : 1;
    mesh(fort, once("fort" + side, function () { return fortGeometry(side); }), set.paint, high);
    X.barrel = mesh(fort, once("gun", gunGeometry), set.paint, high);
    X.barrel.position.set(0.16, FORT.top, 0.02);
    mesh(fort, once("union" + side, function () { return K.flagGeometry([{ row: K.FLAG.command, at: [FORT.mast[0], FORT.mast[1] - 0.03, FORT.mast[2] * side], w: 0.62, h: 0.4 }]); }), set.flag, false);
    rd.groups.markers.add(fort);
    fort.updateMatrixWorld(true);
    X.muzzle = fort.localToWorld(new THREE.Vector3().fromArray(FORT.muzzle));
    X.aim = [Math.cos(spot.angle), Math.sin(spot.angle)];
    var b = fort.localToWorld(new THREE.Vector3(FORT.beacon[0], FORT.beacon[1], FORT.beacon[2] * side));
    rd.beacon = { x: b.x, y: b.y, z: b.z, power: 0 };

    // The buoys ride as wide as the water allows.
    [-1, 1].forEach(function (s) {
      var off = HALF;
      while (off > 0.4 && EE.world3d.groundAt(X.x + X.nx * off * s, X.z + X.nz * off * s) > -0.12) off -= 0.02;
      var g = new THREE.Group();
      g.position.set(X.x + X.nx * off * s, 0, X.z + X.nz * off * s);
      mesh(g, once("buoy", buoyGeometry), set.paint, high);
      mesh(g, once("buoyflag", function () { return K.flagGeometry([{ row: K.FLAG.pennant, at: [0, 0.85, 0], w: 0.34, h: 0.18, taper: 0.45 }]); }), set.flag, false);
      rd.groups.markers.add(g);
      X.buoys.push(g);
    });

    X.chain = new THREE.InstancedMesh(new THREE.TorusGeometry(0.03, 0.0115, 6, 10).scale(1.35, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x8d9299, roughness: 0.5, metalness: 0.35, emissive: 0x2a2d33 }), LINKS);
    X.chain.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    X.chain.frustumCulled = false; X.chain.castShadow = high;
    rd.groups.markers.add(X.chain);

    X.stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.34, HALF * 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3a24, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    X.stripe.rotation.y = -e.angle; X.stripe.renderOrder = 4;
    rd.groups.markers.add(X.stripe);
  }

  // ---------- each frame ----------

  function handleEvents(rd, events) {
    var X = rd.exit;
    if (!events.some(function (e) { return e.type === "leak"; })) return;
    X.age = X.age < EE.route.ALARM.hold ? Math.min(X.age, EE.route.ALARM.rise) : 0; // a second ship keeps the fire up
    if (X.gun > 0.5) { X.gun = 0; EE.effects3d.alarmGun(rd, X.muzzle, X.aim[0], X.aim[1]); }
  }

  function clear(rd) { var X = rd.exit; X.age = Infinity; X.gun = 9; rd.beacon.power = 0; }

  var M = new THREE.Matrix4(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), P = new THREE.Vector3(), D = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), AX = new THREE.Vector3(1, 0, 0);

  function update(rd, state, dt, time) {
    var X = rd.exit, sea = EE.world3d.seaHeight, i;
    X.age += dt; X.gun += dt;
    var al = EE.route.alarm(X.age);
    rd.beacon.power = al.beacon;
    X.stripe.visible = al.line > 0.01;
    X.stripe.material.opacity = al.line * 0.8;
    X.stripe.position.set(X.x, sea(X.x, X.z, time) + 0.05, X.z);
    var t = X.gun; // the gun runs in, then is run out again
    X.barrel.position.x = 0.16 - 0.1 * Math.min(1, t * 25) * (1 - Math.min(1, Math.max(0, (t - 0.15) / 1.1)));

    X.buoys.forEach(function (g, n) {
      g.position.y = sea(g.position.x, g.position.z, time) + 0.02;
      g.rotation.set(Math.sin(time * 1.3 + n * 2) * 0.06, 0, Math.sin(time * 1.6 + n) * 0.07);
    });

    // The chain sinks under a hull and comes up again behind her.
    var near = state.enemies.some(function (e) { return Math.abs(e.x - X.x) < 0.95 && Math.abs(e.y - X.z) < 0.95; });
    X.dip += ((near ? 1 : 0) - X.dip) * Math.min(1, dt * 4);
    var a = X.buoys[0].position, b = X.buoys[1].position;
    var at = function (f, out) {
      var x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, mid = Math.pow(4 * f * (1 - f), 0.7);
      var hang = (a.y + (b.y - a.y) * f) + HOOK, low = sea(x, z, time) + 0.035 - X.dip * 0.22;
      return out.set(x, hang + (low - hang) * mid, z);
    };
    for (i = 0; i < LINKS; i++) {
      at(i / LINKS, P); at((i + 1) / LINKS, D);
      D.sub(P); P.addScaledVector(D, 0.5);
      Q.setFromUnitVectors(AX, D.normalize()).multiply(R.setFromAxisAngle(AX, i % 2 ? Math.PI / 2 : 0.25));
      X.chain.setMatrixAt(i, M.compose(P, Q, ONE));
    }
    X.chain.instanceMatrix.needsUpdate = true;
  }

  var api = { init: init, handleEvents: handleEvents, update: update, clear: clear };
  (window.EE = window.EE || {}).exit3d = api;
})();
