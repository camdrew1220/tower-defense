// route3d.js: shows the enemy's way through the 3D battle.
//   - A lane of faint glowing chevrons on the water, drifting the way ships
//     sail (brighter between waves, dimmer while fighting).
//   - The Raiders' shortcut in red chevrons, when Raiders are afloat or due.
//   - Red and green buoys on the outside of the channel's bends.
//   - An enemy buoy with a French tricolour where ships come in, and a red
//     boom across the channel at the line they must not pass.
//   - Before the first wave, a ghost ship sails the route and lights the
//     chevrons behind it; before a Raider wave, a red ghost takes the shortcut.
// Logic for all of it is in route.js. Browser only; render3d calls
// init(rd) and update(rd, state, dt, time). Keeps its state on rd.route.
(function () {
  "use strict";
  var EE = window.EE;

  var LANE = { spacing: 0.8, speed: 0.45, lift: 0.06, size: 0.19 };
  var COLOR_MAIN = new THREE.Color(0xffe4b0), COLOR_RAIDER = new THREE.Color(0xff5a3c);
  var tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(1, 1, 1);
  var tmpC = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);

  function seaH(x, z, time) { return EE.world3d.seaHeight(x, z, time); }

  // A flat chevron pointing along +x.
  function chevronGeometry(size) {
    var s = new THREE.Shape(), w = size, t = size * 0.3;
    s.moveTo(w * 0.5, 0);
    s.lineTo(-w * 0.35, w * 0.6);
    s.lineTo(-w * 0.35 - t * 0.7, w * 0.6);
    s.lineTo(w * 0.5 - t * 1.1, 0);
    s.lineTo(-w * 0.35 - t * 0.7, -w * 0.6);
    s.lineTo(-w * 0.35, -w * 0.6);
    s.closePath();
    // Shape lies in x,y; lay it on the water with its y becoming world z.
    return new THREE.ShapeGeometry(s).rotateX(Math.PI / 2);
  }

  function lane(rd, path, color, count) {
    var mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 1, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    });
    var mesh = new THREE.InstancedMesh(chevronGeometry(LANE.size), mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    for (var i = 0; i < count; i++) mesh.setColorAt(i, tmpC.setRGB(0, 0, 0));
    rd.groups.markers.add(mesh);
    var ends = EE.route.routeEnds(rd.map, path);
    return { mesh: mesh, path: path, color: color, ends: ends, level: 0 };
  }

  function updateLane(L, time, level, ghostDist) {
    var marks = EE.route.marks(L.path, { spacing: LANE.spacing, from: L.ends.enter, to: L.ends.leave, offset: time * LANE.speed, fadeLen: 0.9 });
    var mesh = L.mesh, n = Math.min(marks.length, mesh.count);
    for (var i = 0; i < mesh.count; i++) {
      var m = marks[i];
      if (!m || i >= n) { tmpS.set(0, 0, 0); tmpM.compose(tmpP.set(0, -5, 0), tmpQ.identity(), tmpS); mesh.setMatrixAt(i, tmpM); continue; }
      var b = level * m.fade;
      if (ghostDist !== null) {
        var behind = ghostDist - m.dist;   // lit trail behind the ghost ship
        if (behind > -0.4 && behind < 4) b += (behind < 0 ? (behind + 0.4) / 0.4 : 1 - behind / 4) * 0.9 * m.fade;
      }
      tmpQ.setFromAxisAngle(UP, -m.angle);
      tmpP.set(m.x, seaH(m.x, m.y, time) + LANE.lift, m.y);
      tmpS.set(1, 1, 1);
      tmpM.compose(tmpP, tmpQ, tmpS);
      mesh.setMatrixAt(i, tmpM);
      mesh.setColorAt(i, tmpC.copy(L.color).multiplyScalar(Math.min(1.2, b)));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // ---------- entry buoy ----------

  function flagTexture() {
    var c = document.createElement("canvas"); c.width = 48; c.height = 32;
    var g = c.getContext("2d");
    ["#1d3f8f", "#f4f1e8", "#c8282c"].forEach(function (col, i) { g.fillStyle = col; g.fillRect(i * 16, 0, 16, 32); });
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function buildBuoy() {
    var g = new THREE.Group();
    var red = new THREE.MeshStandardMaterial({ color: 0xb0302a, roughness: 0.6 });
    var white = new THREE.MeshStandardMaterial({ color: 0xece4d0, roughness: 0.7 });
    var dark = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.8 });
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.14, 12), red);
    body.position.y = 0.04;
    var band = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, 0.1, 12), white);
    band.position.y = 0.15;
    var cap = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.12, 12), red);
    cap.position.y = 0.26;
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), dark);
    pole.position.y = 0.5;
    var flagMat = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.8 });
    var flag = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.16, 6, 1), flagMat);
    flag.geometry.translate(0.12, 0, 0);
    flag.position.set(0.012, 0.66, 0);
    [body, band, cap, pole].forEach(function (m) { m.castShadow = true; g.add(m); });
    g.add(flag);
    g.userData.flag = flag;
    g.userData.flagBase = flag.geometry.attributes.position.array.slice();
    return g;
  }

  function waveFlag(buoy, time) {
    var pos = buoy.userData.flag.geometry.attributes.position, base = buoy.userData.flagBase;
    for (var i = 0; i < pos.count; i++) {
      var x = base[i * 3];
      pos.array[i * 3 + 2] = Math.sin(time * 5 - x * 22) * 0.025 * (x / 0.24);
    }
    pos.needsUpdate = true;
  }

  // ---------- the boom at the line ----------

  function buildBoom(halfWidth) {
    var g = new THREE.Group();
    var timber = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 });
    var red = new THREE.MeshStandardMaterial({ color: 0xb8302a, roughness: 0.6, emissive: 0x3a0806 });
    var iron = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.6 });
    [-1, 1].forEach(function (s) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.55, 8), timber);
      post.position.set(0, 0.2, s * halfWidth);
      var top = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.1, 8), red);
      top.position.set(0, 0.42, s * halfWidth);
      post.castShadow = true;
      g.add(post); g.add(top);
    });
    var floats = [], n = 9;
    for (var i = 0; i < n; i++) {
      var f = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.15, 8).rotateX(Math.PI / 2), i % 2 ? iron : red);
      f.userData.z = -halfWidth + (i + 0.5) * (halfWidth * 2 / n);
      floats.push(f); g.add(f);
    }
    // A faint red stripe on the water marks the line itself.
    var stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.3, halfWidth * 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3a24, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    stripe.renderOrder = 4;
    g.add(stripe);
    g.userData.floats = floats; g.userData.stripe = stripe;
    return g;
  }

  // ---------- ghost ships ----------

  function makeGhost(rd, type, tint) {
    var obj = EE.ships3d.create(type, { id: -1, type: type, x: 0, y: 0, angle: 0, hp: 1, maxHp: 1, alive: true }, rd);
    var mats = [];
    obj.traverse(function (o) {
      if (!o.material) return;
      o.castShadow = false;
      var list = Array.isArray(o.material) ? o.material : [o.material];
      var clones = list.map(function (m) {
        var c = m.clone();
        c.transparent = true; c.depthWrite = false; c.opacity = 0.4;
        if (c.color) c.color.lerp(tint, 0.55);
        if (c.emissive) c.emissive.copy(tint).multiplyScalar(0.45);
        c.userData = {};
        mats.push(c);
        return c;
      });
      o.material = Array.isArray(o.material) ? clones : clones[0];
      o.renderOrder = 7;
    });
    if (obj.userData.glow) obj.userData.glow.visible = false;
    obj.userData.ghostMats = mats;
    rd.groups.markers.add(obj);
    return obj;
  }

  function dropGhost(rd, key) {
    var R = rd.route, obj = R[key];
    if (!obj) return;
    rd.groups.markers.remove(obj);
    obj.userData.ghostMats.forEach(function (m) { m.dispose(); });
    R[key] = null;
  }

  function sailGhost(rd, key, type, tint, path, ends, time, dt, delay) {
    var R = rd.route;
    if (R[key] && R[key].userData.type !== type) dropGhost(rd, key);
    if (!R[key]) { R[key] = makeGhost(rd, type, tint); R[key].userData.type = type; }
    var obj = R[key];
    var gp = EE.route.ghost(path, time - delay, { from: ends.enter, to: ends.leave });
    obj.visible = gp.visible;
    if (!gp.visible) return null;
    obj.userData.ghostMats.forEach(function (m) { m.opacity = 0.6 * gp.alpha; });
    obj.position.set(gp.x, 0, gp.y);
    if (obj.userData.lastDist === undefined || gp.dist < obj.userData.lastDist) obj.userData.heading = gp.angle; // new run: no swing
    obj.userData.lastDist = gp.dist;
    EE.ships3d.update(obj, { x: gp.x, y: gp.y, angle: gp.angle, hp: 1, maxHp: 1, alive: true }, dt, time);
    return gp.dist;
  }

  // ---------- channel buoys at the turns ----------
  // Red and green can buoys moored on the outside of each bend of the main
  // route, as a pilot would mark a channel. Purely decoration.
  function buildTurnBuoys(rd) {
    var map = rd.map, pts = map.path.points, spots = [];
    for (var i = 1; i < pts.length - 1; i++) {
      var p = pts[i], a = pts[i - 1], b = pts[i + 1];
      if (p.x < 0.3 || p.y < 0.3 || p.x > map.cols - 0.3 || p.y > map.rows - 0.3) continue;
      var ix = p.x - a.x, iz = p.y - a.y, il = Math.hypot(ix, iz) || 1, ox = b.x - p.x, oz = b.y - p.y, ol = Math.hypot(ox, oz) || 1;
      var dx = ix / il - ox / ol, dz = iz / il - oz / ol, dl = Math.hypot(dx, dz);
      if (dl < 0.1) continue;
      var turnLeft = (ix * oz - iz * ox) < 0; // which hand the bend's outside lies on
      for (var off = 0.4; off >= 0.28; off -= 0.04) {
        var x = p.x + dx / dl * off, z = p.y + dz / dl * off;
        if (EE.world3d.groundAt(x, z) < -0.14) { spots.push({ x: x, z: z, red: turnLeft, ph: i * 1.7 }); break; }
      }
    }
    if (!spots.length) return null;
    var parts = [
      new THREE.CylinderGeometry(0.045, 0.055, 0.1, 10).translate(0, 0.02, 0),
      new THREE.CylinderGeometry(0.047, 0.047, 0.02, 10).translate(0, 0.08, 0),
      new THREE.CylinderGeometry(0.04, 0.045, 0.06, 10).translate(0, 0.12, 0),
      new THREE.CylinderGeometry(0.006, 0.006, 0.1, 4).translate(0, 0.2, 0)
    ];
    var shades = [1, 0.25, 1, 0.3], pos = [], col = [];
    parts.forEach(function (g, i) {
      var ng = g.toNonIndexed(), pa = ng.attributes.position.array;
      for (var k = 0; k < pa.length; k++) pos.push(pa[k]);
      for (var v = 0; v < pa.length / 3; v++) col.push(shades[i], shades[i], shades[i]);
      ng.dispose(); g.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    var mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, flatShading: true }), spots.length);
    spots.forEach(function (s, i) { mesh.setColorAt(i, new THREE.Color(s.red ? 0xc23a2c : 0x2f8a4a)); });
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = rd.quality === "high";
    rd.groups.markers.add(mesh);
    return { mesh: mesh, spots: spots };
  }

  // ---------- init and update ----------

  function laneCount(path) { return Math.ceil(path.length / LANE.spacing) + 2; }

  function init(rd) {
    var map = rd.map;
    var R = rd.route = { lanes: {}, ghost: null, raiderGhost: null, level: 1, raiderLevel: 0 };
    R.lanes.main = lane(rd, map.path, COLOR_MAIN, laneCount(map.path));
    if (map.raiderPath && map.raiderPath.length > 1) R.lanes.raider = lane(rd, map.raiderPath, COLOR_RAIDER, laneCount(map.raiderPath));

    var ends = R.lanes.main.ends;
    // Buoy on the bank side of the channel where ships come in (port hand).
    R.buoy = buildBuoy();
    var a = ends.entry.angle, side = 0.42;
    R.buoyX = ends.entry.x + Math.cos(a) * 0.25 + Math.sin(a) * side;
    R.buoyZ = ends.entry.y + Math.sin(a) * 0.25 - Math.cos(a) * side;
    R.buoy.rotation.y = -a;
    rd.groups.markers.add(R.buoy);

    // Boom across the channel at the line, square to the way ships leave.
    R.boom = buildBoom(0.55);
    R.boom.position.set(ends.exit.x, 0, ends.exit.y);
    R.boom.rotation.y = -ends.exit.angle;
    rd.groups.markers.add(R.boom);
    R.turns = buildTurnBuoys(rd);
  }

  function update(rd, state, dt, time, view) {
    var R = rd.route;
    if (!R) return;
    var placing = !!(view && view.buildType);
    var k = Math.min(1, Math.max(dt, 1 / 60) * 2.5); // eases even while paused
    R.level += (EE.route.laneLevel(state, placing) - R.level) * k;

    // Ghost before the first wave.
    var trail = null;
    if (EE.route.showGhost(state)) trail = sailGhost(rd, "ghost", EE.route.ghostType(state), COLOR_MAIN, rd.map.path, R.lanes.main.ends, time, dt, 0);
    else dropGhost(rd, "ghost");
    updateLane(R.lanes.main, time, R.level, trail);

    if (R.lanes.raider) {
      var showR = EE.route.showRaiderRoute(state);
      R.raiderLevel += ((showR ? Math.max(0.12, R.level * 1.3) : 0) - R.raiderLevel) * k;
      var rTrail = null;
      if (EE.route.raidersNext(state)) rTrail = sailGhost(rd, "raiderGhost", "raider", COLOR_RAIDER, rd.map.raiderPath, R.lanes.raider.ends, time, dt, 1.2);
      else dropGhost(rd, "raiderGhost");
      R.lanes.raider.mesh.visible = R.raiderLevel > 0.01;
      if (R.lanes.raider.mesh.visible) updateLane(R.lanes.raider, time, R.raiderLevel, rTrail);
    }

    // Buoy and boom ride the swell.
    var bh = seaH(R.buoyX, R.buoyZ, time);
    R.buoy.position.set(R.buoyX, bh, R.buoyZ);
    R.buoy.rotation.z = Math.sin(time * 1.7) * 0.08;
    R.buoy.rotation.x = Math.sin(time * 1.3 + 1) * 0.06;
    waveFlag(R.buoy, time);

    var boom = R.boom, ca = Math.cos(-boom.rotation.y), sa = Math.sin(-boom.rotation.y);
    boom.userData.floats.forEach(function (f) {
      var z = f.userData.z, wx = boom.position.x - sa * z, wz = boom.position.z + ca * z;
      f.position.set(0, seaH(wx, wz, time) + 0.02, z);
    });
    boom.userData.stripe.position.y = seaH(boom.position.x, boom.position.z, time) + LANE.lift;
    boom.userData.stripe.material.opacity = 0.4 + 0.2 * Math.sin(time * 2.2);

    if (R.turns) {
      R.turns.spots.forEach(function (s, i) {
        tmpQ.setFromEuler(new THREE.Euler(Math.sin(time * 1.4 + s.ph) * 0.1, 0, Math.sin(time * 1.1 + s.ph * 2) * 0.1));
        tmpM.compose(tmpP.set(s.x, seaH(s.x, s.z, time) - 0.03, s.z), tmpQ, tmpS.set(1, 1, 1));
        R.turns.mesh.setMatrixAt(i, tmpM);
      });
      R.turns.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  var api = { init: init, update: update, LANE: LANE };
  (window.EE = window.EE || {}).route3d = api;
})();
