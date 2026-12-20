// effects3d.js: shot in flight and short-lived combat effects in 3D:
// muzzle flashes, smoke, splashes on a miss, splinters on a hit, bursts.
// Driven by state.events (see CLAUDE.md for the list). Phase 1 uses plain
// spheres and rings; the world-and-effects work replaces these with proper
// smoke, trails, fire and debris but keeps init / handleEvents / update.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  var SHOT_SIZE = { marines: 0.035, carronade: 0.07, victory: 0.065, longgun: 0.055, chainshot: 0.05 };

  var geo = null;
  function geos() {
    if (geo) return geo;
    geo = {
      ball: new THREE.SphereGeometry(1, 8, 6),
      puff: new THREE.IcosahedronGeometry(1, 0),
      ring: new THREE.RingGeometry(0.8, 1, 24).rotateX(-Math.PI / 2),
      chip: new THREE.BoxGeometry(1, 1, 1),
      splash: new THREE.CylinderGeometry(0.4, 1, 1, 10, 1, true)
    };
    Object.keys(geo).forEach(function (k) { geo[k].userData.shared = true; });
    return geo;
  }

  function init(rd) {
    geos();
    rd.fx = [];
    rd.shots = new Map(); // projectile object -> mesh
    rd.shotMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.4, metalness: 0.6 });
    rd.shotMat.userData.shared = true;
  }

  // An effect is a mesh with its own fading material and an update rule.
  function add(rd, geom, color, opts) {
    var m = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opts.opacity || 1, depthWrite: false, side: THREE.DoubleSide });
    if (opts.additive) m.blending = THREE.AdditiveBlending;
    var mesh = new THREE.Mesh(geom, m);
    mesh.position.set(opts.x, opts.y || 0, opts.z);
    mesh.scale.setScalar(opts.size || 0.1);
    rd.groups.effects.add(mesh);
    var fx = { mesh: mesh, age: -(opts.delay || 0), life: opts.life || 0.5, grow: opts.grow || 0, size: opts.size || 0.1,
      vx: opts.vx || 0, vy: opts.vy || 0, vz: opts.vz || 0, gravity: opts.gravity || 0, fade: opts.opacity || 1, kind: opts.kind };
    if (fx.age < 0) mesh.visible = false;
    rd.fx.push(fx);
    return fx;
  }

  function muzzle(rd, x, z, y, angle, big) {
    var dx = Math.cos(angle), dz = Math.sin(angle);
    add(rd, geo.ball, 0xffd27a, { x: x, z: z, y: y, size: big ? 0.12 : 0.07, life: 0.09, additive: true });
    add(rd, geo.puff, 0xe8e2d6, { x: x, z: z, y: y, size: big ? 0.12 : 0.07, grow: big ? 0.5 : 0.3, life: big ? 1.2 : 0.8, opacity: 0.75, vx: dx * 0.3, vz: dz * 0.3, vy: 0.15 });
  }

  function handleEvents(rd, events, state) {
    events.forEach(function (e) {
      switch (e.type) {
        case "fire": {
          var h = EE.world3d.heightAt(rd, Math.floor(e.x), Math.floor(e.y));
          if (e.side) {
            var nx = -Math.sin(e.heading) * e.side, nz = Math.cos(e.heading) * e.side;
            for (var k = -3; k <= 3; k++) {
              var bx = e.x + Math.cos(e.heading) * k * 0.15 + nx * 0.24, bz = e.y + Math.sin(e.heading) * k * 0.15 + nz * 0.24;
              var fx = add(rd, geo.puff, 0xe8e2d6, { x: bx, z: bz, y: 0.12, size: 0.08, grow: 0.4, life: 1.2, opacity: 0.7, vx: nx * 0.4, vz: nz * 0.4, vy: 0.1, delay: Math.abs(k) * 0.03 });
              add(rd, geo.ball, 0xffd27a, { x: bx, z: bz, y: 0.12, size: 0.06, life: 0.08, additive: true, delay: fx.age < 0 ? -fx.age : 0 });
            }
          } else {
            var reach = e.towerType === "longgun" ? 0.42 : 0.24;
            muzzle(rd, e.x + Math.cos(e.angle) * reach, e.y + Math.sin(e.angle) * reach, h + 0.2, e.angle, e.towerType !== "marines");
          }
          break;
        }
        case "hit":
          for (var i = 0; i < 5; i++) {
            var a = Math.random() * Math.PI * 2;
            add(rd, geo.chip, 0x8a5a2b, { x: e.x, z: e.y, y: 0.2, size: 0.03, life: 0.5, vx: Math.cos(a) * 0.8, vz: Math.sin(a) * 0.8, vy: 1.2, gravity: 4 });
          }
          break;
        case "miss":
          add(rd, geo.splash, 0xffffff, { x: e.x, z: e.y, y: 0.05, size: 0.08, grow: 0.25, life: 0.55, opacity: 0.8, kind: "splash" });
          break;
        case "burst":
          add(rd, geo.ring, e.towerType === "chainshot" ? 0xd8d0c0 : 0xffb050, { x: e.x, z: e.y, y: 0.1, size: (e.radius || 0.8) * 0.3, grow: (e.radius || 0.8) * 1.6, life: 0.45, opacity: 0.8 });
          break;
        case "sunk":
          add(rd, geo.ring, 0xffffff, { x: e.x, z: e.y, y: 0.06, size: 0.2, grow: 0.9, life: 1.4, opacity: 0.7 });
          break;
        case "build": case "upgrade": {
          var hh = EE.world3d.heightAt(rd, Math.floor(e.x), Math.floor(e.y));
          add(rd, geo.ring, 0xd9c08a, { x: e.x, z: e.y, y: hh + 0.02, size: 0.2, grow: 0.8, life: 0.5, opacity: 0.8 });
          break;
        }
      }
    });
  }

  // Shot in flight: one ball per projectile, lifted in an arc between gun and target.
  function syncShots(rd, state) {
    var seen = new Set();
    state.projectiles.forEach(function (p) {
      var mesh = rd.shots.get(p);
      if (!mesh) {
        mesh = new THREE.Mesh(geo.ball, rd.shotMat);
        mesh.scale.setScalar(SHOT_SIZE[p.towerType] || 0.04);
        mesh.userData.sx = p.x; mesh.userData.sy = p.y;
        mesh.userData.h0 = EE.world3d.heightAt(rd, Math.floor(p.x), Math.floor(p.y)) + 0.22;
        rd.shots.set(p, mesh);
        rd.groups.effects.add(mesh);
      }
      seen.add(p);
      var u = mesh.userData;
      var done = Math.hypot(p.x - u.sx, p.y - u.sy), left = Math.hypot(p.tx - p.x, p.ty - p.y);
      var f = done + left > 0 ? done / (done + left) : 1;
      mesh.position.set(p.x, u.h0 * (1 - f) + 0.15 * f + Math.sin(f * Math.PI) * (done + left) * 0.12, p.y);
    });
    rd.shots.forEach(function (mesh, p) {
      if (!seen.has(p)) { rd.groups.effects.remove(mesh); rd.shots.delete(p); }
    });
  }

  function update(rd, state, dt, time) {
    syncShots(rd, state);
    rd.fx = rd.fx.filter(function (fx) {
      fx.age += dt;
      var m = fx.mesh;
      if (fx.age < 0) return true;
      m.visible = true;
      if (fx.age >= fx.life) {
        rd.groups.effects.remove(m); m.material.dispose();
        return false;
      }
      var t = fx.age / fx.life;
      fx.vy -= fx.gravity * dt;
      m.position.x += fx.vx * dt; m.position.y += fx.vy * dt; m.position.z += fx.vz * dt;
      var s = fx.size + fx.grow * t;
      if (fx.kind === "splash") m.scale.set(s, 0.05 + Math.sin(t * Math.PI) * 0.35, s);
      else m.scale.setScalar(s);
      m.material.opacity = fx.fade * (1 - t);
      return true;
    });
  }

  var api = { init: init, handleEvents: handleEvents, update: update };
  (window.EE = window.EE || {}).effects3d = api;
})();
