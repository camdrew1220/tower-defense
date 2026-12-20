// towers3d.js: 3D models for the batteries and HMS Victory.
// Phase 1 models are placeholders: a stone base, a coloured marker and a
// gun that turns to aim and kicks back when it fires. Each level adds a
// ring of stone so upgrades read at a glance. The batteries work replaces
// the builders in MODELS (one per battery type and level).
//
// Contract with render3d.js:
//   create(tower) -> THREE.Object3D built at the origin; render3d places it
//     at (tower.x, ground height, tower.y). Rebuilt when tower.level changes.
//     userData.gun (optional) is turned to tower.angle by update().
//   update(obj, tower, dt, time): aim and recoil.
//   ghost(type) -> a see-through copy for the build preview (overlay3d uses it).
// Angles: a 2D game angle a faces (cos a, 0, sin a): rotation.y = -a.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  var LOOK = {
    marines:   { colour: 0xb22222, gun: 0x333333, barrel: 0.22, bore: 0.025 },
    carronade: { colour: 0x2b2b2b, gun: 0x1f1f1f, barrel: 0.2,  bore: 0.06 },
    chainshot: { colour: 0x8a6d3b, gun: 0x2b2b2b, barrel: 0.26, bore: 0.045 },
    longgun:   { colour: 0x24466e, gun: 0x222222, barrel: 0.46, bore: 0.045 }
  };

  var shared = {};
  function mat(color, opts) {
    var key = color + JSON.stringify(opts || {});
    if (!shared[key]) {
      shared[key] = new THREE.MeshStandardMaterial(Object.assign({ color: color, roughness: 0.85, flatShading: true }, opts || {}));
      shared[key].userData.shared = true;
    }
    return shared[key];
  }

  function battery(tower) {
    var k = LOOK[tower.type] || LOOK.marines;
    var level = tower.level || 1;
    var g = new THREE.Group();
    // Stone base, a tier taller and wider each level.
    for (var i = 0; i < level; i++) {
      var r = 0.42 - i * 0.07, h = 0.08;
      var tier = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.02, h, 8), mat(i % 2 ? 0x9a948a : 0x8a8478));
      tier.position.y = h / 2 + i * h;
      g.add(tier);
    }
    var top = level * 0.08;
    // Coloured marker post so each battery type reads at a glance.
    var post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.08), mat(k.colour));
    post.position.set(-0.24, top + 0.11, -0.24);
    g.add(post);
    // The gun: a carriage that turns, holding a barrel that recoils.
    var gun = new THREE.Group();
    gun.position.y = top + 0.06;
    var carriage = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.16), mat(0x6b4423));
    gun.add(carriage);
    var barrelGeo = new THREE.CylinderGeometry(k.bore * 0.8, k.bore, k.barrel, 8);
    barrelGeo.rotateZ(-Math.PI / 2);
    barrelGeo.translate(k.barrel / 2 - 0.04, 0, 0);
    var barrel = new THREE.Mesh(barrelGeo, mat(k.gun, { metalness: 0.5, roughness: 0.5 }));
    barrel.position.y = 0.06;
    gun.add(barrel);
    g.add(gun);
    g.userData.gun = gun;
    g.userData.barrel = barrel;
    g.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  // HMS Victory placeholder: a big three-masted hull moored along the channel.
  function victory(tower) {
    var g = new THREE.Group();
    var body = new THREE.Group();
    g.add(body);
    var len = 1.3, beam = 0.42;
    var hull = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, beam), mat(0x2b1a0c));
    hull.position.y = 0.05; body.add(hull);
    var band = new THREE.Mesh(new THREE.BoxGeometry(len + 0.01, 0.06, beam + 0.01), mat(0xe0b040));
    band.position.y = 0.1; body.add(band);
    for (var i = 0; i < 3; i++) {
      var x = (i - 1) * 0.42, h = i === 1 ? 1.05 : 0.9;
      var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.022, h, 5), mat(0x4a3220));
      mast.position.set(x, 0.2 + h / 2, 0); body.add(mast);
      var sail = new THREE.Mesh(new THREE.PlaneGeometry(0.62, h * 0.5), mat(0xfff6e0, { side: THREE.DoubleSide }));
      sail.rotation.y = Math.PI / 2; sail.position.set(x, 0.25 + h * 0.5, 0); body.add(sail);
    }
    var ensign = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.12), mat(0xffffff, { side: THREE.DoubleSide }));
    ensign.position.set(-len / 2 - 0.08, 0.5, 0); body.add(ensign);
    // One stripe of gun-port tiers per level along each side.
    var lvl = tower.level || 1;
    for (var t = 0; t < lvl; t++) {
      [-1, 1].forEach(function (side) {
        var row = new THREE.Mesh(new THREE.BoxGeometry(len * 0.85, 0.025, 0.01), mat(0x111111));
        row.position.set(0, 0.0 + t * 0.06, side * (beam / 2 + 0.006)); body.add(row);
      });
    }
    g.rotation.y = -(tower.heading || 0);
    g.userData.body = body;
    g.userData.ship = true;
    g.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
    return g;
  }

  // One builder per battery type; each gets the tower (type, level, heading).
  var MODELS = {
    marines: battery, carronade: battery, chainshot: battery, longgun: battery,
    victory: victory
  };

  function create(tower) {
    var build = MODELS[tower.type] || battery;
    return build(tower);
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function update(obj, tower, dt, time) {
    var u = obj.userData;
    if (u.ship) {
      u.body.position.y = EE.world3d.seaHeight(tower.x, tower.y, time);
      u.body.rotation.x = Math.sin(time * 1.1 + tower.id) * 0.03;
      return;
    }
    if (!u.gun) return;
    if (u.aim === undefined) u.aim = tower.angle;
    u.aim = wrapAngle(u.aim + wrapAngle(tower.angle - u.aim) * Math.min(1, dt * 12));
    u.gun.rotation.y = -u.aim;
    // Recoil: kick back when the reload restarts, then roll forward.
    if (u.lastCooldown !== undefined && tower.cooldown > u.lastCooldown + 0.05) u.kick = 1;
    u.lastCooldown = tower.cooldown;
    u.kick = Math.max(0, (u.kick || 0) - dt * 4);
    if (u.barrel) u.barrel.position.x = -u.kick * 0.06;
  }

  // A see-through model for the build preview.
  function ghost(type, heading) {
    var obj = create({ type: type, level: 1, angle: -Math.PI / 2, heading: heading || 0, id: 0 });
    obj.traverse(function (o) {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      o.material.userData.shared = false;
      o.material.transparent = true; o.material.opacity = 0.55; o.material.depthWrite = false;
      o.castShadow = false;
    });
    if (obj.userData.gun) obj.userData.gun.rotation.y = Math.PI / 2;
    return obj;
  }

  var api = { MODELS: MODELS, LOOK: LOOK, create: create, update: update, ghost: ghost };
  (window.EE = window.EE || {}).towers3d = api;
})();
