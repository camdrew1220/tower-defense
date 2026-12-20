// overlay3d.js: what the 3D view shows on top of the battle:
//   - in the scene (rd.groups.markers): build-site outlines while a battery
//     is picked, the hovered tile, a range ring, the ghost battery, and the
//     Raider shortcut while a Raider is afloat;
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
      sitesKey: "", sites: null, hover: null, ring: null, ghost: null, ghostKey: "", raider: null
    };
    buildMarkers(rd);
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

  function showRing(rd, x, y, range, ok) {
    var ring = rd.ov.ring;
    ring.visible = true;
    ring.position.set(x, EE.world3d.heightAt(rd, Math.floor(x), Math.floor(y)) + 0.03, y);
    ring.scale.set(range, 1, range);
    var col = ok ? 0xfff4c8 : 0xe04040;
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
    }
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
      showRing(rd, h.c + 0.5, h.r + 0.5, EE.towers.TOWER_TYPES[view.buildType].range, ok);
    } else {
      ov.hover.visible = false;
      var sel = view.selectedId && state.towers.find(function (t) { return t.id === view.selectedId; });
      if (sel) showRing(rd, sel.x, sel.y, sel.range, true);
      else ov.ring.visible = false;
    }
    updateGhost(rd, state, view, h, ok);
    if (ov.raider) ov.raider.visible = state.enemies.some(function (e) { return e.raider; });

    updateBars(rd, state);
    updateTexts(rd, dt);
    updateSignal(rd, state);
    if (ov.banner && time > ov.bannerUntil) { ov.banner.remove(); ov.banner = null; }
  }

  var api = { init: init, dispose: dispose, handleEvents: handleEvents, update: update, project: project };
  (window.EE = window.EE || {}).overlay3d = api;
})();
