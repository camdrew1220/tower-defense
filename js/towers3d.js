// towers3d.js: the batteries, HMS Victory and the fireships as 3D models.
//
// Each battery's works grow with its level: a timber field work, then a stout
// revetment on stone footings, then a finished stone fort with brass, flags and
// more hands. The works face the channel (tower.heading); the gun or the squad
// on top swings to aim (tower.angle). Every battery has its own ground plan, so
// it can be told from above: Marines a straight breastwork, carronades a round
// pit, chain shot a ship's deck, long guns a pointed bastion.
//
// Contract with render3d.js:
//   create(tower) -> THREE.Object3D built at the origin; render3d places it
//     at (tower.x, ground height, tower.y). Rebuilt when tower.level changes.
//   update(obj, tower, dt, time): aim, recoil, reloading, shutters, boats.
//   fire(obj, event) -> where the shot leaves the gun, in the world. Called by
//     effects3d on each "fire" event; starts the recoil.
//   frame(rd, state, dt, time): once a frame: the England Expects signal.
//   ghost(type, heading) -> a see-through copy for the build preview.
//     userData.facesChannel: turn it to game.channelFacing at the hovered tile.
//   syncFireships(rd, state, dt, time): models for state.fireships.
// Geometry is built once per type and level and shared; see modelkit3d.
// Angles: a game angle a faces (cos a, 0, sin a): rotation.y = -a.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE, K = EE.modelkit3d, Kit = K.Kit, KIND = K.KIND, FLAG = K.FLAG, G = K.G;

  var STONE = 0xb9ae98, STONE_DARK = 0x8d8474, STONE_LIGHT = 0xd8cdb4, TIMBER = 0x8a5f38, TIMBER_DARK = 0x55391f, BOARD = 0xc09259, EARTH = 0x9c8055, WICKER = 0xa98a52,
    BAG = 0xd2bb8c, IRON = 0x1d1e22, BRASS = 0xe0ae42, ROPE = 0xb79a66, RED = 0xb3201f, NAVY = 0x24407a, WHITE = 0xf1ebda, SLATE = 0x59616c, TAR = 0x2c231b, GLASS = 0xffe2a0;

  // ---------------- materials: one set for all batteries that the signal
  // quickens, one for the semaphore (which it does not), one for Victory ----------------
  var sets = {};
  function setFor(name) {
    return sets[name] || (sets[name] = K.materials({ sail: 0xf6ead0, flags: "britain", ally: name === "support" ? 0 : 1, plank: name === "victory" ? 62 : 24 }));
  }

  // ---------------- ground plans and walls ----------------

  function round(r, n) { var p = []; for (var i = 0; i < n; i++) { var a = (i + 0.5) / n * Math.PI * 2; p.push([Math.cos(a) * r, Math.sin(a) * r]); } return p; }
  var PLAN = { // corners (x towards the channel, z along it)
    marines: function (g) { return [[0.3 + g, -0.4 - g], [0.3 + g, 0.4 + g], [-0.32 - g, 0.4 + g], [-0.32 - g, -0.4 - g]]; },
    carronade: function (g) { return round(0.4 + g, 12); },
    chainshot: function (g) { var a = 0.36 + g, b = 0.4 + g, c = 0.16; return [[a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c], [-a + c, -b], [a - c, -b]]; },
    longgun: function (g) { return [[0.46 + g, 0], [0.18 + g * 0.6, 0.38 + g], [-0.36 - g, 0.33 + g], [-0.36 - g, -0.33 - g], [0.18 + g * 0.6, -0.38 - g]]; },
    semaphore: function (g) { return round(0.34 + g, 8); }
  };

  // The solid ground inside a plan, from y0 to y1.
  function prism(kit, P, y0, y1, side, topColour, topKind) {
    var sides = [], top = [], n = P.length;
    for (var i = 0; i < n; i++) {
      var a = P[i], b = P[(i + 1) % n];
      sides.push(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y0, a[1], b[0], y1, b[1], a[0], y1, a[1]);
      top.push(0, y1, 0, a[0], y1, a[1], b[0], y1, b[1]);
    }
    kit.tris(sides, side);
    kit.tagged({ kind: topKind === undefined ? KIND.deck : topKind }, function () { this.tris(top, topColour); });
  }

  // Walks round a plan, calling fn(x, z, angle, length, i) for each block of about `step`.
  function along(P, step, shift, fn) {
    var n = P.length, k = 0;
    for (var i = 0; i < n; i++) {
      var a = P[i], b = P[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), m = Math.max(1, Math.round(L / step)), ang = Math.atan2(dz, dx);
      for (var j = 0; j < m; j++) { var f = Math.min(0.995, (j + 0.5 + (shift && m > 1 ? (j % 2 ? 0.06 : -0.06) : 0)) / m); fn(a[0] + dx * f, a[1] + dz * f, -ang, L / m, k++); }
    }
  }
  // Courses of dressed stone, every block a slightly different shade.
  function stoneWall(kit, P, y, h, courses, step, depth, colour) {
    var ch = h / courses, was = kit.vary; kit.vary = 0.13;
    for (var c = 0; c < courses; c++) along(P, step * (c % 2 ? 0.86 : 1), c % 2, function (x, z, ry, L) { kit.box(colour, x, y + ch * (c + 0.5), z, L * 0.95, ch * 0.9, depth, ry); });
    kit.vary = was;
  }
  function logWall(kit, P, y, h, r) { // upright timbers, heads uneven
    var was = kit.vary; kit.vary = 0.18;
    along(P, r * 2.05, 0, function (x, z, ry, L, i) { kit.cyl(TIMBER, x, y, z, r, h * (0.94 + 0.12 * K.rand(i, 7)), 6, 0.8); });
    kit.vary = was;
    along(P, 0.3, 0, function (x, z, ry, L) { kit.box(TIMBER_DARK, x, y + h * 0.7, z, L, 0.022, r * 2.5, ry); });
  }
  function gabion(kit, x, y, z, r, h) { // a wicker basket of earth
    kit.cyl(WICKER, x, y, z, r, h, 9, 1.08); kit.cyl(0x7d6438, x, y + h * 0.3, z, r * 1.05, h * 0.1, 9); kit.cyl(0x7d6438, x, y + h * 0.68, z, r * 1.09, h * 0.1, 9); kit.cyl(0x8b7048, x, y + h, z, r * 0.95, 0.006, 9);
  }
  function sandbag(kit, x, y, z, ry) { var was = kit.vary; kit.vary = 0.12; kit.add(K.shapes.ball(6), BAG, x, y + 0.02, z, 0.052, 0.024, 0.033, 0, ry, 0); kit.vary = was; }
  function keg(kit, x, y, z, r, colour) { kit.cyl(colour || 0x8a5a30, x, y, z, r * 0.9, r * 1.15, 9, 1.12); kit.cyl(colour || 0x8a5a30, x, y + r * 1.15, z, r * 1.01, r * 1.05, 9, 0.88); [0.35, 1.75].forEach(function (f) { kit.cyl(0x2a2622, x, y + r * f, z, r * 1.03, r * 0.16, 9); }); kit.cyl(0x6b4526, x, y + r * 2.2, z, r * 0.8, 0.004, 9); }
  function crate(kit, x, y, z, s, ry) { kit.box(BOARD, x, y + s * 0.4, z, s * 1.3, s * 0.8, s, ry); kit.box(TIMBER_DARK, x, y + s * 0.78, z, s * 1.34, s * 0.08, s * 1.04, ry); kit.box(TIMBER_DARK, x, y + s * 0.06, z, s * 1.34, s * 0.08, s * 1.04, ry); }
  function shotPile(kit, x, y, z, r, rows, ry) { // a four-square pyramid of round shot in a timber frame
    kit.box(TIMBER_DARK, x, y + r * 0.3, z, r * 2 * rows + r, r * 0.6, r * 2 * rows + r, ry || 0);
    kit.tagged({ kind: KIND.metal }, function () {
      for (var l = 0; l < rows; l++) for (var i = 0; i < rows - l; i++) for (var j = 0; j < rows - l; j++) this.ball(IRON, x + (i - (rows - l - 1) / 2) * r * 2, y + r * 1.2 + l * r * 1.5, z + (j - (rows - l - 1) / 2) * r * 2, r, 7);
    });
  }
  function lamp(kit, x, y, z, s) {
    kit.tagged({ kind: KIND.metal }, function () { this.cyl(IRON, x, y, z, 0.006 * s, 0.05 * s, 5); this.cyl(BRASS, x, y + 0.088 * s, z, 0.02 * s, 0.016 * s, 6, 0.1); });
    kit.tagged({ glow: 1 }, function () { this.cyl(GLASS, x, y + 0.05 * s, z, 0.013 * s, 0.038 * s, 6, 1.2); });
  }

  // The works of a land battery. Returns the height of the gun platform.
  function fort(kit, type, level) {
    var P = PLAN[type](0), top, i;
    if (level === 1) { // boards on trodden earth, with baskets and sandbags to the front
      prism(kit, PLAN[type](0.045), -0.05, 0.028, EARTH, 0xb4955f, KIND.plain);
      prism(kit, PLAN[type](-0.035), 0.0, 0.055, TIMBER_DARK, BOARD);
      along(P, 0.115, 0, function (x, z, ry, L, i) {
        if (x > 0.12) gabion(kit, x, 0.028, z, 0.052, 0.1); else if (x > -0.2 || i % 3 === 0) sandbag(kit, x, 0.028, z, ry);
      });
      return 0.055;
    }
    if (level === 2) { // timber revetment on a stone footing
      stoneWall(kit, PLAN[type](0.035), -0.03, 0.09, 1, 0.13, 0.075, STONE_DARK);
      prism(kit, PLAN[type](0.0), -0.05, 0.158, TIMBER_DARK, BOARD);
      logWall(kit, P, 0.05, 0.175, 0.023);
      along(PLAN[type](-0.01), 0.112, 0, function (x, z, ry) { if (x > 0.05) { sandbag(kit, x, 0.225, z, ry); if (x > 0.2) sandbag(kit, x - 0.01, 0.255, z, ry); } });
      return 0.158;
    }
    // Finished fort: battered stone courses, a pale cornice, brass, merlons and lamps.
    stoneWall(kit, PLAN[type](0.05), -0.03, 0.1, 1, 0.16, 0.085, STONE_DARK);
    prism(kit, PLAN[type](0.0), -0.05, 0.268, STONE_DARK, 0xcaa06a);
    stoneWall(kit, PLAN[type](0.012), 0.07, 0.19, 3, 0.125, 0.07, STONE);
    along(PLAN[type](0.022), 0.2, 0, function (x, z, ry, L) { kit.box(STONE_LIGHT, x, 0.272, z, L * 1.02, 0.03, 0.1, ry); });
    kit.tagged({ kind: KIND.brass }, function () { along(PLAN[type](0.052), 0.3, 0, function (x, z, ry, L) { kit.box(BRASS, x, 0.249, z, L, 0.012, 0.022, ry); }); });
    kit.vary = 0.08;
    along(PLAN[type](0.012), 0.082, 0, function (x, z, ry, L, i) { if (i % 2) kit.box(STONE_LIGHT, x, 0.322, z, L * 1.15, 0.075, 0.06, ry); else kit.box(STONE, x, 0.295, z, L, 0.022, 0.06, ry); });
    kit.vary = 0;
    for (i = -1; i <= 1; i += 2) { // a pair of gate piers at the back, with lamps
      var bx = type === "carronade" ? -0.36 : -0.37, bz = i * (type === "carronade" ? 0.25 : 0.3);
      kit.vary = 0.1; for (var c = 0; c < 4; c++) kit.box(STONE, bx, 0.05 + c * 0.095, bz, 0.115, 0.088, 0.115, 0.02 * c); kit.vary = 0;
      kit.box(STONE_LIGHT, bx, 0.4, bz, 0.135, 0.022, 0.135); lamp(kit, bx, 0.41, bz, 1.25);
    }
    for (i = 0; i < 4; i++) kit.box(STONE, -0.44 - i * 0.03, 0.2 - i * 0.06, 0, 0.034, 0.075, 0.2); // steps up
    return 0.268;
  }

  // ---------------- guns ----------------

  // A barrel turned along +x from its profile [along 0..1, radius share].
  var CANNON = [[-0.07, 0], [-0.065, 0.32], [-0.035, 0.36], [-0.015, 0.24], [0, 0.95], [0.03, 1], [0.035, 1.12], [0.06, 1.12], [0.065, 1], [0.27, 0.94], [0.275, 1.04], [0.3, 1.04], [0.305, 0.86], [0.55, 0.77], [0.555, 0.86], [0.575, 0.86], [0.58, 0.72], [0.9, 0.6], [0.94, 0.78], [0.985, 0.8], [1, 0.72], [1, 0.42], [0.93, 0.36]];
  var SMASHER = [[-0.14, 0], [-0.13, 0.34], [-0.08, 0.38], [-0.04, 0.26], [0, 0.96], [0.08, 1.05], [0.16, 1.08], [0.18, 1], [0.5, 0.95], [0.52, 1.05], [0.58, 1.05], [0.6, 0.9], [0.84, 0.88], [0.9, 1.06], [1, 1.08], [1, 0.72], [0.86, 0.66]];
  function barrel(kit, profile, len, r, y, x0, elev, colour) {
    var g = new THREE.LatheGeometry(profile.map(function (p) { return new THREE.Vector2(p[1] * r, p[0] * len); }), 12);
    g.rotateZ(-Math.PI / 2);
    kit.tagged({ kind: KIND.metal }, function () { this.add(g, colour || IRON, x0, y, 0, 1, 1, 1, 0, 0, elev || 0); this.spar(colour || IRON, [x0 + len * 0.3, y, -r * 1.9], [x0 + len * 0.3, y, r * 1.9], r * 0.34, r * 0.34, 7); }); // trunnions
  }
  function wheel(kit, x, y, z, r, iron) {
    kit.add(K.shapes.cyl(12, 1), TIMBER_DARK, x, y, z - 0.012, r, 0.024, r, Math.PI / 2, 0, 0);
    kit.tagged({ kind: iron ? KIND.metal : KIND.plain }, function () { this.add(K.shapes.cyl(12, 1), iron ? IRON : 0x3a2716, x, y, z - 0.008, r * 1.08, 0.016, r * 1.08, Math.PI / 2, 0, 0); this.ball(iron ? BRASS : IRON, x, y, z + (z > 0 ? 0.014 : -0.014), r * 0.26, 6); });
  }
  // Stepped cheeks on four small wheels.
  function truckCarriage(kit, len, w, h, r, paint, iron) {
    [-1, 1].forEach(function (s) {
      kit.box(paint, 0.01, r + h * 0.3, s * w / 2, len, h * 0.6, 0.032); kit.box(paint, 0.03, r + h * 0.72, s * w / 2, len * 0.7, h * 0.3, 0.032); kit.box(paint, 0.055, r + h * 0.98, s * w / 2, len * 0.36, h * 0.26, 0.032);
      kit.tagged({ kind: KIND.metal }, function () { this.box(IRON, 0.055, r + h * 1.13, s * w / 2, len * 0.22, 0.01, 0.036); });
      wheel(kit, len * 0.34, r, s * (w / 2 + 0.034), r, iron); wheel(kit, -len * 0.34, r * 0.92, s * (w / 2 + 0.034), r * 0.92, iron);
    });
    kit.box(TIMBER_DARK, len * 0.34, r, 0, 0.026, 0.026, w + 0.07); kit.box(TIMBER_DARK, -len * 0.34, r, 0, 0.026, 0.026, w + 0.07); kit.box(paint, -0.02, r + h * 0.25, 0, len * 0.7, 0.02, w * 0.9);
    kit.box(0xc79a5a, -len * 0.3, r + h * 0.62, 0, len * 0.26, 0.02, 0.05); // the quoin that sets the elevation
  }

  function crewLook(level) { return level === 3 ? { coat: 0x26407c, legs: WHITE, hat: "shako", belts: true, plume: RED } : level === 2 ? { coat: 0x26407c, legs: WHITE, hat: "shako" } : { coat: 0xe9e0ca, legs: 0x3f5a92, hat: RED }; }

  // Each gun: under(kit) turns with it, kick(kit) also recoils.
  // mouth: where the shot leaves. recoil: how far it runs in (tiles).
  var GUNS = {
    carronade: function (level) {
      var r = 0.074 + level * 0.006, len = 0.28 + level * 0.012, paint = level === 3 ? 0x8c2f22 : level === 2 ? 0x9a6a3c : TIMBER;
      return {
        recoil: 0.12, mouth: [0.24 + level * 0.01, 0.166, 0],
        under: function (k) { // the slide, on a pivot, with a curved rail
          k.box(TIMBER_DARK, -0.01, 0.022, 0.05, 0.42, 0.032, 0.036); k.box(TIMBER_DARK, -0.01, 0.022, -0.05, 0.42, 0.032, 0.036); k.box(TIMBER, -0.01, 0.034, 0, 0.42, 0.012, 0.13);
          k.tagged({ kind: KIND.metal }, function () { this.cyl(IRON, 0.17, 0, 0, 0.03, 0.055, 8); for (var i = -3; i <= 3; i++) this.box(IRON, -0.2 + Math.abs(i) * 0.007, 0.008, i * 0.035, 0.018, 0.014, 0.038, i * 0.12); if (level > 1) { this.box(BRASS, -0.18, 0.046, 0, 0.012, 0.014, 0.13); } });
        },
        kick: function (k) {
          k.box(paint, 0.0, 0.068, 0, 0.29, 0.056, 0.13); k.box(paint, 0.035, 0.112, 0.056, 0.12, 0.07, 0.026); k.box(paint, 0.035, 0.112, -0.056, 0.12, 0.07, 0.026);
          barrel(k, SMASHER, len, r, 0.158, -0.055, 0.03);
          k.tagged({ kind: KIND.metal }, function () { this.spar(level === 3 ? BRASS : IRON, [-0.12, 0.094, 0], [-0.12, 0.14, 0], 0.01, 0.01, 6); this.box(level === 3 ? BRASS : IRON, -0.12, 0.09, 0, 0.012, 0.012, 0.07); if (level > 1) for (var i = 0; i < 2; i++) this.box(level === 3 ? BRASS : IRON, 0.09 - i * 0.16, 0.07, 0, 0.014, 0.06, 0.134); });
        }
      };
    },
    chainshot: function (level) {
      var r = 0.045 + level * 0.003, len = 0.36 + level * 0.02, paint = level === 3 ? 0x24407a : level === 2 ? 0x9a5a30 : 0x8a4a28;
      return {
        recoil: 0.09, mouth: [0.3 + level * 0.012, 0.166, 0],
        under: function (k) { // breeching ropes
          [-1, 1].forEach(function (s) { k.spar(ROPE, [-0.17, 0.09, s * 0.03], [0.02, 0.04, s * 0.19], 0.009, 0.009, 5); k.tagged({ kind: KIND.metal }, function () { this.ball(IRON, 0.02, 0.03, s * 0.19, 0.018, 6); }); });
        },
        kick: function (k) {
          truckCarriage(k, 0.27, 0.12, 0.09, 0.036, paint, level > 1);
          barrel(k, CANNON, len, r, 0.158, -0.09, 0.04, level === 3 ? 0x2b2a2a : IRON);
          k.tagged({ kind: KIND.metal }, function () { // a chain slung round the breech
            for (var i = 0; i < 7; i++) { var a = i / 6 * Math.PI; this.add(K.shapes.ball(4), level === 3 ? BRASS : 0x4a4b52, 0.0, 0.158 - Math.sin(a) * 0.064, Math.cos(a) * 0.07, 0.013, 0.009, 0.011, a, 0, 0); }
          });
        }
      };
    },
    longgun: function (level) {
      var r = 0.05 + level * 0.004, len = 0.6 + level * 0.055, paint = level === 3 ? 0x5f6b76 : level === 2 ? 0x8a5a34 : TIMBER;
      return {
        recoil: 0.15, mouth: [0.44 + level * 0.05, 0.2 + level * 0.008, 0],
        under: function (k) {
          k.box(TIMBER_DARK, 0, 0.012, 0.09, 0.5, 0.02, 0.04); k.box(TIMBER_DARK, 0, 0.012, -0.09, 0.5, 0.02, 0.04);
          if (level > 1) k.tagged({ kind: KIND.metal }, function () { this.box(IRON, 0, 0.026, 0.09, 0.5, 0.006, 0.014); this.box(IRON, 0, 0.026, -0.09, 0.5, 0.006, 0.014); });
        },
        kick: function (k) {
          truckCarriage(k, 0.34, 0.145, 0.1, 0.05, paint, true);
          barrel(k, CANNON, len, r, 0.19, -0.155, 0.045);
          k.tagged({ kind: KIND.brass }, function () {
            this.spar(BRASS, [-0.13, 0.09, 0], [-0.13, 0.16, 0], 0.009, 0.009, 6); this.add(K.shapes.cyl(8, 1), BRASS, -0.13, 0.106, 0, 0.03, 0.007, 0.03); // elevating screw
            if (level > 1) this.box(BRASS, -0.105, 0.19 + r * 1.12, 0, 0.02, 0.012, 0.012); // sight
            if (level === 3) { [0.03, 0.29, 0.56, 0.95].forEach(function (f) { this.add(K.shapes.cyl(12, 1), BRASS, -0.155 + len * f, 0.19 + len * f * 0.045, 0, r * (f > 0.9 ? 0.9 : 1.2 - f * 0.45), 0.02, r * (f > 0.9 ? 0.9 : 1.2 - f * 0.45), 0, 0, -Math.PI / 2 + 0.045); }, this); }
          });
        }
      };
    }
  };

  // What each battery keeps about it: stores on the works, by level.
  var STORES = {
    marines: function (k, y, lv) {
      crate(k, -0.22, y, 0.26, 0.075, 0.2); keg(k, -0.23, y, 0.14, 0.032);
      k.box(0x3a2716, -0.1, y + 0.1, -0.33, 0.02, 0.2, 0.02); k.box(0x3a2716, -0.24, y + 0.1, -0.33, 0.02, 0.2, 0.02); k.box(TIMBER, -0.17, y + 0.17, -0.33, 0.17, 0.018, 0.03); // musket rack
      for (var i = 0; i < 2 + lv; i++) { var x = -0.235 + i * 0.033; k.spar(0x6b4526, [x, y, -0.315], [x, y + 0.15, -0.34], 0.008, 0.006, 5); k.tagged({ kind: KIND.metal }, function () { this.spar(0x9a9ca2, [x, y + 0.13, -0.337], [x, y + 0.26, -0.357], 0.0045, 0.004, 4); }); }
      // the breastwork in front of them, waist high
      if (lv === 1) for (i = -3; i <= 3; i++) { sandbag(k, 0.24, y, i * 0.088, Math.PI / 2); if (Math.abs(i) < 3) sandbag(k, 0.24, y + 0.038, i * 0.088 + 0.04, Math.PI / 2); }
      if (lv === 2) { k.box(TIMBER, 0.255, y + 0.05, 0, 0.035, 0.1, 0.66); k.box(TIMBER_DARK, 0.255, y + 0.105, 0, 0.05, 0.018, 0.7); keg(k, -0.14, y, 0.28, 0.03, RED); }
      if (lv > 1) { k.box(RED, -0.235, y + 0.15, -0.05, 0.12, 0.3, 0.12); k.roof(SLATE, -0.235, y + 0.3, -0.05, 0.15, 0.075, 0.15); k.box(0x1a1410, -0.172, y + 0.12, -0.05, 0.006, 0.2, 0.066); k.box(WHITE, -0.171, y + 0.255, -0.05, 0.006, 0.012, 0.09); }
      if (lv === 3) { k.cyl(RED, -0.06, y, 0.3, 0.045, 0.06, 10); k.cyl(WHITE, -0.06, y + 0.06, 0.3, 0.046, 0.005, 10); k.tagged({ kind: KIND.brass }, function () { this.cyl(BRASS, -0.06, y + 0.004, 0.3, 0.048, 0.01, 10); this.cyl(BRASS, -0.06, y + 0.048, 0.3, 0.048, 0.01, 10); }); }
    },
    carronade: function (k, y, lv) {
      shotPile(k, -0.2, y, -0.2, 0.026 + lv * 0.001, lv === 1 ? 2 : 3, 0.3); keg(k, -0.24, y, 0.17, 0.04);
      if (lv > 1) { keg(k, -0.15, y, 0.25, 0.038); keg(k, -0.245, y + 0.09, 0.2, 0.03, RED); }
      if (lv > 2) { shotPile(k, -0.05, y, 0.29, 0.024, 2, 0.1); }
      k.cyl(0x5a3d22, -0.07, y, -0.29, 0.03, 0.05, 8, 1.15); k.cyl(0x3d7ea0, -0.07, y + 0.044, -0.29, 0.029, 0.003, 8); // a tub of water for the sponge
    },
    chainshot: function (k, y, lv) {
      var link = function (x, z, a) { // two balls and their chain, laid out ready
        k.tagged({ kind: KIND.metal }, function () { var c = Math.cos(a) * 0.06, s = Math.sin(a) * 0.06; this.ball(IRON, x + c, y + 0.026, z + s, 0.027, 7); this.ball(IRON, x - c, y + 0.026, z - s, 0.027, 7); for (var i = -1; i <= 1; i++) this.box(0x55565c, x + c * i * 0.4, y + 0.026, z + s * i * 0.4, 0.026, 0.009, 0.014, -a, i ? 0.7 : 0); });
      };
      for (var i = 0; i < 1 + lv; i++) link(-0.2 + (i % 2) * 0.03, 0.27 - i * 0.07, 0.5 + i * 0.35);
      // a stump of mast with a yard: chain hung up to be sorted, by the fathom
      var H = 0.36 + lv * 0.09; k.spar(TIMBER, [-0.27, y, -0.22], [-0.27, y + H, -0.22], 0.021, 0.014, 7); k.spar(TIMBER_DARK, [-0.27, y + H * 0.82, -0.36], [-0.27, y + H * 0.82, -0.06], 0.011, 0.009, 6);
      k.tagged({ kind: KIND.metal }, function () { for (var c = 0; c < 2 + lv; c++) { var z = -0.33 + c * 0.055, n = 5 + (c * 3 + lv) % 4; for (var j = 0; j < n; j++) this.box(0x4a4b52, -0.27, y + H * 0.8 - j * 0.026, z, 0.012, 0.022, 0.006, j % 2 ? Math.PI / 2 : 0); if (c % 2 === 0) this.ball(IRON, -0.27, y + H * 0.8 - n * 0.026 - 0.016, z, 0.023, 6); } });
      k.cyl(ROPE, -0.1, y, -0.3, 0.05, 0.022, 10); k.cyl(ROPE, -0.1, y + 0.022, -0.3, 0.04, 0.02, 10); k.cyl(0x6e5a38, -0.1, y + 0.03, -0.3, 0.02, 0.013, 8);
      if (lv > 1) { k.box(TIMBER, 0.03, y + 0.07, 0.335, 0.4, 0.015, 0.02); k.box(TIMBER, 0.03, y + 0.07, -0.355, 0.24, 0.015, 0.02); }
      if (lv > 2) { crate(k, -0.03, y, 0.3, 0.07, 0.1); k.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, -0.27, y + H + 0.012, -0.22, 0.02, 7); }); }
    },
    longgun: function (k, y, lv) {
      shotPile(k, -0.2, y, 0.21, 0.025, lv === 1 ? 2 : 3, 0);
      var stone = lv > 1 ? STONE_LIGHT : TIMBER; k.box(stone, -0.24, y + 0.065, -0.2, 0.15, 0.13, 0.15); k.roof(lv > 1 ? SLATE : 0x6b3f2a, -0.24, y + 0.13, -0.2, 0.18, 0.075, 0.18); k.box(TIMBER_DARK, -0.164, y + 0.05, -0.2, 0.005, 0.095, 0.055); // powder store
      k.spar(0xc9a268, [-0.02, y + 0.012, -0.26], [0.26, y + 0.012, -0.19], 0.007, 0.007, 5); k.cyl(BAG, 0.26, y, -0.19, 0.016, 0.03, 7); // rammer
      if (lv > 1) keg(k, -0.11, y, -0.29, 0.03, RED);
      if (lv > 2) { shotPile(k, 0.04, y, 0.27, 0.022, 2, 0); k.tagged({ kind: KIND.brass }, function () { this.spar(BRASS, [-0.05, y + 0.13, -0.33], [0.05, y + 0.155, -0.33], 0.011, 0.014, 7); }); [[-0.04, 0.02], [0.02, 0.02], [-0.01, -0.03]].forEach(function (o) { k.spar(TIMBER_DARK, [0, y + 0.135, -0.33], [o[0] * 1.4, y, -0.33 + o[1] * 1.4], 0.005, 0.005, 4); }); } // the captain's telescope
    }
  };

  // ---------------- geometry, built once per type and level ----------------

  var cache = {};
  function once(key, make) { return cache[key] || (cache[key] = make()); }
  function kitted(seed, fn) { var k = new Kit(seed); fn(k); return k.merge(); }

  function worksFor(type, level) {
    return once(type + level, function () {
      var out = {}, flags = [], kit = new Kit(level * 7 + type.length);
      out.top = fort(kit, type, level);
      STORES[type](kit, out.top, level);
      if (level > 1) { // colours at the back: a pennant, then the Union flag on a tall staff
        var H = level === 3 ? 0.72 : 0.46, fx = -0.35, fz = type === "longgun" ? 0.03 : 0.0; if (type === "carronade") fx = -0.33;
        kit.spar(TIMBER_DARK, [fx, out.top - 0.05, fz], [fx, out.top + H, fz], 0.013, 0.008, 6); kit.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, fx, out.top + H, fz, 0.018, 7); });
        flags.push(level === 3 ? { row: FLAG.command, at: [fx, out.top + H - 0.015, fz], w: 0.3, h: 0.19 } : { row: FLAG.pennant, at: [fx, out.top + H - 0.012, fz], w: 0.26, h: 0.05, taper: 0.75 });
      }
      out.solid = kit.merge(); out.flags = K.flagGeometry(flags);
      return out;
    });
  }

  function add(root, geo, mat, shadow) { var m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = shadow !== false; root.add(m); return m; }

  // Three flags of the signal book on a light staff: raised over each battery
  // the England Expects signal quickens, and struck when it ends.
  function signalHoist(root, set, x, y, z, high) {
    var g = new THREE.Group(); g.position.set(x, y, z);
    add(g, once("staff" + high, function () { return kitted(1, function (k) { k.spar(TIMBER_DARK, [0, 0, 0], [0, high, 0], 0.01, 0.006, 5); k.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, 0, high, 0, 0.013, 6); }); }); }), set.paint, false);
    add(g, once("signals" + high, function () { return K.flagGeometry([4, 6, 5].map(function (row, i) { return { row: row, at: [0, high - 0.02 - i * 0.105, 0], w: 0.15, h: 0.095 }; })); }), set.flag, false);
    g.visible = false; g.userData.high = high;
    root.add(g);
    return g;
  }

  // ---------------- land batteries ----------------

  function landBattery(tower) {
    var type = tower.type, level = tower.level || 1, set = setFor("ally"), W = worksFor(type, level), root = new THREE.Group();
    var base = new THREE.Group(); base.rotation.y = -(tower.heading || 0); root.add(base);
    add(base, W.solid, set.paint);
    if (W.flags) add(base, W.flags, set.flag);
    var gun = new THREE.Group(); gun.position.y = W.top; root.add(gun);
    var u = root.userData; u.gun = gun; u.top = W.top; u.since = 99; u.men = [];
    u.hoist = signalHoist(base, set, -0.02, W.top, type === "marines" ? 0.36 : 0.33, 0.62);
    if (type === "marines") squad(u, gun, level, set);
    else {
      var spec = GUNS[type](level);
      add(gun, once(type + level + "under", function () { return kitted(2, spec.under); }), set.paint);
      u.kickPart = add(gun, once(type + level + "kick", function () { return kitted(3, spec.kick); }), set.paint);
      u.recoil = spec.recoil;
      u.muzzle = new THREE.Object3D(); u.muzzle.position.fromArray(spec.mouth); gun.add(u.muzzle);
      // The crew: a gunner with the match, a rammer who works between shots, and at level 3 an officer.
      var look = crewLook(level), s = 0.24;
      add(gun, once("gunner" + level, function () {
        return kitted(4, function (k) {
          k.man(-0.2, 0, 0.15, s, Object.assign({ ry: -0.5, pose: "haul" }, look)); k.spar(0x6b4526, [-0.13, 0.13, 0.12], [-0.05, 0.19, 0.075], 0.005, 0.005, 4); k.tagged({ glow: 1 }, function () { this.ball(0xffa040, -0.05, 0.193, 0.075, 0.009, 5); });
          if (level === 3) { k.man(-0.27, 0, -0.06, s * 1.04, { coat: 0x26407c, legs: WHITE, hat: "bicorne", epaulettes: true, ry: 0.2 }); k.tagged({ kind: KIND.metal }, function () { this.spar(0xd9dce2, [-0.24, 0.13, -0.13], [-0.13, 0.22, -0.15], 0.005, 0.002, 4); }); }
        });
      }), set.paint);
      u.rammer = add(gun, once("rammer" + level, function () { return kitted(5, function (k) { k.man(0, 0, 0, s, Object.assign({ ry: 0, pose: "aim" }, look)); k.spar(0xc9a268, [-0.05, 0.145, 0.03], [0.25, 0.155, 0.03], 0.0065, 0.0065, 5); k.add(K.shapes.cyl(7, 1), BAG, 0.25, 0.155, 0.03, 0.014, 0.03, 0.014, 0, 0, -Math.PI / 2); }); }), set.paint);
      u.rammer.position.set(0.04, 0, -0.15);
    }
    return root;
  }

  // Marines in line abreast, each with his musket: levelled, or upright while he loads.
  function squad(u, gun, level, set) {
    var n = level + 1, s = 0.265, look = { coat: RED, legs: WHITE, belts: true, hat: "shako", plume: level === 3 ? WHITE : level === 2 ? RED : 0 };
    var aim = once("marineAim" + level, function () {
      return kitted(6, function (k) { k.man(0, 0, 0, s, Object.assign({ pose: "aim" }, look)); k.spar(0x6b4526, [-0.01, 0.166, 0.02], [0.13, 0.17, 0.02], 0.0095, 0.007, 5); k.tagged({ kind: KIND.metal }, function () { this.spar(0x9a9ca2, [0.08, 0.176, 0.02], [0.225, 0.179, 0.02], 0.0055, 0.005, 5); this.spar(0xd9dce2, [0.22, 0.175, 0.02], [0.275, 0.176, 0.02], 0.003, 0.0012, 4); }); });
    });
    var load = once("marineLoad" + level, function () {
      return kitted(6, function (k) { k.man(0, 0, 0, s, Object.assign({ pose: "haul" }, look)); k.spar(0x6b4526, [0.075, 0.0, 0.01], [0.085, 0.13, 0.015], 0.0095, 0.007, 5); k.tagged({ kind: KIND.metal }, function () { this.spar(0x9a9ca2, [0.085, 0.12, 0.015], [0.094, 0.235, 0.018], 0.0055, 0.005, 5); this.spar(0xc9a268, [0.1, 0.17, 0.02], [0.105, 0.3, 0.02], 0.003, 0.003, 4); }); });
    });
    for (var i = 0; i < n; i++) {
      var man = new THREE.Group(), a = add(man, aim, set.paint), l = add(man, load, set.paint);
      man.position.set(0.075 - (i % 2) * 0.055, 0, (i - (n - 1) / 2) * 0.145); l.visible = false;
      man.userData = { aim: a, load: l, since: 99, x: man.position.x, k: i * 0.17 };
      gun.add(man); u.men.push(man);
    }
    if (level > 1) add(gun, once("sergeant" + level, function () {
      return kitted(8, function (k) {
        k.man(-0.12, 0, (n / 2) * 0.145 + 0.01, s * 1.04, { coat: RED, legs: WHITE, belts: true, hat: level === 3 ? "bicorne" : "shako", epaulettes: true, ry: -0.35 });
        var z = (n / 2) * 0.145 - 0.05; if (level === 3) k.tagged({ kind: KIND.metal }, function () { this.spar(0xd9dce2, [-0.07, 0.14, z], [0.04, 0.27, z - 0.02], 0.006, 0.002, 4); }); else k.spar(0x6b4526, [-0.06, 0, z], [-0.06, 0.36, z], 0.006, 0.005, 4);
      });
    }), set.paint);
    u.next = 0;
  }

  // ---------------- Fireship dock ----------------

  // How high the water lies below the works; set from the tile's height in update.
  function dockGeometry(level) {
    return once("dock" + level, function () {
      var kit = new Kit(level * 11), flags = [], stone = level > 1, i, z;
      kit.vary = 0.12;
      if (stone) { // a quay of dressed stone
        prism(kit, [[0.36, -0.44], [0.36, 0.44], [-0.44, 0.44], [-0.44, -0.44]], -0.06, 0.066, STONE_DARK, level === 3 ? 0xc9bfa8 : 0xb8ad97, KIND.plain);
        stoneWall(kit, [[0.36, -0.44], [0.36, 0.44], [-0.44, 0.44], [-0.44, -0.44]], -0.05, 0.11, 1, 0.15, 0.07, STONE);
        if (level === 3) for (i = 0; i < 6; i++) kit.box(STONE_LIGHT, 0.36, 0.076, -0.37 + i * 0.148, 0.09, 0.03, 0.14);
      } else {
        kit.box(EARTH, -0.06, 0.0, 0, 0.78, 0.05, 0.84);
        for (i = 0; i < 10; i++) kit.box(BOARD, -0.06, 0.036, -0.375 + i * 0.083, 0.78, 0.024, 0.077);
      }
      // The pier, running out over the water on piles: planks, stringers, cross braces.
      var w = level === 3 ? 0.62 : level === 2 ? 0.44 : 0.32, py = stone ? 0.07 : 0.045, N = 7;
      for (i = 0; i < N; i++) kit.box(i % 3 ? BOARD : 0xa97b48, 0.3 + i * 0.042, py, 0, 0.038, 0.018, w * (0.96 + 0.06 * K.rand(i, 4)));
      [-1, 1].forEach(function (s) {
        kit.box(TIMBER_DARK, 0.42, py - 0.02, s * w * 0.4, 0.28, 0.024, 0.026);
        [0.42, 0.565].forEach(function (x, j) { kit.cyl(TIMBER_DARK, x, -0.62, s * w * 0.5, 0.024, 0.62 + py + 0.07, 7, 0.9); kit.cyl(0xe6dcc4, x, py + 0.062, s * w * 0.5, 0.0245, 0.012, 7); });
        kit.spar(TIMBER_DARK, [0.565, -0.2, s * w * 0.48], [0.42, py - 0.03, s * w * 0.48], 0.012, 0.012, 5);
        kit.spar(ROPE, [0.42, py + 0.05, s * w * 0.5], [0.49, py + 0.02, s * w * 0.5], 0.006, 0.006, 4); kit.spar(ROPE, [0.49, py + 0.02, s * w * 0.5], [0.565, py + 0.05, s * w * 0.5], 0.006, 0.006, 4);
        lamp(kit, 0.565, py + 0.07, s * w * 0.5, 1.1);
      });
      if (level === 3) kit.cyl(TIMBER_DARK, 0.565, -0.62, 0, 0.024, 0.62 + py + 0.05, 7);
      var top = stone ? 0.066 : 0.048;
      // The yard: pitch shed, barrels, timber, and more of everything as it grows.
      var sw = level === 3 ? 0.46 : 0.34, sh = 0.17 + level * 0.025;
      for (i = 0; i < 6; i++) kit.box(level === 3 ? 0x8d3a28 : TIMBER, -0.31, top + sh * (i + 0.5) / 6, 0.08, 0.21, sh / 6 * 0.93, sw);
      kit.vary = 0;
      kit.roof(level === 1 ? TAR : SLATE, -0.31, top + sh, 0.08, sw * 1.1, 0.13, 0.27, Math.PI / 2);
      kit.box(0x1d140d, -0.203, top + 0.07, 0.08, 0.006, 0.14, 0.12); kit.tagged({ glow: 1 }, function () { this.box(0xffb050, -0.2, top + 0.06, 0.08, 0.004, 0.06, 0.06); });
      for (i = 0; i < 3 + level * 2; i++) keg(kit, -0.13 + (i % 3) * 0.075 + (i > 5 ? 0.03 : 0), top + (i > 5 ? 0.068 : 0), -0.36 + Math.floor((i % 6) / 3) * 0.08, 0.031, 0x4a3018);
      for (i = 0; i < 2 + level; i++) kit.spar(BOARD, [-0.12, top + 0.014 + Math.floor(i / 3) * 0.026, 0.33 + (i % 3) * 0.03], [0.2, top + 0.014 + Math.floor(i / 3) * 0.026, 0.33 + (i % 3) * 0.03], 0.014, 0.012, 6);
      crate(kit, 0.12, top, -0.32, 0.07, 0.3); kit.cyl(ROPE, 0.2, top, 0.2, 0.045, 0.03, 10); kit.cyl(0x6e5a38, 0.2, top + 0.02, 0.2, 0.02, 0.012, 8);
      kit.man(0.08, top, 0.06, 0.23, { coat: 0xe9e0ca, legs: 0x3f5a92, hat: RED, ry: 0.2, pose: "haul" });
      if (level > 1) { // a timber crane swinging powder aboard
        kit.spar(TIMBER_DARK, [0.24, top, -0.2], [0.24, top + 0.46, -0.2], 0.022, 0.016, 7); kit.spar(TIMBER, [0.24, top + 0.4, -0.2], [0.5, top + 0.5, -0.06], 0.014, 0.01, 6); kit.spar(TIMBER, [0.24, top + 0.2, -0.2], [0.37, top + 0.45, -0.13], 0.01, 0.01, 5);
        kit.spar(ROPE, [0.5, top + 0.5, -0.06], [0.5, top + 0.24, -0.06], 0.004, 0.004, 4); keg(kit, 0.5, top + 0.17, -0.06, 0.028, RED);
        kit.man(-0.04, top, -0.16, 0.23, { coat: 0x26407c, legs: WHITE, hat: 0x17181c, ry: 0.8 });
      }
      if (level === 3) { // an iron brazier for the slow match, and colours over the yard
        kit.tagged({ kind: KIND.metal }, function () { this.cyl(IRON, 0.05, top, 0.24, 0.018, 0.07, 6); this.cyl(IRON, 0.05, top + 0.07, 0.24, 0.032, 0.05, 8, 1.35); }); kit.tagged({ glow: 1 }, function () { this.ball(0xffa040, 0.05, top + 0.12, 0.24, 0.034, 6, 0.6); });
        kit.spar(TIMBER_DARK, [-0.4, top, -0.12], [-0.4, top + 0.68, -0.12], 0.013, 0.008, 6); kit.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, -0.4, top + 0.68, -0.12, 0.018, 7); });
        flags.push({ row: FLAG.command, at: [-0.4, top + 0.665, -0.12], w: 0.3, h: 0.19 });
        kit.man(0.22, top, 0.34, 0.24, { coat: 0x26407c, legs: WHITE, hat: "bicorne", epaulettes: true, ry: -0.4 });
      } else if (level === 2) { kit.spar(TIMBER_DARK, [-0.4, top, -0.12], [-0.4, top + 0.46, -0.12], 0.012, 0.008, 6); flags.push({ row: FLAG.pennant, at: [-0.4, top + 0.45, -0.12], w: 0.26, h: 0.05, taper: 0.75 }); }
      return { solid: kit.merge(), flags: K.flagGeometry(flags), top: top };
    });
  }

  var HULK = { len: 0.36, beam: 0.14, sail: 0xcdbb94 };
  function hulk(set) { // a fireship's hull, rig and stores
    var p = EE.hulls3d.parts("fireship", "", HULK), g = new THREE.Group();
    add(g, p.solid, set.paint); add(g, p.sails, set.sail); g.add(new THREE.LineSegments(p.rope, set.rope));
    return g;
  }

  function dock(tower) {
    var level = tower.level || 1, D = dockGeometry(level), set = setFor("ally"), root = new THREE.Group(), g = new THREE.Group(), u = root.userData;
    g.rotation.y = -(tower.heading || 0); root.add(g);
    add(g, D.solid, set.paint); if (D.flags) add(g, D.flags, set.flag);
    u.dock = g;
    // Hulks fitting out alongside the pier head, one per launch.
    u.boats = (level === 3 ? [-0.215, 0.215] : [level === 2 ? 0.05 : 0]).map(function (z) { var b = hulk(set); b.position.set(0.665, -0.14, z); b.rotation.y = -Math.PI / 2; g.add(b); return b; });
    if (level === 3) { u.flames = [flame(0.05, D.top + 0.17, 0.24, 0.1)]; g.add(u.flames[0]); }
    u.hoist = signalHoist(g, set, 0.3, D.top, 0.4, 0.6);
    return root;
  }

  var flameMat = {};
  function flame(x, y, z, h, inner) {
    var key = inner ? "in" : "out";
    if (!flameMat[key]) { flameMat[key] = new THREE.MeshBasicMaterial({ color: inner ? 0xffd070 : 0xff7a20, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }); flameMat[key].userData.shared = true; }
    var m = new THREE.Mesh(once("flame", function () { var c = new THREE.ConeGeometry(0.34, 1, 6); c.translate(0, 0.5, 0); c.userData.shared = true; return c; }), flameMat[key]);
    m.position.set(x, y - h / 2, z); m.scale.setScalar(h); m.userData.h = h; m.userData.ph = x * 31 + z * 17 + (inner ? 1 : 0);
    return m;
  }
  function flicker(list, time, k) { (list || []).forEach(function (f) { var h = f.userData.h * (k === undefined ? 1 : k), p = f.userData.ph; f.scale.set(h * (0.9 + 0.1 * Math.sin(time * 17 + p)), h * (0.85 + 0.22 * Math.sin(time * 13 + p) + 0.12 * Math.sin(time * 29 + p * 2)), h * (0.9 + 0.1 * Math.cos(time * 15 + p))); }); }

  // ---------------- Semaphore station ----------------

  function semaphoreGeometry(level) {
    return once("semaphore" + level, function () {
      var kit = new Kit(level * 5 + 2), flags = [], y, i, a, S = 0.3, H = level === 1 ? 0.52 : level === 2 ? 0.62 : 0.6;
      if (level === 1) { prism(kit, PLAN.semaphore(0.05), -0.05, 0.028, EARTH, 0xb4955f, KIND.plain); y = 0.03; along(PLAN.semaphore(0.02), 0.14, 0, function (x, z, ry, L, k) { if (k % 2) kit.cyl(TIMBER, x, 0.02, z, 0.013, 0.1, 5); }); along(PLAN.semaphore(0.02), 0.28, 0, function (x, z, ry, L) { kit.box(BOARD, x, 0.1, z, L, 0.016, 0.012, ry); }); }
      else y = fort(kit, "semaphore", level === 2 ? 2 : 3);
      var deck = y + H;
      if (level < 3) { // four raking legs, cross-braced, a hut below at level 2
        [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(function (c, k, all) {
          var foot = [c[0] * 0.22, y, c[1] * 0.22], head = [c[0] * 0.13, deck, c[1] * 0.13], n = all[(k + 1) % 4], f2 = [n[0] * 0.22, y, n[1] * 0.22], h2 = [n[0] * 0.13, deck, n[1] * 0.13];
          kit.spar(level === 2 ? WHITE : TIMBER, foot, head, 0.02, 0.016, 6);
          var m = function (A, B, t) { return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]; };
          kit.spar(TIMBER_DARK, m(foot, head, 0.08), m(f2, h2, 0.52), 0.009, 0.009, 4); kit.spar(TIMBER_DARK, m(f2, h2, 0.08), m(foot, head, 0.52), 0.009, 0.009, 4); kit.spar(TIMBER_DARK, m(foot, head, 0.54), m(f2, h2, 0.54), 0.01, 0.01, 4); kit.spar(TIMBER_DARK, m(foot, head, 0.56), m(f2, h2, 0.94), 0.008, 0.008, 4);
        });
        if (level === 2) { kit.vary = 0.05; for (i = 0; i < 6; i++) kit.box(WHITE, 0, y + 0.02 + i * 0.034, 0, 0.27, 0.031, 0.27); kit.vary = 0; kit.box(NAVY, 0.138, y + 0.075, 0.05, 0.006, 0.14, 0.07); kit.tagged({ glow: 1 }, function () { this.box(0xd9b878, 0.138, y + 0.12, -0.06, 0.006, 0.06, 0.06); }); kit.roof(SLATE, 0, y + 0.215, 0, 0.33, 0.09, 0.33); }
      } else { // a round tower of dressed stone, whitewashed above
        prism(kit, round(0.16, 12), y, deck, WHITE, STONE_LIGHT, KIND.plain);
        stoneWall(kit, round(0.17, 12), y, H * 0.42, 3, 0.09, 0.05, STONE); kit.vary = 0.04; stoneWall(kit, round(0.157, 12), y + H * 0.42, H * 0.52, 4, 0.1, 0.04, WHITE); kit.vary = 0;
        for (i = 0; i < 12; i++) { a = i / 12 * 6.283; kit.box(NAVY, Math.cos(a) * 0.178, y + H * 0.44, Math.sin(a) * 0.178, 0.02, 0.025, 0.1, -a); }
        kit.tagged({ glow: 1 }, function () { for (var w = 0; w < 5; w++) { var b = w * 1.257 + 0.3; this.box(0xd9b878, Math.cos(b) * 0.178, y + H * (w % 2 ? 0.68 : 0.24), Math.sin(b) * 0.178, 0.012, 0.075, 0.045, -b); } });
        kit.box(TIMBER_DARK, 0.19, y + 0.065, 0, 0.012, 0.13, 0.075); kit.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, 0.2, y + 0.065, 0.024, 0.007, 5); });
      }
      // The look-out platform: boards, rail, and a ladder up to it.
      var r = level === 3 ? 0.235 : 0.19; for (i = 0; i < 7; i++) kit.box(i % 2 ? BOARD : 0xa97b48, 0, deck + 0.008, (i - 3) * r * 0.29, r * 2, 0.018, r * 0.27);
      along([[r, -r], [r, r], [-r, r], [-r, -r]], 0.13, 0, function (x, z, ry, L) { kit.box(level === 1 ? TIMBER : WHITE, x, deck + 0.055, z, 0.012, 0.08, 0.012); kit.box(level === 1 ? TIMBER : WHITE, x, deck + 0.096, z, L, 0.012, 0.014, ry); });
      if (level === 3) kit.tagged({ kind: KIND.brass }, function () { [[r, -r], [r, r], [-r, r], [-r, -r]].forEach(function (c) { kit.ball(BRASS, c[0], deck + 0.115, c[1], 0.017, 6); }); });
      [-0.03, 0.03].forEach(function (d) { kit.spar(0xc9a268, [-0.31, y, d + 0.02], [-0.19, deck + 0.03, d + 0.02], 0.007, 0.007, 4); }); for (i = 1; i < 9; i++) { a = i / 9; kit.box(0xc9a268, -0.31 + 0.12 * a, y + (deck - y) * a, 0.02, 0.007, 0.007, 0.066); }
      // The shutter frame above, and a yard for the flag hoists.
      var fh = level === 1 ? 0.5 : level === 2 ? 0.56 : 0.6, sp = 0.15; [-1, 0, 1].forEach(function (s) { kit.box(level === 1 ? TIMBER_DARK : 0x1f2f5c, 0.05, deck + fh / 2, s * sp, 0.024, fh, s ? 0.026 : 0.014); });
      for (i = 0; i < 4; i++) kit.box(level === 1 ? TIMBER_DARK : 0x1f2f5c, 0.05, deck + fh - i * (fh - 0.13) / 3, 0, 0.026, 0.018, sp * 2 + 0.04);
      [-1, 1].forEach(function (s) { kit.spar(ROPE, [0.05, deck + fh, s * sp], [-r, deck + 0.05, s * r], 0.0045, 0.0045, 4); });
      var mh = fh + 0.2 + level * 0.06, mx = -0.05; kit.spar(TIMBER_DARK, [mx, deck, 0], [mx, deck + mh, 0], 0.016, 0.009, 6); kit.spar(TIMBER_DARK, [mx, deck + mh * 0.86, -0.25], [mx, deck + mh * 0.86, 0.25], 0.009, 0.009, 5); kit.tagged({ kind: KIND.brass }, function () { this.ball(BRASS, mx, deck + mh, 0, 0.019, 7); });
      flags.push(level === 3 ? { row: FLAG.command, at: [mx, deck + mh - 0.01, 0], w: 0.27, h: 0.17 } : { row: FLAG.pennant, at: [mx, deck + mh - 0.01, 0], w: 0.24, h: 0.045, taper: 0.75 });
      for (i = 0; i < level * 2; i++) flags.push({ row: FLAG.signal + (i * 3 + level) % 4, at: [mx, deck + mh * 0.84 - Math.floor(i / 2) * 0.115, i % 2 ? 0.23 : -0.23], w: 0.15, h: 0.095 });
      // The signalman, with a glass; a clerk joins him, then an officer.
      kit.man(-0.11, deck + 0.017, 0.12, 0.2, { coat: 0x26407c, legs: WHITE, hat: 0x17181c, ry: 0.5, pose: "aim" }); kit.tagged({ kind: KIND.brass }, function () { this.spar(BRASS, [-0.08, deck + 0.15, 0.13], [-0.01, deck + 0.158, 0.165], 0.008, 0.011, 6); });
      if (level > 1) kit.man(-0.11, deck + 0.017, -0.12, 0.2, { coat: 0xe9e0ca, legs: 0x3f5a92, hat: 0x17181c, ry: -0.1, pose: "haul" });
      if (level > 2) kit.man(0.14, deck + 0.017, 0.17, 0.205, { coat: 0x26407c, legs: WHITE, hat: "bicorne", epaulettes: true, ry: 0.9 });
      return { solid: kit.merge(), flags: K.flagGeometry(flags), deck: deck, fh: fh, sp: sp };
    });
  }

  function semaphore(tower) {
    var level = tower.level || 1, S = semaphoreGeometry(level), set = setFor("support"), root = new THREE.Group(), g = new THREE.Group(), u = root.userData;
    g.rotation.y = -(tower.heading || 0); root.add(g);
    add(g, S.solid, set.paint); add(g, S.flags, set.flag);
    // Six shutters, each turning on its own axle.
    var ph = (S.fh - 0.13) / 3, plate = once("shutter" + level, function () { return kitted(1, function (k) { k.box(0x17181c, 0, 0, 0, 0.012, ph * 0.84, S.sp * 0.82); k.box(WHITE, 0.0075, 0, 0, 0.003, ph * 0.52, S.sp * 0.52); k.box(WHITE, -0.0075, 0, 0, 0.003, ph * 0.52, S.sp * 0.52); }); });
    u.shutters = new THREE.InstancedMesh(plate, set.paint, 6); u.shutters.castShadow = true; u.shutters.frustumCulled = false; g.add(u.shutters);
    u.turn = [0, 0, 0, 0, 0, 0]; u.at = [];
    for (var i = 0; i < 6; i++) u.at.push([0.05, S.deck + S.fh - (Math.floor(i / 2) + 0.5) * ph, (i % 2 ? 0.5 : -0.5) * S.sp]);
    poseShutters(u);
    return root;
  }
  var sM = new THREE.Matrix4();
  function poseShutters(u) { for (var i = 0; i < 6; i++) { sM.makeRotationZ(u.turn[i]); sM.setPosition(u.at[i][0], u.at[i][1], u.at[i][2]); u.shutters.setMatrixAt(i, sM); } u.shutters.instanceMatrix.needsUpdate = true; }

  // ---------------- HMS Victory ----------------

  function victory(tower) {
    var level = tower.level || 1, set = setFor("victory"), p = EE.hulls3d.parts("victory", "", { level: level }), root = new THREE.Group(), body = new THREE.Group(), u = root.userData;
    root.add(body);
    add(body, p.solid, set.paint); add(body, p.fine, set.paint, false);
    var sails = add(body, p.sails, set.sail); sails.receiveShadow = false;
    add(body, p.flags, set.flag, false); body.add(new THREE.LineSegments(p.rope, set.rope));
    // Nelson's signal, strung from masthead to masthead.
    var line = add(body, once("dress" + level, function () {
      var tips = p.masts.map(function (m) { return [m.x, m.base + m.h]; }), pts = [[p.spec.hull.len * 0.5 + 0.22, 0.42]].concat(tips, [[-p.spec.hull.len * 0.5 - 0.02, 0.36]]), f = [], n = 0;
      for (var s = 0; s < pts.length - 1; s++) for (var i = 1; i < 5; i++) { var t = i / 5, x = pts[s][0] + (pts[s + 1][0] - pts[s][0]) * t, y = pts[s][1] + (pts[s + 1][1] - pts[s][1]) * t - Math.sin(t * Math.PI) * 0.03; f.push({ row: FLAG.signal + (n++ * 3) % 4, at: [x, y, 0], w: 0.12, h: 0.1 }); }
      return K.flagGeometry(f);
    }), set.flag, false);
    line.visible = false;
    root.rotation.y = -(tower.heading || 0);
    u.body = body; u.ship = true; u.dress = line; u.set = set; u.len = p.spec.hull.len;
    set.D.uRipple.value.set(99, 99, u.len, 0.036);
    return root;
  }

  // ---------------- fireships at sea ----------------

  var seaSets = [];
  function fireshipModel() {
    var root = new THREE.Group(), body = new THREE.Group(), set = seaSets.pop() || K.materials({ sail: HULK.sail, flags: "britain" }), u = root.userData;
    var g = hulk(set); g.scale.setScalar(1.12); body.add(g); root.add(body);
    set.D.uHurt.value = 0.5; set.D.uChar.value = 1; set.D.uSplit.value = 0; set.D.uSeed.value = seaSets.length * 3.1;
    u.flames = [flame(-0.11, 0.13, 0.02, 0.2), flame(0.02, 0.15, -0.015, 0.28), flame(0.12, 0.12, 0.015, 0.17), flame(-0.11, 0.1, 0.02, 0.11, true), flame(0.02, 0.12, -0.015, 0.16, true), flame(0.12, 0.1, 0.015, 0.1, true)];
    u.flames.forEach(function (f) { body.add(f); });
    u.body = body; u.set = set; u.look = HULK;
    return root;
  }

  function syncFireships(rd, state, dt, time) {
    var fs = rd.fireships3d || (rd.fireships3d = { live: {}, dying: [] }), seen = {};
    (state.fireships || []).forEach(function (f) {
      var obj = fs.live[f.id];
      if (!obj) { obj = fs.live[f.id] = fireshipModel(); obj.userData.heading = f.angle; rd.groups.towers.add(obj); }
      seen[f.id] = true;
      var u = obj.userData, body = u.body;
      u.heading = wrapAngle(u.heading + wrapAngle(f.angle - u.heading) * Math.min(1, dt * 7));
      if (dt > 0 && u.lastX !== undefined) u.speed = Math.hypot(f.x - u.lastX, f.y - u.lastZ) / dt;
      u.lastX = f.x; u.lastZ = f.y;
      obj.position.set(f.x, 0, f.y); obj.rotation.y = -u.heading;
      body.position.y = EE.world3d.seaHeight(f.x, f.y, time);
      body.rotation.x = Math.sin(time * 2.3 + f.id) * 0.07; body.rotation.z = Math.sin(time * 1.7 + f.id) * 0.045;
      flicker(u.flames, time);
    });
    Object.keys(fs.live).forEach(function (id) { if (!seen[id]) { fs.live[id].userData.age = 0; fs.dying.push(fs.live[id]); delete fs.live[id]; } });
    // One that rammed, was shot down or burnt out breaks up and goes under.
    fs.dying = fs.dying.filter(function (obj) {
      var u = obj.userData, f = (u.age += dt) / 0.9;
      u.set.D.uSplit.value = Math.min(0.8, f); u.body.position.y -= dt * 0.32 * Math.min(1, f * 2); flicker(u.flames, time, Math.max(0.001, 1 - f * 1.3));
      if (f < 1) return true;
      rd.groups.towers.remove(obj); seaSets.push(u.set);
      return false;
    });
  }

  // ---------------- registry, firing, update ----------------

  var MODELS = { marines: landBattery, carronade: landBattery, chainshot: landBattery, longgun: landBattery, fireship: dock, semaphore: semaphore, victory: victory };
  function create(tower) { return (MODELS[tower.type] || landBattery)(tower); }

  function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function ease(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }

  var at = new THREE.Vector3();
  function fire(obj, e) {
    var u = obj.userData;
    if (u.ship) { var R = u.set.D.uRipple.value; if (e.side > 0) R.x = 0; else R.y = 0; u.kick = 1; u.kickSide = e.side; return null; }
    if (!u.gun) return null;
    u.aim = e.angle; u.gun.rotation.y = -e.angle; // she fires where she points
    obj.updateMatrixWorld(true);
    if (u.men.length) {
      var man = u.men[u.next++ % u.men.length];
      man.userData.since = 0;
      return man.localToWorld(at.set(0.25, 0.18, 0.02));
    }
    u.since = 0;
    return u.muzzle.getWorldPosition(at);
  }

  function update(obj, tower, dt, time) {
    var u = obj.userData, on = G.uSignal.value.y;
    if (u.hoist) { u.hoist.visible = on > 0.02; if (u.hoist.visible) u.hoist.position.y = (u.top || 0.06) - (1 - ease(on)) * u.hoist.userData.high; }
    if (u.ship) {
      // HMS Victory rides the swell and heels from her own broadside.
      var R = u.set.D.uRipple.value; R.x = Math.min(99, R.x + dt); R.y = Math.min(99, R.y + dt);
      u.kick = Math.max(0, (u.kick || 0) - dt * 1.3);
      u.body.position.y = EE.world3d.seaHeight(tower.x, tower.y, time) - 0.012;
      u.body.rotation.x = Math.sin(time * 1.1 + tower.id) * 0.028 - Math.sin(Math.pow(u.kick, 0.7) * Math.PI) * 0.04 * (u.kickSide || 1);
      u.body.rotation.z = Math.sin(time * 0.8 + tower.id * 2) * 0.012;
      u.dress.visible = on > 0.02; if (u.dress.visible) { u.dress.position.y = -(1 - ease(on)) * 0.9; u.dress.scale.y = 0.2 + 0.8 * ease(on); }
      return;
    }
    if (u.flames) flicker(u.flames, time);
    if (u.shutters) { // new letters every half second as it relays
      var step = Math.floor(time * 2 + tower.id * 0.37), moved = false;
      for (var i = 0; i < 6; i++) {
        var want = ((step * 2654435761 + i * 40503) >>> 7) % 3 !== 0 ? Math.PI / 2 : 0, d = want - u.turn[i];
        if (Math.abs(d) > 0.002) { u.turn[i] += d * Math.min(1, dt * 14); moved = true; }
      }
      if (moved) poseShutters(u);
      return;
    }
    if (u.dock) { // the next hulk is warped alongside as the dock reloads
      var ready = tower.reload ? 1 - Math.min(1, tower.cooldown / tower.reload) : 1, drop = obj.position.y > 0.01 ? obj.position.y : 0.14, sea = EE.world3d && EE.world3d.env && EE.world3d.env() ? EE.world3d.seaHeight(tower.x, tower.y, time) : 0;
      u.boats.forEach(function (b, i) {
        var r = ease((ready * 1.2 - 0.25 - i * 0.12) / 0.6);
        b.visible = r > 0.02; b.scale.setScalar(0.35 + 0.65 * r);
        b.position.y = -drop + sea + Math.sin(time * 1.9 + i * 2) * 0.006 - (1 - r) * 0.06; b.rotation.x = Math.sin(time * 1.5 + i) * 0.05;
      });
      return;
    }
    if (!u.gun) return;
    if (u.aim === undefined) u.aim = tower.angle;
    u.aim = wrapAngle(u.aim + wrapAngle(tower.angle - u.aim) * Math.min(1, dt * 10));
    u.gun.rotation.y = -u.aim;
    if (u.men.length) { // each man fires, loads, and levels again
      var cycle = Math.max(0.6, (tower.reload || 0.6) * u.men.length);
      u.men.forEach(function (m) {
        var q = m.userData; q.since += dt;
        var loading = q.since > 0.22 && q.since < cycle * 0.72;
        q.aim.visible = !loading; q.load.visible = loading;
        m.position.x = q.x - (q.since < 0.2 ? 0.028 * (1 - q.since / 0.2) : 0);
        m.position.y = loading ? Math.abs(Math.sin(q.since * 9)) * 0.006 : Math.sin(time * 1.6 + q.k * 9) * 0.0015;
        m.rotation.z = q.since < 0.2 ? 0.1 * (1 - q.since / 0.2) : 0;
      });
      return;
    }
    // The gun leaps back, then is run out again; the rammer steps up in between.
    u.since += dt;
    var T = Math.min(1.15, (tower.reload || 1) * 0.72), s = u.since, back = s < 0.055 ? s / 0.055 : 1 - ease((s - 0.13) / (T - 0.13));
    u.kickPart.position.x = -u.recoil * Math.max(0, back); u.kickPart.rotation.z = s < 0.3 ? 0.05 * Math.sin(s / 0.3 * Math.PI) : 0;
    var ram = s < T ? Math.sin(ease((s - 0.16) / (T - 0.16)) * Math.PI) : 0;
    u.rammer.position.x = 0.04 + ram * 0.1 - (s < 0.12 ? 0.02 : 0) + (ram > 0.5 ? Math.sin(s * 22) * 0.018 : 0);
    u.muzzle.updateMatrix();
  }

  // The England Expects signal, on the batteries it quickens: gold light runs
  // out from the signal mast across them, their brass keeps a gleam while it
  // flies, and every flag streams harder.
  function frame(rd, state, dt, time) {
    var S = G.uSignal.value, active = !!(state.signal && state.signal.active > 0), sg = rd.signalFx || (rd.signalFx = { run: 9 });
    if (active && !sg.on) { sg.run = 0; sg.from = rd.signalSpot ? rd.signalSpot.c + 0.5 : rd.map.cols; }
    sg.on = active; sg.run += dt;
    var far = rd.map.cols + 3, f = sg.run / 1.5;
    S.x = (sg.from || 0) - f * far; S.z = f < 1 ? 1 : 0; // from the mast (on the right of the map) out to the far shore
    S.y += ((active ? 1 : 0) - S.y) * Math.min(1, dt * (active ? 2.2 : 3));
    if (!active && S.y < 0.01) S.y = 0;
    G.uGust.value = 1 + 0.6 * S.y;
  }

  // A see-through model for the build preview.
  function ghost(type, heading) {
    var obj = create({ type: type, level: 1, angle: heading || 0, heading: heading || 0, id: 0, cooldown: 0, reload: 1 });
    obj.traverse(function (o) {
      if (!o.material) return;
      o.material = o.material.clone(); o.material.userData = {};
      o.material.transparent = true; o.material.opacity = 0.55; o.material.depthWrite = false;
      o.castShadow = false;
      // overlay3d disposes the ghost's geometry; give it its own copy.
      if (o.geometry && o.geometry.userData.shared) { o.geometry = o.geometry.clone(); o.geometry.userData = {}; }
    });
    obj.userData.facesChannel = type !== "victory";
    return obj;
  }

  var api = { MODELS: MODELS, create: create, update: update, fire: fire, frame: frame, ghost: ghost, syncFireships: syncFireships, fireshipModel: fireshipModel,
    works: { round: round, prism: prism, along: along, stoneWall: stoneWall, lamp: lamp, shotPile: shotPile, barrel: barrel, truckCarriage: truckCarriage, CANNON: CANNON } }; // for exit3d's fort
  (window.EE = window.EE || {}).towers3d = api;
})();
