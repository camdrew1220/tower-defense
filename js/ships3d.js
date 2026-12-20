// ships3d.js: 3D models for the enemy ships, and how they move and sink.
// Phase 1 models are simple placeholders: a hull, masts and flat sails,
// sized and coloured by type so each reads differently. The ships work
// replaces the insides of the builders in MODELS.
//
// Contract with render3d.js:
//   create(type, enemy) -> THREE.Object3D, built facing +x (bow along +x).
//   update(obj, enemy, dt, time): render3d has already set obj.position
//     to (enemy.x, 0, enemy.y); turn, bob and lean it here.
//   sink(obj, dt, time) -> false once the wreck is gone (then removed).
// Heading: a 2D game angle a (atan2 of dy, dx with y down the map) faces
// along (cos a, 0, sin a) in the world, which is rotation.y = -a.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  // len and beam in tiles; masts: count; sail and flag colours.
  var LOOK = {
    gunboat:  { len: 0.62, beam: 0.24, hull: 0x6b4423, masts: 1, sail: 0xf4ecd6, flag: 0x2a4fa8, mastH: 0.45 },
    cutter:   { len: 0.55, beam: 0.18, hull: 0x7a5530, masts: 1, sail: 0xffffff, flag: 0x2a4fa8, mastH: 0.55, foreAft: true },
    liner:    { len: 1.0,  beam: 0.34, hull: 0x3f2713, masts: 3, sail: 0xf4ecd6, flag: 0xffffff, mastH: 0.8, band: 0xd8b04a },
    longboat: { len: 0.32, beam: 0.13, hull: 0x8a6238, masts: 0, sail: 0xf4ecd6, flag: 0x2a4fa8, mastH: 0 },
    raider:   { len: 0.66, beam: 0.2,  hull: 0x2e2a26, masts: 2, sail: 0xb5452e, flag: 0x111111, mastH: 0.6, foreAft: true },
    flagship: { len: 1.3,  beam: 0.42, hull: 0x2b1a0c, masts: 3, sail: 0xfff6e0, flag: 0xd03030, mastH: 1.0, band: 0xe0c050 }
  };

  var SCALE = 1.25; // drawn a little larger than life so ships read from above

  var shared = {};
  function sharedMat(key, make) {
    if (!shared[key]) { shared[key] = make(); shared[key].userData.shared = true; }
    return shared[key];
  }
  function std(color, extra) {
    return sharedMat("std" + color + (extra ? "d" : ""), function () {
      return new THREE.MeshStandardMaterial({ color: color, roughness: 0.8, flatShading: true, side: extra ? THREE.DoubleSide : THREE.FrontSide });
    });
  }

  function placeholder(type) {
    var k = LOOK[type] || LOOK.gunboat;
    var g = new THREE.Group();
    var body = new THREE.Group(); // bobs and leans; g turns
    g.add(body);

    // Hull: a box with a pointed bow.
    var hullGeo = new THREE.BoxGeometry(k.len * 0.8, k.beam * 0.7, k.beam);
    var hull = new THREE.Mesh(hullGeo, std(k.hull));
    hull.position.set(-k.len * 0.08, 0.02, 0);
    var bowGeo = new THREE.ConeGeometry(k.beam / 2, k.len * 0.32, 4);
    bowGeo.rotateZ(-Math.PI / 2); bowGeo.rotateX(Math.PI / 4);
    var bow = new THREE.Mesh(bowGeo, std(k.hull));
    bow.scale.set(1, 0.7, 1);
    bow.position.set(k.len * 0.47, 0.02, 0);
    body.add(hull); body.add(bow);
    if (k.band) {
      var band = new THREE.Mesh(new THREE.BoxGeometry(k.len * 0.8 + 0.01, k.beam * 0.12, k.beam + 0.01), std(k.band));
      band.position.set(-k.len * 0.08, 0.06, 0);
      body.add(band);
    }
    var deck = new THREE.Mesh(new THREE.BoxGeometry(k.len * 0.78, 0.01, k.beam * 0.9), std(0xa77b4f));
    deck.position.set(-k.len * 0.08, 0.02 + k.beam * 0.35, 0);
    body.add(deck);

    // Masts and sails.
    var deckY = 0.02 + k.beam * 0.35;
    for (var i = 0; i < k.masts; i++) {
      var x = k.masts === 1 ? 0.02 : (i / (k.masts - 1) - 0.5) * k.len * 0.62;
      var h = k.mastH * (k.masts === 3 && i !== 1 ? 0.85 : 1);
      var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, h, 5), std(0x4a3220));
      mast.position.set(x, deckY + h / 2, 0);
      body.add(mast);
      var sailW = k.foreAft ? k.len * 0.4 : k.beam * 1.5;
      var sail = new THREE.Mesh(new THREE.PlaneGeometry(k.foreAft ? sailW : 0.02 + sailW, h * 0.62), std(k.sail, true));
      if (k.foreAft) sail.position.set(x - sailW / 2, deckY + h * 0.45, 0);
      else { sail.rotation.y = Math.PI / 2; sail.position.set(x, deckY + h * 0.55, 0); }
      sail.castShadow = true;
      body.add(sail);
    }
    if (k.masts) {
      var flag = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.08), std(k.flag, true));
      var top = k.mastH + deckY;
      flag.position.set((k.masts === 1 ? 0.02 : -k.len * 0.31) - 0.07, top - 0.02, 0);
      body.add(flag);
    } else {
      // Longboat: oars as a thin plank across the beam.
      var oars = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, k.beam * 2.4), std(0xc9a46b));
      oars.position.set(0, 0.06, 0);
      body.add(oars);
    }
    body.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
    g.userData.body = body;
    g.userData.look = k;
    return g;
  }

  // One builder per ship type. A builder returns a group facing +x whose
  // userData.body is the part that bobs and leans.
  var MODELS = {};
  Object.keys(LOOK).forEach(function (t) { MODELS[t] = function () { return placeholder(t); }; });

  function create(type, enemy) {
    var build = MODELS[type] || MODELS.gunboat;
    var obj = build(enemy);
    obj.scale.setScalar(SCALE);
    return obj;
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function update(obj, enemy, dt, time) {
    var u = obj.userData;
    var diff = wrapAngle(enemy.angle - u.heading);
    var turn = Math.min(1, dt * 5);
    u.heading = wrapAngle(u.heading + diff * turn);
    obj.rotation.y = -u.heading;
    var seed = enemy.id * 1.7;
    var body = u.body;
    body.position.y = EE.world3d.seaHeight(enemy.x, enemy.y, time) + Math.sin(time * 2 + seed) * 0.01;
    body.rotation.x = Math.sin(time * 1.6 + seed) * 0.05 + Math.max(-0.2, Math.min(0.2, diff * 0.4)); // roll and lean into turns
    body.rotation.z = Math.sin(time * 1.2 + seed * 0.7) * 0.03; // pitch
  }

  // A sunk ship lists, settles and slips under, then is removed.
  function sink(obj, dt, time) {
    var u = obj.userData;
    u.sinkAge = (u.sinkAge || 0) + dt;
    var t = u.sinkAge;
    var body = u.body;
    body.rotation.x = Math.min(0.9, t * 0.6);
    body.rotation.z = Math.min(0.35, t * 0.2);
    body.position.y = -Math.max(0, t - 0.4) * 0.35;
    return t < 2.6;
  }

  var api = { MODELS: MODELS, LOOK: LOOK, create: create, update: update, sink: sink };
  (window.EE = window.EE || {}).ships3d = api;
})();
