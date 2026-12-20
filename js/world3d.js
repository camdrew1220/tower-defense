// world3d.js: the battle's world in 3D: sea, channel, coast, lighting and
// sky for each battle. Built once per map from the tile grid.
// Phase 1 is plain on purpose; the world-and-effects work replaces the
// insides (water shader, foam, beaches, cliffs, scenery, weather) but keeps
// build / update / heightAt / pickHeights and LIGHTING.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  // Height of each land tile's top above the sea (world units = tiles).
  var HEIGHT = { s: 0.16, g: 0.3, r: 0.48 };
  var SEA_PAD = 14; // sea stretches this many tiles beyond the map

  // Light, sky and fog for each battle. `waveProgress` (0 to 1) lets later
  // work move the Nile into sunset and night and thin Copenhagen's mist.
  var LIGHTING = {
    nile: { sky: 0xf2b27a, fog: 0xe9b88d, fogNear: 40, fogFar: 90, sun: 0xffd2a0, sunI: 2.2, sunDir: [-0.7, 0.55, 0.35], amb: 0xffe2c4, ambI: 0.75, sea: 0x3f88a8 },
    copenhagen: { sky: 0xaab4bd, fog: 0xa9b3bb, fogNear: 22, fogFar: 60, sun: 0xdfe8f0, sunI: 1.5, sunDir: [0.4, 0.8, 0.5], amb: 0xc8d2dc, ambI: 0.95, sea: 0x4f7486 },
    trafalgar: { sky: 0x8fc3ec, fog: 0xa8d0f0, fogNear: 45, fogFar: 110, sun: 0xffffff, sunI: 2.8, sunDir: [0.2, 1.0, 0.3], amb: 0xdfefff, ambI: 0.7, sea: 0x2a72b0 }
  };

  var LAND_COLOURS = { s: 0xe4cf9a, g: 0x6f9a4a, r: 0x8a8478 };

  function heightOfCode(code) { return HEIGHT[code] || 0; }

  function heightAt(rd, c, r) {
    var code = EE.map.tileAt(rd.map, c, r);
    return heightOfCode(code);
  }

  // Heights to try when picking a tile, highest first, ending with the sea.
  function pickHeights() { return [HEIGHT.r, HEIGHT.g, HEIGHT.s, 0]; }

  function hash(a, b) {
    var h = (a * 374761393 + b * 668265263) | 0;
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function build(rd) {
    var map = rd.map, scene = rd.scene, group = rd.groups.world;
    var L = LIGHTING[map.id] || LIGHTING.nile;
    rd.lighting = L;

    scene.background = new THREE.Color(L.sky);
    scene.fog = new THREE.Fog(L.fog, L.fogNear, L.fogFar);

    var hemi = new THREE.HemisphereLight(L.amb, 0x3a4a3a, L.ambI);
    group.add(hemi);
    var sun = new THREE.DirectionalLight(L.sun, L.sunI);
    var cx = map.cols / 2, cz = map.rows / 2;
    sun.position.set(cx + L.sunDir[0] * 20, L.sunDir[1] * 20, cz + L.sunDir[2] * 20);
    sun.target.position.set(cx, 0, cz);
    if (rd.quality === "high") {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      var s = sun.shadow.camera;
      s.left = -14; s.right = 14; s.top = 14; s.bottom = -14; s.near = 1; s.far = 60;
      sun.shadow.bias = -0.0006;
    }
    group.add(sun); group.add(sun.target);
    rd.sun = sun;

    buildSea(rd, L);
    buildLand(rd);
  }

  // A wide sea plane whose vertices bob in update(); the channel is marked
  // with a darker strip just above it so the route reads at a glance.
  function buildSea(rd, L) {
    var map = rd.map;
    var w = map.cols + SEA_PAD * 2, d = map.rows + SEA_PAD * 2;
    var seg = rd.quality === "high" ? 2 : 1; // segments per tile
    var geo = new THREE.PlaneGeometry(w, d, Math.round(w * seg / 2), Math.round(d * seg / 2));
    geo.rotateX(-Math.PI / 2);
    geo.translate(map.cols / 2, 0, map.rows / 2);
    var mat = new THREE.MeshStandardMaterial({ color: L.sea, roughness: 0.55, metalness: 0, flatShading: true });
    var sea = new THREE.Mesh(geo, mat);
    sea.receiveShadow = true;
    sea.userData.base = Float32Array.from(geo.attributes.position.array);
    rd.groups.world.add(sea);
    rd.sea = sea;

    // Channel and shallows as flat tinted tiles over the sea.
    var chanMat = new THREE.MeshBasicMaterial({ color: 0x123d5a, transparent: true, opacity: 0.28, depthWrite: false });
    var shallowMat = new THREE.MeshBasicMaterial({ color: 0x8fd3d0, transparent: true, opacity: 0.25, depthWrite: false });
    var tile = new THREE.PlaneGeometry(1, 1); tile.rotateX(-Math.PI / 2);
    var chan = [], shallow = [];
    for (var r = 0; r < map.rows; r++) for (var c = 0; c < map.cols; c++) {
      var code = EE.map.tileAt(map, c, r);
      if (code === "C") chan.push([c, r]);
      else if (code === "." && touchesLand(map, c, r)) shallow.push([c, r]);
    }
    rd.groups.world.add(tileInstances(tile, chanMat, chan, 0.06));
    rd.groups.world.add(tileInstances(tile, shallowMat, shallow, 0.05));
  }

  function touchesLand(map, c, r) {
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (EE.map.isLand(EE.map.tileAt(map, c + dc, r + dr))) return true;
    }
    return false;
  }

  function tileInstances(geo, mat, cells, y) {
    var mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cells.length));
    mesh.count = cells.length;
    var m = new THREE.Matrix4();
    cells.forEach(function (p, i) { m.makeTranslation(p[0] + 0.5, y, p[1] + 0.5); mesh.setMatrixAt(i, m); });
    mesh.renderOrder = 1;
    return mesh;
  }

  // Land: one box per tile, instanced, standing from below the sea to its height.
  function buildLand(rd) {
    var map = rd.map;
    var cells = [];
    for (var r = 0; r < map.rows; r++) for (var c = 0; c < map.cols; c++) {
      var code = EE.map.tileAt(map, c, r);
      if (EE.map.isLand(code)) cells.push({ c: c, r: r, code: code });
    }
    var geo = new THREE.BoxGeometry(1, 1, 1);
    var mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, flatShading: true });
    var mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cells.length));
    mesh.count = cells.length;
    var m = new THREE.Matrix4(), col = new THREE.Color();
    var base = -0.4;
    cells.forEach(function (p, i) {
      var top = heightOfCode(p.code);
      var h = top - base;
      m.makeScale(1, h, 1);
      m.setPosition(p.c + 0.5, base + h / 2, p.r + 0.5);
      mesh.setMatrixAt(i, m);
      col.setHex(LAND_COLOURS[p.code]);
      col.offsetHSL(0, 0, (hash(p.c, p.r) - 0.5) * 0.06);
      mesh.setColorAt(i, col);
    });
    mesh.castShadow = true; mesh.receiveShadow = true;
    rd.groups.world.add(mesh);
    rd.land = mesh;

    // A few placeholder trees on inland grass, away from build sites.
    var trunk = new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 1 });
    var leaf = new THREE.MeshStandardMaterial({ color: 0x3f6b2f, roughness: 1, flatShading: true });
    var tGeo = new THREE.CylinderGeometry(0.03, 0.04, 0.2, 5);
    var lGeo = new THREE.ConeGeometry(0.16, 0.36, 6);
    cells.forEach(function (p) {
      if (p.code !== "g" || EE.map.besideChannel(map, p.c, p.r) || hash(p.c + 7, p.r * 3) > 0.22) return;
      var x = p.c + 0.3 + hash(p.c, p.r + 9) * 0.4, z = p.r + 0.3 + hash(p.c + 5, p.r) * 0.4, y = HEIGHT.g;
      var t = new THREE.Mesh(tGeo, trunk); t.position.set(x, y + 0.1, z); t.castShadow = true;
      var l = new THREE.Mesh(lGeo, leaf); l.position.set(x, y + 0.36, z); l.castShadow = true;
      rd.groups.world.add(t); rd.groups.world.add(l);
    });
  }

  // Gentle swell on the sea plane.
  function update(rd, state, dt, time) {
    var sea = rd.sea;
    if (!sea) return;
    var pos = sea.geometry.attributes.position, base = sea.userData.base, a = pos.array;
    for (var i = 0; i < a.length; i += 3) {
      var x = base[i], z = base[i + 2];
      a[i + 1] = Math.sin(x * 0.9 + time * 1.3) * 0.035 + Math.sin(z * 1.3 - time * 0.9 + x * 0.4) * 0.03;
    }
    pos.needsUpdate = true;
    sea.geometry.computeVertexNormals();
  }

  // Sea height at a point, for bobbing ships and effects on the water.
  function seaHeight(x, z, time) {
    return Math.sin(x * 0.9 + time * 1.3) * 0.035 + Math.sin(z * 1.3 - time * 0.9 + x * 0.4) * 0.03;
  }

  var api = { build: build, update: update, heightAt: heightAt, pickHeights: pickHeights, seaHeight: seaHeight, LIGHTING: LIGHTING, HEIGHT: HEIGHT };
  (window.EE = window.EE || {}).world3d = api;
})();
