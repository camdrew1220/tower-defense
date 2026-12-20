// overlay3d.js: what the 3D view shows on top of the battle:
//   - in the scene (rd.groups.markers): build-site outlines while a battery
//     is picked, the hovered tile, a range ring, the ghost battery, and the
//     Raider shortcut while a Raider is afloat, linking lines from each
//     Semaphore station to the batteries it boosts, and the signal mast
//     that hoists "England Expects" when the signal is raised;
//   - in a DOM layer over the canvas (#overlay3d): health bars above ships,
//     floating prize money and level-up text, and banners.
// Phase 1 is plain; the interface work restyles it and keeps the entry points.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  var v3 = null;

  function init(rd) {
    v3 = v3 || new THREE.Vector3();
    var wrap = rd.canvas.parentNode;
    var layer = wrap.querySelector("#overlay3d");
    if (!layer) {
      layer = document.createElement("div");
      layer.id = "overlay3d";
      wrap.insertBefore(layer, rd.canvas.nextSibling);
    }
    layer.innerHTML = "";
    layer.hidden = false;
    rd.ov = {
      layer: layer, bars: {}, texts: [], banner: null, bannerUntil: 0, signalEl: null,
      sitesKey: "", sites: null, hover: null, ring: null, ghost: null, ghostKey: "", raider: null,
      links: null, linksKey: "", mast: null
    };
    buildMarkers(rd);
    buildMast(rd);
  }

  function dispose(rd) {
    if (!rd.ov) return;
    rd.ov.layer.innerHTML = "";
    rd.ov.layer.hidden = true;
  }

  function buildMarkers(rd) {
    var ov = rd.ov, g = rd.groups.markers;
    var hoverGeo = new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2);
    ov.hover = new THREE.Mesh(hoverGeo, new THREE.MeshBasicMaterial({ color: 0xfff4c8, transparent: true, opacity: 0.35, depthWrite: false }));
    ov.hover.renderOrder = 5; ov.hover.visible = false;
    g.add(ov.hover);

    var ring = new THREE.Group();
    var edge = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff4c8, transparent: true, opacity: 0.85, depthWrite: false }));
    var fill = new THREE.Mesh(new THREE.CircleGeometry(0.97, 64).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff4c8, transparent: true, opacity: 0.12, depthWrite: false }));
    edge.renderOrder = 6; fill.renderOrder = 6;
    ring.add(edge); ring.add(fill); ring.visible = false;
    ring.userData.edge = edge; ring.userData.fill = fill;
    g.add(ring);
    ov.ring = ring;

    // Raider shortcut, dashed.
    var pts = rd.map.raiderPath ? rd.map.raiderPath.points : null;
    if (pts && pts.length > 1) {
      var lineGeo = new THREE.BufferGeometry().setFromPoints(pts.map(function (p) { return new THREE.Vector3(p.x, 0.09, p.y); }));
      var line = new THREE.Line(lineGeo, new THREE.LineDashedMaterial({ color: 0xaa3223, dashSize: 0.25, gapSize: 0.3, transparent: true, opacity: 0.7 }));
      line.computeLineDistances();
      line.visible = false;
      g.add(line);
      ov.raider = line;
    }
  }

  // Outlines on every free tile where the picked battery may go.
  function updateSites(rd, state, view) {
    var ov = rd.ov;
    var key = view.buildType ? view.buildType + "|" + state.towers.map(function (t) { return t.id; }).join(",") : "";
    if (key === ov.sitesKey) return;
    ov.sitesKey = key;
    if (ov.sites) { rd.groups.markers.remove(ov.sites); ov.sites.geometry.dispose(); ov.sites.material.dispose(); ov.sites = null; }
    if (!view.buildType) return;
    var verts = [];
    var m = 0.1, map = state.map;
    for (var r = 0; r < map.rows; r++) for (var c = 0; c < map.cols; c++) {
      if (!EE.game.canPlaceOn(state, view.buildType, c, r) || EE.game.towerAt(state, c, r)) continue;
      var y = EE.world3d.heightAt(rd, c, r) + 0.02;
      var x0 = c + m, x1 = c + 1 - m, z0 = r + m, z1 = r + 1 - m;
      verts.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    ov.sites = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xfff8dc, transparent: true, opacity: 0.7 }));
    rd.groups.markers.add(ov.sites);
  }

  function showRing(rd, x, y, range, ok, type) {
    var ring = rd.ov.ring;
    ring.visible = true;
    ring.position.set(x, EE.world3d.heightAt(rd, Math.floor(x), Math.floor(y)) + 0.03, y);
    ring.scale.set(range, 1, range);
    var col = !ok ? 0xe04040 : type === "semaphore" ? 0x9fd3ff : 0xfff4c8;
    ring.userData.edge.material.color.setHex(col);
    ring.userData.fill.material.color.setHex(col);
  }

  function updateGhost(rd, state, view, h, ok) {
    var ov = rd.ov;
    var key = ok && view.buildType ? view.buildType : "";
    if (key !== ov.ghostKey) {
      if (ov.ghost) { rd.groups.markers.remove(ov.ghost); ov.ghost.traverse(function (o) { if (o.material) o.material.dispose(); if (o.geometry) o.geometry.dispose(); }); ov.ghost = null; }
      ov.ghostKey = key;
      if (key) { ov.ghost = EE.towers3d.ghost(key, 0); rd.groups.markers.add(ov.ghost); }
    }
    if (ov.ghost && h) {
      ov.ghost.position.set(h.c + 0.5, EE.world3d.heightAt(rd, h.c, h.r), h.r + 0.5);
      if (ov.ghost.userData.ship) ov.ghost.rotation.y = -EE.game.channelHeading(state.map.path, h.c + 0.5, h.r + 0.5);
      else if (ov.ghost.userData.facesChannel) ov.ghost.rotation.y = -EE.game.channelFacing(state.map.path, h.c + 0.5, h.r + 0.5);
    }
  }

  // ---------- semaphore links ----------

  // Lines from each Semaphore station's shutter top to the batteries it
  // boosts. Brighter while that station (or a battery it boosts) is selected,
  // or while a Semaphore is being placed.
  function updateLinks(rd, state, view, time) {
    var ov = rd.ov;
    var links = typeof EE.game.boostLinks === "function" ? EE.game.boostLinks(state) : [];
    var key = links.map(function (l) { return l.from.id + ">" + l.to.id; }).join(",");
    if (key !== ov.linksKey) {
      ov.linksKey = key;
      if (ov.links) { rd.groups.markers.remove(ov.links); ov.links.geometry.dispose(); ov.links.material.dispose(); ov.links = null; }
      if (links.length) {
        var pts = [];
        links.forEach(function (l) {
          var h0 = EE.world3d.heightAt(rd, Math.floor(l.from.x), Math.floor(l.from.y));
          var h1 = EE.world3d.heightAt(rd, Math.floor(l.to.x), Math.floor(l.to.y));
          // A gentle arc of 8 segments from the tower top down to the battery.
          var prev = null;
          for (var i = 0; i <= 8; i++) {
            var f = i / 8;
            var p = new THREE.Vector3(l.from.x + (l.to.x - l.from.x) * f,
              h0 + 1.1 + (h1 + 0.35 - h0 - 1.1) * f + Math.sin(f * Math.PI) * 0.35, l.from.y + (l.to.y - l.from.y) * f);
            if (prev) pts.push(prev, p);
            prev = p;
          }
        });
        var geo = new THREE.BufferGeometry().setFromPoints(pts);
        ov.links = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({
          color: 0x9fd3ff, dashSize: 0.12, gapSize: 0.08, transparent: true, opacity: 0.55, depthWrite: false
        }));
        ov.links.computeLineDistances();
        ov.links.renderOrder = 7;
        rd.groups.markers.add(ov.links);
      }
    }
    if (ov.links) {
      var sel = view.selectedId && state.towers.find(function (t) { return t.id === view.selectedId; });
      var focus = view.buildType === "semaphore" || (sel && links.some(function (l) { return l.from === sel || l.to === sel; }));
      ov.links.material.opacity = focus ? 0.95 : 0.4 + Math.sin(time * 2) * 0.08;
    }
  }

  // ---------- signal mast ----------

  // Flags of the signal hoist, as [background, pattern colour, pattern].
  var FLAGS = [
    ["#c8282d", "#f4ecd6", "cross"], ["#1f3a7a", "#f4ecd6", "border"], ["#e8c547", "#1f3a7a", "diag"],
    ["#f4ecd6", "#c8282d", "quarter"], ["#1f3a7a", "#e8c547", "stripe"], ["#c8282d", "#e8c547", "diag"],
    ["#f4ecd6", "#1f3a7a", "cross"]
  ];

  function flagTexture(f) {
    var c = document.createElement("canvas");
    c.width = 48; c.height = 32;
    var g = c.getContext("2d");
    g.fillStyle = f[0]; g.fillRect(0, 0, 48, 32);
    g.fillStyle = f[1];
    if (f[2] === "cross") { g.fillRect(19, 0, 10, 32); g.fillRect(0, 11, 48, 10); }
    else if (f[2] === "border") { g.fillRect(0, 0, 48, 32); g.fillStyle = f[0]; g.fillRect(8, 7, 32, 18); }
    else if (f[2] === "diag") { g.beginPath(); g.moveTo(48, 0); g.lineTo(48, 32); g.lineTo(0, 32); g.fill(); }
    else if (f[2] === "quarter") { g.fillRect(24, 0, 24, 16); g.fillRect(0, 16, 24, 16); }
    else if (f[2] === "stripe") { g.fillRect(16, 0, 16, 32); }
    var tex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // The mast stands on a land tile away from the channel (so it never
  // blocks a build site), as near the top-right corner as the map allows.
  function mastTile(rd) {
    var map = rd.map, best = null, bestD = Infinity;
    var tiles = map.tiles;
    for (var r = 0; r < map.rows; r++) for (var c = 0; c < map.cols; c++) {
      var h = EE.world3d.heightAt(rd, c, r);
      if (h < 0.1) continue;
      var nearChannel = false;
      for (var dr = -1; dr <= 1 && !nearChannel; dr++) for (var dc = -1; dc <= 1; dc++) {
        var rr = r + dr, cc = c + dc;
        if (rr >= 0 && cc >= 0 && rr < map.rows && cc < map.cols && tileAt(map, tiles, cc, rr) === "C") { nearChannel = true; break; }
      }
      if (nearChannel) continue;
      var d = Math.pow(c - (map.cols - 1.5), 2) + Math.pow(r - 0.5, 2) * 1.6;
      if (d < bestD) { bestD = d; best = { c: c, r: r }; }
    }
    return best;
  }
  function tileAt(map, tiles, c, r) { return tiles && tiles[r] ? tiles[r][c] : null; }

  function buildMast(rd) {
    var spot = rd.signalSpot || mastTile(rd); // world3d keeps this tile clear of scenery
    if (!spot) return;
    var g = new THREE.Group();
    g.name = "signal-mast";
    g.position.set(spot.c + 0.5, EE.world3d.heightAt(rd, spot.c, spot.r), spot.r + 0.5);
    var wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.85 });
    var H = 2.1;
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, H, 8), wood);
    pole.position.y = H / 2; pole.castShadow = true;
    g.add(pole);
    var yard = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 6), wood);
    yard.rotation.z = Math.PI / 2; yard.position.y = H * 0.82;
    g.add(yard);
    var base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 10), new THREE.MeshStandardMaterial({ color: 0x8a8070, roughness: 1 }));
    base.position.y = 0.04;
    g.add(base);
    var truck = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 0.6, roughness: 0.4 }));
    truck.position.y = H + 0.02;
    g.add(truck);
    // The halyard runs from the yardarm down to the foot of the mast.
    var top = new THREE.Vector3(0.33, H * 0.82, 0);
    var hal = new THREE.Line(new THREE.BufferGeometry().setFromPoints([top, new THREE.Vector3(0.06, 0.1, 0)]),
      new THREE.LineBasicMaterial({ color: 0x3a2a1a }));
    g.add(hal);
    // A British ensign at the masthead.
    var ens = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.18), new THREE.MeshStandardMaterial({ map: flagTexture(["#c8282d", "#f4ecd6", "cross"]), side: THREE.DoubleSide }));
    ens.position.set(0.17, H - 0.1, 0);
    g.add(ens);

    var flags = [];
    var fw = 0.2, fh = 0.13;
    FLAGS.forEach(function (f, i) {
      var geo = new THREE.PlaneGeometry(fw, fh, 4, 1);
      geo.translate(fw / 2, 0, 0);
      var m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: flagTexture(f), side: THREE.DoubleSide, roughness: 0.9 }));
      m.visible = false;
      m.userData.base = geo.attributes.position.array.slice();
      g.add(m);
      flags.push(m);
    });
    g.scale.setScalar(1.3);
    g.userData = { flags: flags, top: top, hoist: 0, H: H };
    rd.groups.markers.add(g);
    rd.ov.mast = g;
  }

  // Hoists the flags up the halyard while the signal flies, and lowers them after.
  function updateMast(rd, state, dt, time) {
    var mast = rd.ov.mast;
    if (!mast) return;
    var u = mast.userData;
    var on = !!(state.signal && state.signal.active > 0);
    u.hoist = Math.max(0, Math.min(1, u.hoist + (on ? dt / 1.2 : -dt / 0.8)));
    var n = u.flags.length, step = 0.16;
    u.flags.forEach(function (m, i) {
      // Flags rise one after another, the first highest.
      var f = Math.max(0, Math.min(1, u.hoist * (1 + n * 0.12) - (n - 1 - i) * 0.12));
      m.visible = f > 0.02;
      if (!m.visible) return;
      var y = 0.15 + (u.top.y - 0.12 - i * step - 0.15) * f;
      var t = (y - 0.1) / (u.top.y - 0.1);
      m.position.set(0.06 + (u.top.x - 0.06) * t, y, 0);
      // A ripple along the fly of each flag.
      var pos = m.geometry.attributes.position, b = m.userData.base;
      for (var k = 0; k < pos.count; k++) {
        var x = b[k * 3];
        pos.array[k * 3 + 2] = Math.sin(x * 22 - time * 7 + i) * 0.025 * (x / 0.2);
      }
      pos.needsUpdate = true;
    });
    // Point the hoist away from the camera's side a little, so it is seen broadside.
    mast.rotation.y = Math.sin(time * 0.3) * 0.15;
  }

  // ---------- DOM layer ----------

  function el(cls, text) {
    var d = document.createElement("div");
    d.className = cls;
    if (text) d.textContent = text;
    return d;
  }

  // Screen position (CSS px within the layer) of a world point, or null if behind.
  function project(rd, x, y, z) {
    v3.set(x, y, z).project(rd.camera);
    if (v3.z > 1) return null;
    return { x: (v3.x + 1) / 2 * rd.width, y: (1 - v3.y) / 2 * rd.height };
  }

  function placeLayer(rd) {
    var cv = rd.canvas, s = rd.ov.layer.style;
    s.left = (cv.offsetLeft + cv.clientLeft) + "px";
    s.top = (cv.offsetTop + cv.clientTop) + "px";
    s.width = cv.clientWidth + "px";
    s.height = cv.clientHeight + "px";
  }

  function banner(rd, text, life) {
    var ov = rd.ov;
    if (ov.banner) ov.banner.remove();
    ov.banner = el("ov-banner", text);
    ov.layer.appendChild(ov.banner);
    ov.bannerUntil = rd.time + life;
  }

  function floatText(rd, text, x, y, z, cls) {
    var d = el("ov-float " + (cls || ""), text);
    rd.ov.layer.appendChild(d);
    rd.ov.texts.push({ el: d, x: x, y: y, z: z, age: 0, life: 1.3 });
  }

  function handleEvents(rd, events, state) {
    events.forEach(function (e) {
      switch (e.type) {
        case "sunk": floatText(rd, "+£" + e.reward, e.x, 0.6, e.y, "money"); break;
        case "upgrade": floatText(rd, "Level " + e.level, e.x, 0.8, e.y); break;
        case "waveStart": if (e.boss) banner(rd, "The enemy flagship is coming!", 3); break;
        case "earlyWave": banner(rd, "Sent early! +£" + e.bonus, 2); break;
        case "waveCleared": banner(rd, "Wave cleared! +£" + e.bonus, 2); break;
      }
    });
  }

  function barHeight(type) {
    var look = EE.ships3d.LOOK[type];
    return look ? Math.max(0.35, look.mastH + 0.3) : 0.6;
  }

  function updateBars(rd, state) {
    var ov = rd.ov, seen = {};
    state.enemies.forEach(function (e) {
      if (e.hp >= e.maxHp && !e.boss) return;
      var p = project(rd, e.x, barHeight(e.type), e.y);
      if (!p) return;
      var b = ov.bars[e.id];
      if (!b || b.ref !== e) {
        if (b) b.el.remove();
        var d = el("ov-bar" + (e.boss ? " boss" : ""));
        var fillEl = el("ov-bar-fill");
        d.appendChild(fillEl);
        if (e.boss) d.appendChild(el("ov-bar-label", (EE.enemies.ENEMY_TYPES[e.type] || {}).name || "Flagship"));
        ov.layer.appendChild(d);
        b = ov.bars[e.id] = { el: d, fill: fillEl, ref: e };
      }
      seen[e.id] = true;
      b.el.style.transform = "translate(" + Math.round(p.x) + "px," + Math.round(p.y) + "px)";
      var f = Math.max(0, e.hp / e.maxHp);
      b.fill.style.width = (f * 100).toFixed(1) + "%";
      b.fill.style.background = f > 0.5 ? "#5fbf4a" : f > 0.25 ? "#e0b030" : "#d04030";
    });
    Object.keys(ov.bars).forEach(function (id) {
      if (!seen[id]) { ov.bars[id].el.remove(); delete ov.bars[id]; }
    });
  }

  function updateTexts(rd, dt) {
    rd.ov.texts = rd.ov.texts.filter(function (t) {
      t.age += dt;
      if (t.age >= t.life) { t.el.remove(); return false; }
      var p = project(rd, t.x, t.y + t.age * 0.5, t.z);
      if (p) t.el.style.transform = "translate(" + Math.round(p.x) + "px," + Math.round(p.y) + "px)";
      t.el.style.opacity = String(Math.min(1, 2 * (1 - t.age / t.life)));
      return true;
    });
  }

  function updateSignal(rd, state) {
    var ov = rd.ov;
    var on = state.signal && state.signal.active > 0;
    if (on && !ov.signalEl) {
      ov.signalEl = el("ov-signal", "England expects that every man will do his duty");
      ov.layer.appendChild(ov.signalEl);
    } else if (!on && ov.signalEl) { ov.signalEl.remove(); ov.signalEl = null; }
  }

  function update(rd, state, view, dt, time) {
    var ov = rd.ov;
    placeLayer(rd);
    updateSites(rd, state, view);

    var h = view.buildType ? view.hover : null;
    var ok = false;
    if (h) {
      ok = EE.game.canBuild(state, view.buildType, h.c, h.r).ok;
      ov.hover.visible = true;
      ov.hover.position.set(h.c + 0.5, EE.world3d.heightAt(rd, h.c, h.r) + 0.025, h.r + 0.5);
      ov.hover.material.color.setHex(ok ? 0xfff4c8 : 0xe04040);
      showRing(rd, h.c + 0.5, h.r + 0.5, EE.towers.TOWER_TYPES[view.buildType].range, ok, view.buildType);
    } else {
      ov.hover.visible = false;
      var sel = view.selectedId && state.towers.find(function (t) { return t.id === view.selectedId; });
      if (sel) showRing(rd, sel.x, sel.y, sel.range, true, sel.type);
      else ov.ring.visible = false;
    }
    updateGhost(rd, state, view, h, ok);
    if (ov.raider) ov.raider.visible = state.enemies.some(function (e) { return e.raider; });

    updateLinks(rd, state, view, time);
    updateMast(rd, state, dt, time);
    updateBars(rd, state);
    updateTexts(rd, dt);
    updateSignal(rd, state);
    if (ov.banner && time > ov.bannerUntil) { ov.banner.remove(); ov.banner = null; }
  }

  var api = { init: init, dispose: dispose, handleEvents: handleEvents, update: update, project: project };
  (window.EE = window.EE || {}).overlay3d = api;
})();
