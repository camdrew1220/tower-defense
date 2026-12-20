// towers3d.js: 3D models for the batteries, HMS Victory and the fireships.
// Everything is built from Three.js geometry in code. Each battery stands on
// a base that grows grander with its level:
//   level 1 a timber field work behind gabions and sandbags,
//   level 2 a stone emplacement with a crenellated parapet,
//   level 3 a tall stone fort with turrets, brass and the Union flag.
// The base faces the channel (tower.heading); the gun on top turns to aim
// (tower.angle) and its barrel kicks back when it fires.
//
// Contract with render3d.js:
//   create(tower) -> THREE.Object3D built at the origin; render3d places it
//     at (tower.x, ground height, tower.y). Rebuilt when tower.level changes.
//   update(obj, tower, dt, time): aim, recoil, shutters, slipway boats.
//   ghost(type, heading) -> a see-through copy for the build preview.
//     userData.facesChannel: turn it to game.channelFacing at the hovered tile.
//   userData.muzzle: an Object3D at the gun's mouth, for muzzle flashes.
//   syncFireships(rd, state, dt, time): models for state.fireships (render3d
//     calls it each frame); a fireship that is gone sinks for a moment.
// Static parts of a model are merged into one mesh per material, so a
// detailed battery costs only a handful of draw calls.
// Angles: a 2D game angle a faces (cos a, 0, sin a): rotation.y = -a.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  var COL = {
    stone: 0x9d968a, stoneDark: 0x7b7469, stoneLight: 0xbdb5a5, mortar: 0x6e685e,
    timber: 0x7a5232, timberDark: 0x4e3320, plank: 0x8f6a45, earth: 0x7c6446, wicker: 0x8c7448,
    sandbag: 0xbfa77c, iron: 0x26272a, brass: 0xc9a040, red: 0xb3201f, white: 0xece7da,
    black: 0x161412, navy: 0x1f2c52, skin: 0xe0b08c, tar: 0x2a2118, canvas: 0xe9dfc4,
    roof: 0x5c3a2a, slate: 0x4a4f57, ochre: 0xd6a23a, hullBlack: 0x1b1714, copper: 0x8a4a2a,
    charred: 0x2b211b, rope: 0x3a2c1c
  };

  // Each battery's own touches, so they read apart at a glance.
  var LOOK = {
    marines:   { trim: COL.red },
    carronade: { trim: COL.black, len: 0.2, bore: 0.07 },
    chainshot: { trim: 0x8a6d3b, len: 0.3, bore: 0.045 },
    longgun:   { trim: COL.navy, len: 0.5, bore: 0.05 },
    fireship:  { trim: 0xd2601a },
    semaphore: { trim: COL.white },
    victory:   { trim: COL.ochre }
  };

  // ---------- shared materials and geometries ----------

  var mats = {};
  function mat(color, opts) {
    var key = color + JSON.stringify(opts || {});
    if (!mats[key]) {
      var o = Object.assign({ color: color, roughness: 0.85, flatShading: true }, opts || {});
      var m = o.basic ? new THREE.MeshBasicMaterial(Object.assign({ color: color }, o.basicOpts || {})) : new THREE.MeshStandardMaterial(omit(o, ["basic", "basicOpts"]));
      m.userData.shared = true;
      mats[key] = m;
    }
    return mats[key];
  }
  function omit(o, keys) { var r = {}; Object.keys(o).forEach(function (k) { if (keys.indexOf(k) < 0) r[k] = o[k]; }); return r; }
  function metal(color) { return mat(color, { metalness: 0.6, roughness: 0.45 }); }
  function flame(color) {
    return mat(color, { basic: true, basicOpts: { transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false } });
  }

  var geos = {};
  function geo(key, make) {
    if (!geos[key]) { geos[key] = make(); geos[key].userData.shared = true; }
    return geos[key];
  }
  var BOX = function () { return geo("box", function () { return new THREE.BoxGeometry(1, 1, 1); }); };
  function cylGeo(top, seg) { // radius 1 at the bottom, `top` at the top, height 1
    return geo("cyl" + top + "_" + seg, function () { return new THREE.CylinderGeometry(top, 1, 1, seg); });
  }
  function sphereGeo(seg) { return geo("sph" + seg, function () { return new THREE.SphereGeometry(1, seg, Math.max(3, seg >> 1)); }); }
  function coneGeo(seg) { return geo("cone" + seg, function () { return new THREE.ConeGeometry(1, 1, seg); }); }
  // A triangular prism (a pitched roof), ridge along x, 1 x 1 x 1.
  function roofGeo() {
    return geo("roof", function () {
      var g = new THREE.CylinderGeometry(0.5, 0.5, 1, 3, 1);
      g.rotateZ(Math.PI / 2); g.rotateX(Math.PI / 2);
      g.scale(1, 1, 1.15);
      g.translate(0, 0.25, 0);
      return g;
    });
  }

  // ---------- merging static parts ----------

  // Collects transformed copies of geometries and merges them per material.
  function Builder() { this.parts = []; }
  var tmpObj = new THREE.Object3D();
  // add(geometry, material, [x, y, z], [sx, sy, sz], [rx, ry, rz])
  Builder.prototype.add = function (g, m, pos, scale, rot) {
    tmpObj.position.set(pos ? pos[0] : 0, pos ? pos[1] : 0, pos ? pos[2] : 0);
    tmpObj.scale.set(scale ? scale[0] : 1, scale ? scale[1] : 1, scale ? scale[2] : 1);
    tmpObj.rotation.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0, rot && rot[3] ? rot[3] : "XYZ");
    tmpObj.updateMatrix();
    return this.addMatrix(g, m, tmpObj.matrix);
  };
  Builder.prototype.addMatrix = function (g, m, matrix) {
    var c = g.index ? g.toNonIndexed() : g.clone();
    c.applyMatrix4(matrix);
    this.parts.push({ g: c, m: m });
    return this;
  };
  Builder.prototype.box = function (m, x, y, z, w, h, d, ry, rx, rz) {
    return this.add(BOX(), m, [x, y, z], [w, h, d], [rx || 0, ry || 0, rz || 0]);
  };
  // Upright cylinder standing on y (bottom), radius r (top radius r * top).
  Builder.prototype.cyl = function (m, x, y, z, r, h, seg, top) {
    return this.add(cylGeo(top === undefined ? 1 : top, seg || 8), m, [x, y + h / 2, z], [r, h, r]);
  };
  // Builds one mesh per material (shadows on), in a group.
  Builder.prototype.build = function (shadows) {
    var byMat = {}, order = [];
    this.parts.forEach(function (p) {
      if (!byMat[p.m.uuid]) { byMat[p.m.uuid] = { m: p.m, list: [] }; order.push(p.m.uuid); }
      byMat[p.m.uuid].list.push(p.g);
    });
    var group = new THREE.Group();
    order.forEach(function (id) {
      var e = byMat[id];
      var mesh = new THREE.Mesh(mergeGeos(e.list), e.m);
      mesh.castShadow = shadows !== false; mesh.receiveShadow = shadows !== false;
      group.add(mesh);
    });
    this.parts = [];
    return group;
  };

  function mergeGeos(list) {
    var n = 0;
    list.forEach(function (g) { n += g.attributes.position.count; });
    var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    var o = 0;
    list.forEach(function (g) {
      var c = g.attributes.position.count;
      pos.set(g.attributes.position.array.subarray(0, c * 3), o * 3);
      if (g.attributes.normal) nor.set(g.attributes.normal.array.subarray(0, c * 3), o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array.subarray(0, c * 2), o * 2);
      o += c;
      g.dispose();
    });
    var out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere();
    return out;
  }

  // ---------- flags (procedural canvas textures) ----------

  var flagTex = {};
  function flagTexture(kind) {
    if (flagTex[kind]) return flagTex[kind];
    var c = document.createElement("canvas");
    c.width = 96; c.height = 48;
    var g = c.getContext("2d");
    function union(w, h) {
      g.fillStyle = "#1f3a7a"; g.fillRect(0, 0, w, h);
      g.lineCap = "butt";
      g.strokeStyle = "#ffffff"; g.lineWidth = h * 0.2;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
      g.strokeStyle = "#c8102e"; g.lineWidth = h * 0.07;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
      g.fillStyle = "#ffffff"; g.fillRect(w * 0.42, 0, w * 0.16, h); g.fillRect(0, h * 0.34, w, h * 0.32);
      g.fillStyle = "#c8102e"; g.fillRect(w * 0.45, 0, w * 0.1, h); g.fillRect(0, h * 0.4, w, h * 0.2);
    }
    if (kind === "union") union(96, 48);
    else if (kind === "ensign") { // white ensign: St George's cross, union in the canton
      g.fillStyle = "#f4f1e8"; g.fillRect(0, 0, 96, 48);
      g.fillStyle = "#c8102e"; g.fillRect(58, 0, 10, 48); g.fillRect(0, 19, 96, 10);
      union(44, 22);
    } else if (kind === "red") { g.fillStyle = "#c8102e"; g.fillRect(0, 0, 96, 48); }
    var t = new THREE.CanvasTexture(c);
    t.userData.shared = true;
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    flagTex[kind] = t;
    return t;
  }
  function flagMat(kind) {
    var key = "flag_" + kind;
    if (!mats[key]) {
      mats[key] = new THREE.MeshStandardMaterial({ map: flagTexture(kind), side: THREE.DoubleSide, roughness: 0.9 });
      mats[key].userData.shared = true;
    }
    return mats[key];
  }
  // A flag on a pole: returns the cloth mesh (it flutters in update).
  function flagOn(group, B, kind, x, y, z, poleH, w) {
    B.cyl(mat(COL.timberDark), x, y, z, 0.012, poleH, 5, 0.7);
    B.add(sphereGeo(6), metal(COL.brass), [x, y + poleH, z], [0.018, 0.018, 0.018]);
    var cloth = new THREE.Mesh(geo("flagcloth" + w, function () {
      var g = new THREE.PlaneGeometry(w, w * 0.5, 6, 1);
      g.translate(w / 2, 0, 0);
      return g;
    }), flagMat(kind));
    cloth.position.set(x + 0.012, y + poleH - w * 0.27, z);
    cloth.castShadow = true;
    group.add(cloth);
    return cloth;
  }

  // ---------- bases (one per level) ----------

  // Adds the base for a level to B (built facing +x). Returns the height of
  // the gun deck. r: footprint radius.
  function base(B, level, opts) {
    opts = opts || {};
    var r = opts.r || 0.42;
    if (level <= 1) {
      // Field work: a plank deck ringed by wicker gabions and sandbags.
      B.cyl(mat(COL.earth), 0, 0, 0, r + 0.02, 0.03, 10);
      B.cyl(mat(COL.plank), 0, 0.03, 0, r - 0.04, 0.03, 8);
      var n = 11;
      for (var i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2 + 0.3;
        if (opts.open && Math.cos(a) > 0.82) continue; // gap toward the channel
        B.cyl(mat(COL.wicker), Math.cos(a) * (r - 0.02), 0.03, Math.sin(a) * (r - 0.02), 0.055, 0.1, 7);
        B.cyl(mat(COL.earth), Math.cos(a) * (r - 0.02), 0.13, Math.sin(a) * (r - 0.02), 0.045, 0.01, 7);
        if (i % 2) B.box(mat(COL.sandbag), Math.cos(a + 0.28) * (r - 0.06), 0.07, Math.sin(a + 0.28) * (r - 0.06), 0.09, 0.05, 0.06, -a - 0.28);
      }
      return 0.06;
    }
    if (level === 2) {
      // Stone emplacement: dressed stone drum, timber deck, merlons.
      B.cyl(mat(COL.stoneDark), 0, 0, 0, r + 0.04, 0.04, 8);
      B.cyl(mat(COL.stone), 0, 0.04, 0, r, 0.12, 8, 0.97);
      B.cyl(mat(COL.mortar), 0, 0.16, 0, r + 0.005, 0.012, 8);
      B.cyl(mat(COL.plank), 0, 0.16, 0, r - 0.06, 0.02, 8);
      parapet(B, r - 0.02, 0.17, 16, 0.06, 0.1, COL.stoneLight, opts.open);
      return 0.18;
    }
    // Level 3 fort: plinth, tall drum, corbelled ring, turrets, brass and a flag.
    B.cyl(mat(COL.stoneDark), 0, 0, 0, r + 0.07, 0.06, 8);
    B.cyl(mat(COL.stone), 0, 0.06, 0, r + 0.02, 0.2, 8, 0.95);
    B.cyl(mat(COL.stoneLight), 0, 0.26, 0, r + 0.05, 0.035, 8);
    B.cyl(metal(COL.brass), 0, 0.235, 0, r + 0.025, 0.012, 8);
    B.cyl(mat(COL.plank), 0, 0.295, 0, r - 0.04, 0.02, 8);
    parapet(B, r + 0.02, 0.295, 16, 0.07, 0.12, COL.stoneLight, opts.open);
    for (var k = 0; k < 4; k++) {
      var ta = Math.PI / 4 + k * Math.PI / 2;
      var tx = Math.cos(ta) * (r + 0.04), tz = Math.sin(ta) * (r + 0.04);
      B.cyl(mat(COL.stone), tx, 0, tz, 0.08, 0.42, 8, 0.92);
      B.cyl(mat(COL.stoneLight), tx, 0.42, tz, 0.09, 0.03, 8);
      for (var m = 0; m < 4; m++) {
        var ma = m * Math.PI / 2 + ta;
        B.box(mat(COL.stoneLight), tx + Math.cos(ma) * 0.06, 0.47, tz + Math.sin(ma) * 0.06, 0.04, 0.05, 0.04, -ma);
      }
    }
    return 0.31;
  }

  // A ring of parapet blocks, alternately tall (merlons) and low (crenels).
  function parapet(B, r, y, n, low, high, color, open) {
    for (var i = 0; i < n; i++) {
      var a = (i + 0.5) / n * Math.PI * 2;
      if (open && Math.cos(a) > 0.9) continue;
      var h = i % 2 ? high : low;
      B.box(mat(color), Math.cos(a) * r, y + h / 2, Math.sin(a) * r, 0.06, h, 2 * Math.PI * r / n * 0.98, -a);
    }
  }

  // ---------- guns ----------

  // A cannon barrel turned on a lathe: cascabel, reinforces and a muzzle swell.
  // Built along +x with the trunnions at the origin. len and bore in tiles.
  function barrelGeo(len, bore, stubby) {
    return geo("barrel" + len + "_" + bore + (stubby ? "s" : ""), function () {
      var b = bore, P = stubby ?
        [[0, -0.1], [0.35, -0.09], [0.3, -0.05], [0.95, -0.02], [1.0, 0.1], [1.0, 0.45], [0.9, 0.5], [0.85, 0.78], [1.05, 0.86], [1.05, 1.0], [0.6, 1.0], [0.6, 0.92]] :
        [[0, -0.06], [0.4, -0.05], [0.32, -0.02], [0.95, 0], [1.0, 0.04], [1.0, 0.28], [0.9, 0.3], [0.86, 0.56], [0.78, 0.58], [0.72, 0.88], [0.86, 0.93], [0.86, 1.0], [0.5, 1.0], [0.5, 0.94]];
      var pts = P.map(function (p) { return new THREE.Vector2(p[0] * b, p[1] * len); });
      var g = new THREE.LatheGeometry(pts, 10);
      g.rotateZ(-Math.PI / 2);        // axis +y -> +x
      g.translate(-len * 0.32, 0, 0); // trunnions about a third along
      return g;
    });
  }

  // Wooden truck carriage with four wheels (built along +x).
  function truckCarriage(B, len, width, h, wheelR) {
    var wood = mat(COL.timber), dark = mat(COL.timberDark);
    [-1, 1].forEach(function (s) {
      B.box(wood, -0.02, h * 0.55, s * width / 2, len, h * 0.5, 0.03);
      B.box(wood, -len * 0.25, h * 0.85, s * width / 2, len * 0.45, h * 0.3, 0.03);
      [-1, 1].forEach(function (e) {
        B.add(cylGeo(1, 10), dark, [e * len * 0.32, wheelR, s * (width / 2 + 0.02)], [wheelR, 0.03, wheelR], [Math.PI / 2, 0, 0]);
      });
    });
    B.box(dark, 0, wheelR, 0, 0.03, 0.025, width + 0.06);
    B.box(dark, len * 0.32, wheelR, 0, 0.03, 0.025, width + 0.06);
    B.box(wood, -len * 0.5, h * 0.4, 0, 0.03, h * 0.4, width);
  }

  // Carronade slide: a wedge bed on a pivoting slide.
  function slideCarriage(B, len, width) {
    B.box(mat(COL.timberDark), 0, 0.025, 0, len, 0.05, width * 0.8);
    B.box(mat(COL.timber), -0.02, 0.07, 0, len * 0.8, 0.04, width * 0.6);
    B.box(mat(COL.timber), 0.03, 0.1, 0, len * 0.4, 0.05, width * 0.45);
    B.cyl(metal(COL.iron), len * 0.4, 0, 0, 0.02, 0.06, 6);
  }

  // Garrison carriage for the long gun: deeper, with iron-bound wheels.
  function garrisonCarriage(B, len, width) {
    truckCarriage(B, len, width, 0.12, 0.05);
    [-1, 1].forEach(function (s) {
      [-1, 1].forEach(function (e) {
        B.add(cylGeo(1, 10), metal(COL.iron), [e * len * 0.32, 0.05, s * (width / 2 + 0.036)], [0.052, 0.006, 0.052], [Math.PI / 2, 0, 0]);
      });
    });
  }

  function roundShotPile(B, x, z, n, r) {
    var m = metal(COL.iron), k = 0;
    for (var row = 0; row < 3 && k < n; row++) {
      for (var i = 0; i < 3 - row && k < n; i++, k++) {
        B.add(sphereGeo(6), m, [x + (i - (2 - row) / 2) * r * 2, r + row * r * 1.6, z], [r, r, r]);
      }
    }
  }

  // Two balls joined by a chain bar, lying on the deck.
  function chainShot(B, x, y, z, a) {
    var m = metal(COL.iron), d = 0.045;
    B.add(sphereGeo(6), m, [x + Math.cos(a) * d, y, z + Math.sin(a) * d], [0.022, 0.022, 0.022]);
    B.add(sphereGeo(6), m, [x - Math.cos(a) * d, y, z - Math.sin(a) * d], [0.022, 0.022, 0.022]);
    B.box(m, x, y, z, d * 2, 0.008, 0.008, -a);
  }

  // A gun group: merged carriage plus one or more barrels that recoil.
  function gunGroup(buildCarriage, barrels) {
    var gun = new THREE.Group();
    var B = new Builder();
    buildCarriage(B);
    gun.add(B.build());
    var list = barrels.map(function (b) {
      var mesh = new THREE.Mesh(b.geo, b.mat);
      mesh.position.set(b.x || 0, b.y, b.z || 0);
      mesh.rotation.z = b.elev || 0.06;
      mesh.castShadow = true;
      mesh.userData.restX = b.x || 0;
      gun.add(mesh);
      return mesh;
    });
    gun.userData.barrels = list;
    // Where muzzle flashes start (effects3d reads userData.muzzle).
    var muzzle = new THREE.Object3D();
    muzzle.position.x = barrels[0].mouth || 0.2;
    list[0].add(muzzle);
    gun.userData.muzzle = muzzle;
    return gun;
  }

  // ---------- the batteries ----------

  // Every land battery: the base turns to face the channel, the gun to aim.
  function landBattery(tower, buildTop) {
    var level = tower.level || 1;
    var root = new THREE.Group();
    var baseGroup = new THREE.Group();
    baseGroup.rotation.y = -(tower.heading || 0);
    root.add(baseGroup);
    var B = new Builder();
    var top = base(B, level, { open: false });
    var extra = buildTop(B, top, level, baseGroup, root) || {};
    baseGroup.add(B.build());
    if (level === 3 && !extra.noFlag) {
      var FB = new Builder();
      root.userData.flag = flagOn(baseGroup, FB, "union", -0.36, top, -0.36, 0.55, 0.22);
      baseGroup.add(FB.build());
    }
    if (extra.gun) {
      extra.gun.position.y = top;
      root.add(extra.gun);
      root.userData.gun = extra.gun;
      root.userData.barrels = extra.gun.userData.barrels;
      root.userData.barrel = root.userData.barrels && root.userData.barrels[0];
      root.userData.muzzle = extra.gun.userData.muzzle;
    }
    return root;
  }

  function marines(tower) {
    return landBattery(tower, function (B, top, level, baseGroup) {
      // A low breastwork of sandbags at the front, and a powder keg behind.
      if (level === 1) {
        for (var i = -2; i <= 2; i++) B.box(mat(COL.sandbag), 0.2, top + 0.03, i * 0.075, 0.07, 0.06, 0.075, 0.1 * i);
      }
      B.cyl(mat(COL.timber), -0.22, top, 0.2, 0.04, 0.07, 8, 0.85);
      B.cyl(metal(COL.iron), -0.22, top + 0.03, 0.2, 0.042, 0.008, 8);
      if (level >= 2) { // a red sentry box at the back
        B.box(mat(COL.red), -0.26, top + 0.11, -0.2, 0.1, 0.22, 0.1);
        B.add(roofGeo(), mat(COL.roof), [-0.26, top + 0.22, -0.2], [0.12, 0.08, 0.1]);
        B.box(mat(COL.black), -0.205, top + 0.09, -0.2, 0.005, 0.15, 0.06);
      }
      // The squad: more men each level, in a line abreast that turns to aim.
      var n = level + 1;
      var gun = new THREE.Group();
      var MB = new Builder(), KB = new Builder();
      for (var k = 0; k < n; k++) {
        var z = (k - (n - 1) / 2) * 0.12, x = (k % 2) * -0.06;
        marine(MB, x, 0, z, level === 3 && k === 0);
        // Musket at the shoulder, levelled at the enemy.
        KB.box(mat(COL.timberDark), x + 0.09, 0.2, z + 0.025, 0.16, 0.014, 0.014);
        KB.box(metal(COL.iron), x + 0.2, 0.203, z + 0.025, 0.08, 0.008, 0.008);
        KB.box(metal(0xd8d8d8), x + 0.25, 0.205, z + 0.025, 0.04, 0.004, 0.004);
      }
      gun.add(MB.build());
      var muskets = KB.build();
      muskets.userData.restX = 0;
      gun.add(muskets);
      gun.userData.barrels = [muskets];
      var muzzle = new THREE.Object3D();
      muzzle.position.set(0.27, 0.205, 0);
      muskets.add(muzzle);
      gun.userData.muzzle = muzzle;
      gun.userData.recoil = 0.025;
      return { gun: gun };
    });
  }

  // One Royal Marine: white breeches, red coat with white cross-belts, black hat.
  function marine(B, x, y, z, officer) {
    var red = mat(COL.red), white = mat(COL.white), black = mat(COL.black);
    B.box(white, x, y + 0.045, z - 0.018, 0.04, 0.09, 0.028);
    B.box(white, x, y + 0.045, z + 0.018, 0.04, 0.09, 0.028);
    B.box(black, x + 0.005, y + 0.006, z, 0.05, 0.012, 0.075);
    B.box(red, x, y + 0.135, z, 0.055, 0.1, 0.08);
    B.box(red, x - 0.008, y + 0.085, z, 0.06, 0.03, 0.084); // coat tails
    B.box(white, x + 0.002, y + 0.135, z, 0.057, 0.012, 0.082, 0, 0.7);
    B.box(white, x + 0.002, y + 0.135, z, 0.057, 0.012, 0.082, 0, -0.7);
    B.box(red, x + 0.05, y + 0.17, z + 0.045, 0.1, 0.022, 0.022); // arm along the musket
    B.add(sphereGeo(7), mat(COL.skin), [x, y + 0.21, z], [0.026, 0.028, 0.026]);
    if (officer) {
      B.add(roofGeo(), black, [x, y + 0.235, z], [0.07, 0.04, 0.035], [0, Math.PI / 2, 0]);
      B.box(metal(COL.brass), x, y + 0.165, z - 0.045, 0.03, 0.03, 0.01);
    } else {
      B.cyl(black, x, y + 0.228, z, 0.025, 0.035, 8, 0.85);
      B.cyl(black, x, y + 0.226, z, 0.036, 0.006, 8);
    }
  }

  function carronade(tower) {
    var k = LOOK.carronade;
    return landBattery(tower, function (B, top, level) {
      roundShotPile(B, -0.24, -0.2, level + 2, 0.03);
      B.cyl(mat(COL.timber), -0.24, top, 0.22, 0.045, 0.08, 8, 0.85);
      if (level >= 2) B.cyl(mat(COL.timber), -0.15, top, 0.27, 0.04, 0.07, 8, 0.85);
      var bore = k.bore * (level === 3 ? 1.1 : level === 2 ? 1.05 : 1);
      var two = level === 3;
      var zs = two ? [-0.11, 0.11] : [0];
      var gun = gunGroup(function (CB) {
        zs.forEach(function (z) {
          CB.box(mat(COL.timberDark), 0, 0.025, z, 0.34, 0.05, 0.13);
          CB.box(mat(COL.timber), -0.02, 0.07, z, 0.26, 0.04, 0.1);
          CB.box(mat(COL.timber), 0.03, 0.1, z, 0.13, 0.05, 0.075);
        });
        CB.cyl(metal(COL.iron), 0.14, 0, 0, 0.025, 0.06, 6);
      }, zs.map(function (z) {
        return { geo: barrelGeo(k.len, bore, true), mat: metal(level === 3 ? 0x2d2b28 : COL.iron), y: 0.15, z: z, elev: 0.03, mouth: k.len * 0.68 };
      }));
      gun.userData.recoil = 0.07;
      return { gun: gun };
    });
  }

  function chainshotBattery(tower) {
    var k = LOOK.chainshot;
    return landBattery(tower, function (B, top, level) {
      for (var i = 0; i < level + 1; i++) chainShot(B, -0.24 + i * 0.05, top + 0.025, 0.22 - i * 0.03, 0.6 + i);
      // A coil of rope and a mast-like post wrapped with chain.
      B.cyl(mat(COL.rope), -0.22, top, -0.22, 0.06, 0.03, 10);
      B.cyl(mat(COL.rope), -0.22, top + 0.03, -0.22, 0.05, 0.025, 10);
      if (level >= 2) {
        B.cyl(mat(COL.timberDark), -0.28, top, 0.0, 0.02, 0.28, 6);
        for (var c = 0; c < 4; c++) B.cyl(metal(COL.iron), -0.28, top + 0.08 + c * 0.04, 0, 0.026, 0.012, 6);
      }
      var two = level === 3;
      var zs = two ? [-0.06, 0.06] : [0];
      var gun = gunGroup(function (CB) { truckCarriage(CB, 0.26, two ? 0.24 : 0.13, 0.1, 0.04); }, zs.map(function (z) {
        return { geo: barrelGeo(k.len, k.bore), mat: metal(COL.iron), y: 0.12, z: z, mouth: k.len * 0.68 };
      }));
      gun.userData.recoil = 0.06;
      return { gun: gun };
    });
  }

  function longgun(tower) {
    var k = LOOK.longgun;
    return landBattery(tower, function (B, top, level) {
      roundShotPile(B, -0.25, 0.2, 3 + level, 0.028);
      // Powder store: a little stone hut with a slate roof.
      B.box(mat(level >= 2 ? COL.stone : COL.timber), -0.25, top + 0.07, -0.2, 0.14, 0.14, 0.12);
      B.add(roofGeo(), mat(COL.slate), [-0.25, top + 0.14, -0.2], [0.16, 0.07, 0.14]);
      B.box(mat(COL.timberDark), -0.178, top + 0.05, -0.2, 0.005, 0.09, 0.05);
      var len = k.len * (level === 3 ? 1.12 : level === 2 ? 1.06 : 1);
      var gun = gunGroup(function (CB) {
        garrisonCarriage(CB, 0.32, 0.15);
        if (level === 3) CB.box(metal(COL.brass), -0.02, 0.135, 0, 0.06, 0.012, 0.17);
      }, [{ geo: barrelGeo(len, k.bore), mat: level === 3 ? metal(0x5a4a2a) : metal(COL.iron), y: 0.14, mouth: len * 0.68 }]);
      // A brass muzzle ring and reinforce at level 3.
      if (level === 3) {
        var ring = new THREE.Mesh(geo("lgring", function () {
          var g = new THREE.CylinderGeometry(k.bore * 0.9, k.bore * 0.9, 0.03, 10); g.rotateZ(Math.PI / 2); return g;
        }), metal(COL.brass));
        ring.position.set(len * 0.62, 0, 0);
        gun.userData.barrels[0].add(ring);
      }
      gun.userData.recoil = 0.09;
      return { gun: gun };
    });
  }

  // ---------- Fireship dock ----------

  // A small fireship: tarred hull, one mast, a scorched sail. Built along +x.
  function fireshipHull(B, s, burning) {
    var hull = mat(burning ? COL.charred : COL.tar);
    B.box(hull, -0.02 * s, 0.03 * s, 0, 0.3 * s, 0.07 * s, 0.11 * s);
    B.add(coneGeo(4), hull, [0.16 * s, 0.03 * s, 0], [0.055 * s, 0.1 * s, 0.07 * s], [0, 0, -Math.PI / 2, "ZXY"]);
    B.box(mat(COL.plank), -0.02 * s, 0.068 * s, 0, 0.28 * s, 0.006 * s, 0.09 * s);
    B.cyl(mat(COL.timberDark), 0.02 * s, 0.06 * s, 0, 0.008 * s, 0.32 * s, 5, 0.6);
    B.box(mat(COL.timberDark), 0.02 * s, 0.32 * s, 0, 0.008 * s, 0.008 * s, 0.2 * s);
    if (!burning) B.box(mat(COL.canvas), 0.025 * s, 0.21 * s, 0, 0.005 * s, 0.2 * s, 0.18 * s);
    // Barrels of pitch and brushwood heaped on deck.
    for (var i = 0; i < 3; i++) B.cyl(mat(0x5a3a1c), (-0.1 + i * 0.05) * s, 0.07 * s, (i % 2 ? 0.02 : -0.02) * s, 0.018 * s, 0.035 * s, 6);
  }

  function dock(tower) {
    var level = tower.level || 1;
    var root = new THREE.Group();
    var g = new THREE.Group();
    g.rotation.y = -(tower.heading || 0); // +x faces the channel
    root.add(g);
    var B = new Builder();
    var stone = level >= 2;
    // Quay: timber at level 1, a dressed stone quay later.
    B.box(mat(stone ? COL.stone : COL.plank), -0.08, 0.03, 0, 0.74, 0.06, 0.84);
    if (stone) {
      B.box(mat(COL.stoneLight), 0.29, 0.065, 0, 0.06, 0.03, 0.86);
      B.box(mat(COL.stoneDark), -0.08, 0.005, 0, 0.78, 0.01, 0.88);
    } else {
      for (var p = 0; p < 5; p++) B.cyl(mat(COL.timberDark), 0.27, -0.2, -0.38 + p * 0.19, 0.025, 0.3, 6);
    }
    // Slipways run from the quay edge down over the water's edge.
    var slips = level === 3 ? [-0.19, 0.19] : [0];
    var SLOPE = -0.5, sx0 = 0.3;
    slips.forEach(function (z) {
      for (var i = 0; i < 6; i++) {
        var x = sx0 + i * 0.075;
        B.box(mat(COL.timberDark), x, 0.03 - (x - sx0) * 0.55, z, 0.055, 0.02, 0.2, 0, 0, SLOPE);
      }
      [-0.085, 0.085].forEach(function (o) {
        B.box(mat(COL.timber), sx0 + 0.2, 0.05 - 0.2 * 0.55, z + o, 0.5, 0.025, 0.025, 0, 0, SLOPE);
        B.cyl(mat(COL.timberDark), sx0 + 0.36, -0.4, z + o, 0.018, 0.3, 6);
      });
    });
    // Shed for pitch and brushwood at the back, roof tarred black.
    B.box(mat(COL.timber), -0.33, 0.06 + 0.1, 0, 0.18, 0.2, 0.38);
    B.add(roofGeo(), mat(COL.tar), [-0.33, 0.26, 0], [0.42, 0.12, 0.22], [0, Math.PI / 2, 0]);
    B.box(mat(COL.black), -0.235, 0.13, 0, 0.005, 0.12, 0.09);
    // Tar barrels, more each level.
    for (var b = 0; b < 2 + level * 2; b++) {
      var bx = -0.2 + (b % 3) * 0.07, bz = (b < 3 ? -0.34 : 0.34) + (b % 2) * 0.02 * (b < 3 ? 1 : -1);
      B.cyl(mat(0x4a2f17), bx, 0.06, bz, 0.03, 0.065, 7, 0.9);
      B.cyl(metal(COL.iron), bx, 0.09, bz, 0.032, 0.006, 7);
    }
    if (level >= 2) {
      // A timber crane for hoisting powder aboard.
      B.cyl(mat(COL.timberDark), 0.12, 0.06, -0.33, 0.025, 0.42, 6);
      B.box(mat(COL.timberDark), 0.2, 0.46, -0.27, 0.22, 0.02, 0.02, -0.6);
      B.box(mat(COL.rope), 0.29, 0.36, -0.21, 0.004, 0.2, 0.004);
      B.box(mat(COL.timber), 0.29, 0.25, -0.21, 0.05, 0.04, 0.05);
    }
    if (level === 3) {
      // An iron brazier that keeps the slow-match lit.
      B.cyl(metal(COL.iron), -0.1, 0.06, -0.34, 0.035, 0.12, 6, 1.3);
      var FB = new Builder();
      root.userData.flag = flagOn(g, FB, "red", -0.42, 0.06, 0.38, 0.5, 0.18);
      g.add(FB.build());
    }
    g.add(B.build());
    if (level === 3) {
      var fire = new THREE.Mesh(coneGeo(6), flame(0xff9a2a));
      fire.position.set(-0.1, 0.24, -0.34); fire.scale.set(0.04, 0.09, 0.04);
      g.add(fire);
      root.userData.flames = [fire];
    }
    // The fireships being readied on the slips (shown as the dock reloads).
    root.userData.boats = slips.map(function (z) {
      var HB = new Builder();
      fireshipHull(HB, 1.2, false);
      var boat = HB.build();
      boat.position.set(0.5, -0.04, z);
      boat.rotation.z = SLOPE;
      g.add(boat);
      return boat;
    });
    root.userData.dock = true;
    return root;
  }

  // ---------- Semaphore station ----------

  // An Admiralty shutter telegraph: a hut with a tall frame of six shutters
  // that flick open and shut while it relays signals.
  function semaphore(tower) {
    var level = tower.level || 1;
    var root = new THREE.Group();
    var g = new THREE.Group();
    g.rotation.y = -(tower.heading || 0);
    root.add(g);
    var B = new Builder();
    var top = base(B, level, {});
    var hutMat = mat(level === 1 ? COL.timber : COL.white);
    var hy = top;
    if (level === 3) {
      // A round stone signal tower with a gallery.
      B.cyl(mat(COL.stone), 0, top, 0, 0.2, 0.36, 10, 0.92);
      B.cyl(mat(COL.stoneLight), 0, top + 0.36, 0, 0.23, 0.03, 10);
      for (var i = 0; i < 10; i++) {
        var a = i / 10 * Math.PI * 2;
        B.box(mat(COL.stoneLight), Math.cos(a) * 0.21, top + 0.41, Math.sin(a) * 0.21, 0.04, 0.05, 0.05, -a);
      }
      for (var w = 0; w < 3; w++) B.box(mat(COL.black), Math.cos(w * 2.1) * 0.19, top + 0.2, Math.sin(w * 2.1) * 0.19, 0.03, 0.06, 0.035, -w * 2.1);
      hy = top + 0.39;
    } else {
      B.box(hutMat, -0.04, top + 0.12, 0, 0.36, 0.24, 0.26);
      B.add(roofGeo(), mat(level === 1 ? COL.roof : COL.slate), [-0.04, top + 0.24, 0], [0.4, 0.12, 0.3]);
      B.box(mat(COL.black), 0.141, top + 0.1, 0.06, 0.005, 0.07, 0.05);
      B.box(mat(COL.timberDark), 0.141, top + 0.08, -0.06, 0.005, 0.12, 0.06);
      B.box(mat(COL.stoneDark), -0.12, top + 0.3, 0.08, 0.05, 0.12, 0.05); // chimney
      hy = top + 0.3;
    }
    // The frame: two posts, cross-bars, and six shutter boards in 2 x 3.
    var H = level === 1 ? 0.78 : level === 2 ? 0.95 : 0.9;
    var fx = level === 3 ? 0 : 0.02, sp = 0.13;
    var post = mat(level === 3 ? COL.timberDark : COL.timberDark);
    [-1, 1].forEach(function (s) { B.box(post, fx, hy + H / 2, s * sp, 0.03, H, 0.03); });
    B.box(post, fx, hy + H - 0.01, 0, 0.03, 0.03, sp * 2 + 0.05);
    B.box(post, fx, hy + H * 0.36, 0, 0.025, 0.025, sp * 2);
    B.box(post, fx, hy + H * 0.62, 0, 0.025, 0.025, sp * 2);
    // Stays to steady the frame.
    [-1, 1].forEach(function (s) { B.box(mat(COL.rope), fx - 0.12, hy + H * 0.5, s * 0.2, 0.004, H * 1.05, 0.004, 0, 0, 0.28); });
    if (level >= 2) B.add(sphereGeo(8), metal(COL.brass), [fx, hy + H + 0.03, 0], [0.03, 0.03, 0.03]);
    g.add(B.build());
    // Shutters: each turns on a horizontal axle across the frame.
    var shutters = [];
    var rows = 3, sh = (H * 0.62 - 0.06) / rows, top0 = hy + H - 0.05;
    var smat = mat(COL.black), face = mat(COL.white);
    for (var r = 0; r < rows; r++) {
      [-1, 1].forEach(function (s) {
        var sg = new THREE.Group();
        sg.position.set(fx, top0 - (r + 0.5) * sh, s * sp / 2);
        var SB = new Builder();
        SB.box(smat, 0, 0, 0, 0.012, sh * 0.82, sp * 0.82);
        SB.box(face, 0.007, 0, 0, 0.002, sh * 0.6, sp * 0.6);
        sg.add(SB.build());
        g.add(sg);
        shutters.push(sg);
      });
    }
    root.userData.shutters = shutters;
    if (level >= 2) {
      var FB = new Builder();
      root.userData.flag = flagOn(g, FB, "union", fx, hy + H + 0.03, 0, 0.25, 0.16);
      g.add(FB.build());
    }
    return root;
  }

  // ---------- HMS Victory ----------

  // Half-width of her hull at position u along it (-1 stern .. 1 bow) and
  // height v (0 keel .. 1 rail), as a share of the beam.
  function hullHalf(u, v) {
    var w = 1;
    if (u > 0.25) w = Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.25) / 0.78, 2)));
    if (u < -0.7) w = 0.82 + 0.18 * (1 + u) / 0.3;
    var tumble = v > 0.55 ? 1 - (v - 0.55) * 0.35 : 1;
    var keel = v < 0.35 ? 0.45 + 0.55 * v / 0.35 : 1;
    return Math.max(0.03, w * tumble * keel);
  }

  function victoryHull(len, beam, height) {
    var g = new THREE.BoxGeometry(len, height, beam, 14, 12, 2).toNonIndexed();
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var u = x / (len / 2), v = (y + height / 2) / height;
      var half = hullHalf(u, v);
      z = Math.sign(z) * half * beam / 2;
      // Sheer: the rail rises toward bow and stern; the stern castle stands tall.
      if (v > 0.9) y += 0.02 * u * u + (u < -0.55 ? 0.06 : 0);
      pos.setXYZ(i, x, y, z);
    }
    // Colour each triangle: copper below the waterline, black, and three
    // ochre bands along the gun decks (the "Nelson chequer").
    var colors = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (var t = 0; t < pos.count; t += 3) {
      var cy = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3;
      var vv = (cy + height / 2) / height;
      var band = (vv > 0.36 && vv < 0.45) || (vv > 0.53 && vv < 0.62) || (vv > 0.7 && vv < 0.79);
      c.setHex(vv < 0.28 ? COL.copper : band ? COL.ochre : COL.hullBlack);
      for (var k = 0; k < 3; k++) { colors[(t + k) * 3] = c.r; colors[(t + k) * 3 + 1] = c.g; colors[(t + k) * 3 + 2] = c.b; }
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }

  // A square sail bellied forward (+x), w across (z) and h tall.
  function sailGeo(w, h, belly) {
    var g = new THREE.PlaneGeometry(w, h, 4, 3);
    g.rotateY(Math.PI / 2);
    var p = g.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var zz = p.getZ(i) / (w / 2), yy = p.getY(i) / (h / 2);
      p.setX(i, belly * (1 - zz * zz) * (1 - 0.4 * yy * yy) * (0.6 + 0.4 * (1 - yy) / 2));
    }
    g.computeVertexNormals();
    return g;
  }

  function victory(tower) {
    var level = tower.level || 1;
    var g = new THREE.Group();
    var body = new THREE.Group();
    g.add(body);
    var len = 1.5, beam = 0.42, height = 0.34;
    var hull = new THREE.Mesh(victoryHull(len, beam, height), mat(0xffffff, { vertexColors: true }));
    hull.position.y = 0.02;
    hull.castShadow = true; hull.receiveShadow = true;
    body.add(hull);
    var B = new Builder();
    var y0 = 0.02 - height / 2;
    // Gun ports: three decks a side on the ochre bands, lids open.
    [[0.405, 13], [0.575, 14], [0.745, 13]].forEach(function (deck) {
      for (var i = 0; i < deck[1]; i++) {
        var u = -0.62 + i * (1.18 / (deck[1] - 1));
        var x = u * len / 2, y = y0 + deck[0] * height;
        var half = hullHalf(u, deck[0]) * beam / 2;
        [-1, 1].forEach(function (s) {
          B.box(mat(COL.black), x, y, s * (half + 0.002), 0.035, 0.03, 0.006);
          B.box(metal(COL.iron), x, y, s * (half + 0.012), 0.012, 0.012, 0.03);
        });
      }
    });
    // Deck, bowsprit, stern gallery and figurehead.
    B.box(mat(COL.plank), -0.02, 0.19, 0, len * 0.9, 0.01, beam * 0.72);
    B.add(cylGeo(0.5, 6), mat(COL.timberDark), [len / 2 + 0.17, 0.16, 0], [0.018, 0.46, 0.018], [0, 0, -1.25]);
    B.box(mat(COL.ochre), -len / 2 + 0.01, 0.17, 0, 0.03, 0.14, beam * 0.75);
    B.box(mat(0x9ab8c8, { metalness: 0.3 }), -len / 2 - 0.005, 0.18, 0, 0.012, 0.03, beam * 0.6);
    B.add(sphereGeo(6), mat(COL.ochre), [len / 2 + 0.02, 0.1, 0], [0.04, 0.05, 0.03]);
    // Masts with tops and yards; sails added below.
    var masts = [{ u: 0.4, h: 1.25 }, { u: 0.0, h: 1.42 }, { u: -0.42, h: 1.0 }];
    var lines = [];
    var deckY = 0.19;
    masts.forEach(function (m, mi) {
      var x = m.u * len / 2;
      B.cyl(mat(COL.timberDark), x, deckY, 0, 0.022, m.h * 0.55, 6, 0.8);
      B.cyl(mat(COL.timberDark), x, deckY + m.h * 0.53, 0, 0.015, m.h * 0.47, 6, 0.6);
      B.box(mat(COL.timber), x, deckY + m.h * 0.52, 0, 0.08, 0.015, 0.12); // fighting top
      [0.32, 0.62, 0.86].forEach(function (f, yi) {
        var span = (0.62 - yi * 0.15) * (mi === 2 ? 0.8 : 1);
        if (yi === 2 && level < 2) return;
        B.add(cylGeo(0.7, 5), mat(COL.timberDark), [x + 0.01, deckY + m.h * f, 0], [0.008, span, 0.008], [Math.PI / 2, 0, 0]);
      });
      // Shrouds from the top down to the sides, stays fore and aft.
      var topY = deckY + m.h * 0.52 + 0.02;
      [-1, 1].forEach(function (s) {
        for (var k = -1; k <= 1; k++) lines.push(x, topY, 0, x + k * 0.05, deckY + 0.01, s * beam * 0.45);
      });
      lines.push(x, deckY + m.h, 0, mi === 0 ? len / 2 + 0.3 : masts[mi - 1].u * len / 2, mi === 0 ? 0.33 : deckY + masts[mi - 1].h * 0.55, 0);
    });
    lines.push(len / 2 + 0.3, 0.33, 0, len / 2 - 0.1, deckY, 0);
    body.add(B.build());
    var rig = new THREE.BufferGeometry();
    rig.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
    body.add(new THREE.LineSegments(rig, mat(COL.rope, { basic: true })));
    // Sails: courses and topsails; topgallants from level 2.
    var sailMat = mat(COL.canvas, { side: THREE.DoubleSide, flatShading: false });
    var sails = [];
    masts.forEach(function (m, mi) {
      var x = m.u * len / 2, sc = mi === 2 ? 0.8 : 1;
      [[0.32, 0.62, 0.56], [0.62, 0.86, 0.46], [0.86, 1.0, 0.34]].forEach(function (s, si) {
        if (si === 2 && level < 2) return;
        if (si === 0 && mi === 2) return; // no mizzen course
        var h = (s[1] - s[0]) * m.h * 0.92, w = s[2] * sc;
        var sail = new THREE.Mesh(sailGeo(w, h, 0.05), sailMat);
        sail.position.set(x + 0.02, deckY + m.h * s[0] - h / 2 + 0.01 + (s[1] - s[0]) * m.h, 0);
        sail.castShadow = true;
        body.add(sail);
        sails.push(sail);
      });
    });
    if (level >= 2) { // jib
      var jibGeo = new THREE.BufferGeometry();
      jibGeo.setAttribute("position", new THREE.Float32BufferAttribute([len / 2 + 0.28, 0.34, 0, len / 2 + 0.02, deckY + 0.06, 0, masts[0].u * len / 2 + 0.12, deckY + masts[0].h * 0.45, 0], 3));
      jibGeo.computeVertexNormals();
      var jib = new THREE.Mesh(jibGeo, sailMat);
      body.add(jib);
    }
    // Flags: the white ensign astern; at level 3 also a pennant and the
    // admiral's flag, and lit stern lanterns.
    var FB = new Builder();
    var flags = [flagOn(body, FB, "ensign", -len / 2 - 0.06, 0.22, 0, 0.32, 0.22)];
    if (level === 3) {
      var mainTop = deckY + masts[1].h;
      flags.push(flagOn(body, FB, "union", masts[1].u * len / 2, mainTop - 0.02, 0, 0.12, 0.16));
      flags.push(flagOn(body, FB, "ensign", masts[0].u * len / 2, deckY + masts[0].h - 0.02, 0, 0.1, 0.14));
      [-0.09, 0, 0.09].forEach(function (z) {
        FB.add(sphereGeo(6), mat(0xffd27a, { emissive: 0xffa030, emissiveIntensity: 1.6 }), [-len / 2 - 0.03, 0.33, z], [0.022, 0.03, 0.022]);
      });
      FB.box(metal(COL.brass), -len / 2 + 0.02, 0.26, 0, 0.02, 0.025, beam * 0.8);
    }
    body.add(FB.build());
    g.rotation.y = -(tower.heading || 0);
    g.userData.body = body;
    g.userData.ship = true;
    g.userData.flags = flags;
    g.userData.sails = sails;
    return g;
  }

  // ---------- fireships at sea ----------

  function fireshipModel() {
    var root = new THREE.Group();
    var body = new THREE.Group();
    root.add(body);
    var B = new Builder();
    fireshipHull(B, 1.25, true);
    body.add(B.build());
    // Flames: outer orange and inner yellow cones that flicker.
    var flames = [];
    [[-0.08, 0.12, 0.02, 0.07, 0.22], [0.03, 0.12, -0.01, 0.06, 0.3], [0.11, 0.1, 0.015, 0.05, 0.18]].forEach(function (f, i) {
      var outer = new THREE.Mesh(coneGeo(6), flame(0xff5a0a));
      outer.position.set(f[0], f[1] + f[4] / 2, f[2]); outer.scale.set(f[3], f[4], f[3]);
      var inner = new THREE.Mesh(coneGeo(6), flame(0xffb030));
      inner.position.set(f[0], f[1] + f[4] * 0.35, f[2]); inner.scale.set(f[3] * 0.5, f[4] * 0.6, f[3] * 0.5);
      outer.userData.base = f[4]; inner.userData.base = f[4] * 0.6;
      outer.userData.phase = i * 1.7; inner.userData.phase = i * 1.7 + 0.5;
      body.add(outer); body.add(inner);
      flames.push(outer, inner);
    });
    root.userData.body = body;
    root.userData.flames = flames;
    return root;
  }

  function flicker(list, time) {
    if (!list) return;
    list.forEach(function (f) {
      var p = f.userData.phase || 0, b = f.userData.base || f.scale.y;
      if (f.userData.base === undefined) f.userData.base = b;
      f.scale.y = b * (0.8 + 0.25 * Math.sin(time * 13 + p) + 0.12 * Math.sin(time * 29 + p * 2));
    });
  }

  function syncFireships(rd, state, dt, time) {
    var fs = rd.fireships3d || (rd.fireships3d = { live: {}, dying: [] });
    var seen = {};
    (state.fireships || []).forEach(function (f) {
      var obj = fs.live[f.id];
      if (!obj) {
        obj = fireshipModel();
        fs.live[f.id] = obj;
        rd.groups.towers.add(obj);
      }
      seen[f.id] = true;
      obj.position.set(f.x, 0, f.y);
      obj.rotation.y = -f.angle;
      var body = obj.userData.body;
      body.position.y = EE.world3d.seaHeight(f.x, f.y, time);
      body.rotation.x = Math.sin(time * 2.3 + f.id) * 0.06;
      body.rotation.z = Math.sin(time * 1.7 + f.id) * 0.04;
      flicker(obj.userData.flames, time);
    });
    Object.keys(fs.live).forEach(function (id) {
      if (seen[id]) return;
      var obj = fs.live[id];
      delete fs.live[id];
      obj.userData.age = 0;
      fs.dying.push(obj);
    });
    // A fireship that rammed, was shot down or burnt out settles and sinks.
    fs.dying = fs.dying.filter(function (obj) {
      obj.userData.age += dt;
      var a = obj.userData.age;
      obj.userData.body.position.y -= dt * 0.25;
      obj.userData.body.rotation.z += dt * 0.6;
      obj.userData.flames.forEach(function (f) { f.scale.multiplyScalar(Math.max(0, 1 - dt * 2)); });
      if (a > 1.4) { removeObj(rd.groups.towers, obj); return false; }
      return true;
    });
  }

  function removeObj(group, obj) {
    group.remove(obj);
    obj.traverse(function (o) {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
    });
  }

  // ---------- registry, update, ghost ----------

  var MODELS = {
    marines: marines, carronade: carronade, chainshot: chainshotBattery, longgun: longgun,
    fireship: dock, semaphore: semaphore, victory: victory
  };

  function create(tower) {
    var build = MODELS[tower.type] || marines;
    return build(tower);
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function flutter(flag, time, seed) {
    if (!flag) return;
    flag.rotation.y = Math.sin(time * 3.1 + seed) * 0.25 - 0.2;
    flag.rotation.x = Math.sin(time * 5.3 + seed) * 0.05;
  }

  function fired(u, tower) {
    var f = u.lastCooldown !== undefined && tower.cooldown > u.lastCooldown + 0.05;
    u.lastCooldown = tower.cooldown;
    return f;
  }

  function update(obj, tower, dt, time) {
    var u = obj.userData;
    if (u.ship) {
      // HMS Victory rides the swell and heels from her own broadside.
      if (fired(u, tower)) u.kick = 1;
      u.kick = Math.max(0, (u.kick || 0) - dt * 1.5);
      u.body.position.y = EE.world3d.seaHeight(tower.x, tower.y, time) - 0.02;
      u.body.rotation.x = Math.sin(time * 1.1 + tower.id) * 0.03 + Math.sin(u.kick * Math.PI) * 0.035;
      u.body.rotation.z = Math.sin(time * 0.8 + tower.id * 2) * 0.012;
      (u.flags || []).forEach(function (f, i) { flutter(f, time, i + tower.id); });
      return;
    }
    flutter(u.flag, time, tower.id);
    flicker(u.flames, time);
    if (u.shutters) {
      // Shutters flick to a new pattern every half second while it relays.
      var step = Math.floor(time * 2 + tower.id * 0.37);
      u.shutters.forEach(function (s, i) {
        var open = ((step * 2654435761 + i * 40503) >>> 7) % 3 !== 0;
        var want = open ? Math.PI / 2 : 0;
        s.rotation.z += (want - s.rotation.z) * Math.min(1, dt * 14);
      });
      return;
    }
    if (u.dock) {
      // A fresh fireship slides into place on each slip as the dock reloads.
      var ready = tower.reload ? 1 - Math.min(1, tower.cooldown / tower.reload) : 1;
      u.boats.forEach(function (b, i) {
        var r = Math.max(0, Math.min(1, ready * 1.25 - i * 0.1));
        b.visible = r > 0.05;
        b.scale.setScalar(0.4 + 0.6 * r);
        // Slides down the slip as it is readied.
        b.position.x = 0.38 + 0.12 * r;
        b.position.y = 0.03 - (b.position.x - 0.3) * 0.55 + 0.02;
      });
      return;
    }
    if (!u.gun) return;
    if (u.aim === undefined) u.aim = tower.angle;
    u.aim = wrapAngle(u.aim + wrapAngle(tower.angle - u.aim) * Math.min(1, dt * 10));
    u.gun.rotation.y = -u.aim;
    // Recoil: kick back when the reload restarts, then run out again.
    if (fired(u, tower)) u.kick = 1;
    u.kick = Math.max(0, (u.kick || 0) - dt * 3);
    var back = (u.gun.userData.recoil || 0.06) * Math.pow(u.kick, 0.6);
    (u.barrels || []).forEach(function (b) { b.position.x = b.userData.restX - back; });
  }

  // A see-through model for the build preview.
  function ghost(type, heading) {
    var obj = create({ type: type, level: 1, angle: heading || 0, heading: heading || 0, id: 0, cooldown: 0, reload: 1 });
    obj.traverse(function (o) {
      if (!o.isMesh && !o.isLineSegments) return;
      o.material = o.material.clone();
      o.material.userData.shared = false;
      o.material.transparent = true; o.material.opacity = 0.55; o.material.depthWrite = false;
      o.castShadow = false;
      if (o.geometry && o.geometry.userData.shared) {
        // overlay3d disposes the ghost's geometry; give it its own copy.
        o.geometry = o.geometry.clone();
        o.geometry.userData.shared = false;
      }
    });
    obj.userData.facesChannel = type !== "victory";
    return obj;
  }

  var api = { MODELS: MODELS, LOOK: LOOK, create: create, update: update, ghost: ghost, syncFireships: syncFireships, fireshipModel: fireshipModel };
  (window.EE = window.EE || {}).towers3d = api;
})();
