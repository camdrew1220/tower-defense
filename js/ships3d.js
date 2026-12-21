// ships3d.js: the enemy ships at sea: how they sail, how they are battered,
// and how they go down. The models come from hulls3d; the wakes from wakes3d;
// fire, smoke and splashes from effects3d.
//
// Everything here only watches the game. A ship's place is always the game's
// own; what is drawn round it (heading, heel, damage, sinking) is worked out
// from its health, its id and the clock, never the other way about.
//
// Contract with render3d.js:
//   create(type, enemy, rd) -> THREE.Object3D, built facing +x.
//   update(obj, enemy, dt, time): render3d has already put obj at
//     (enemy.x, 0, enemy.y); turn, bob, heel and batter it here.
//   hit(obj, event): a shot struck her: she shudders.
//   frame(rd, state, dt, time): once per frame after the ships are synced.
//   sink(obj, dt, time) -> false once she is gone.
//   release(obj): hands her materials back for the next ship.
//   wounds(obj) -> [{ x, y, z, size }]: where fire and smoke come from.
// Heading: a game angle a (y down the map) faces (cos a, 0, sin a), which is
// rotation.y = -a.
// The pure helpers (nationFor, nightLevel, damageLook, sinkPlan, sinkPose) run
// in Node for the tests; everything else needs Three.js in the browser.
(function () {
  "use strict";
  var root = typeof window !== "undefined" ? window : {};

  // len, beam: hull size in tiles before SCALE. mastH: height of the tallest
  // masthead above the water (overlay3d puts health bars above it).
  var LOOK = {
    gunboat:  { len: 0.62, beam: 0.24, sail: 0xecdcb8, mastH: 0.54 },
    cutter:   { len: 0.55, beam: 0.18, sail: 0xfbf5e6, mastH: 0.68 },
    liner:    { len: 1.0,  beam: 0.34, sail: 0xf3e8cc, mastH: 0.95 },
    longboat: { len: 0.32, beam: 0.13, sail: 0xf1e8d0, mastH: 0 },
    raider:   { len: 0.66, beam: 0.2,  sail: 0xb8412c, mastH: 0.68 },
    flagship: { len: 1.3,  beam: 0.42, sail: 0xfbf0d6, mastH: 1.22 }
  };
  var SCALE = 1.25; // drawn a little larger than life so ships read from above

  // ---------------- pure helpers (also used by the tests) ----------------

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function ease(t) { t = clamp01(t); return t * t * (3 - 2 * t); }

  // A steady "random" number in 0..1 for the k-th choice about ship `seed`, so
  // two ships of a kind differ but each always looks the same.
  function pick(seed, k) {
    var h = (Math.imul((seed | 0) + 101, 374761393) + Math.imul(k + 17, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Whose flag a ship flies. Trafalgar mixes French and Spanish ships.
  function nationFor(battleId, id) {
    if (battleId === "copenhagen") return "denmark";
    if (battleId === "trafalgar") return (id || 0) % 3 === 1 ? "spain" : "france";
    return "france";
  }

  // How dark it is, 0 (day) to 1 (night). The world may set rd.night;
  // otherwise the Nile falls dark over the later waves.
  function nightLevel(battleId, state, worldNight) {
    if (typeof worldNight === "number" && !isNaN(worldNight)) return clamp01(worldNight);
    if (battleId !== "nile" || !state) return 0;
    var w = Math.max(0, state.waveIndex || 0) + (state.phase === "wave" ? 0.5 : 0);
    if (state.phase === "won" || state.phase === "lost") w = Math.max(w, 9);
    return clamp01((w - 3) / 5);
  }

  // How each type takes punishment. holes: most shot holes; hole: their size;
  // masts: how many she carries; fires: most fires aboard; list: heel at worst.
  var FRAME = {
    longboat: { holes: 2, hole: 0.014, masts: 0, fires: 0, list: 0.2 },
    gunboat:  { holes: 4, hole: 0.02, masts: 1, fires: 1, list: 0.17 },
    cutter:   { holes: 4, hole: 0.017, masts: 1, fires: 1, list: 0.17 },
    raider:   { holes: 5, hole: 0.018, masts: 2, fires: 1, list: 0.15 },
    liner:    { holes: 8, hole: 0.027, masts: 3, fires: 2, list: 0.13 },
    flagship: { holes: 8, hole: 0.034, masts: 3, fires: 3, list: 0.11 }
  };

  // What a ship looks like with this share of her health left. Clean above 75%;
  // then hurt climbs from 0 to 1.
  //   stage 0 intact, 1 light, 2 heavy, 3 critical
  //   falls: [{ mast 0-2, joint, angle }]: masts gone or going; joint 0 at the
  //   deck, 1 at the fighting top, 2 higher still
  function damageLook(frac, seed, type) {
    var F = FRAME[type] || FRAME.gunboat, f = clamp01(frac), hurt = clamp01((0.75 - f) / 0.75);
    var stage = f >= 0.75 ? 0 : f >= 0.5 ? 1 : f >= 0.25 ? 2 : 3, falls = [], side = pick(seed, 1) < 0.5 ? -1 : 1;
    if (F.masts === 1) {
      if (stage === 3) falls.push({ mast: 0, joint: 0, angle: side * (0.24 + 0.26 * pick(seed, 3)) });
    } else if (F.masts > 1) {
      var first = Math.floor(pick(seed, 2) * F.masts), next = (first + 1 + Math.floor(pick(seed, 4) * (F.masts - 1))) % F.masts;
      // A light upper mast is sprung at half health; when she is critical that
      // topmast comes right down, and another mast starts to go after it.
      if (stage === 3) {
        falls.push({ mast: first, joint: 1, angle: side * (1.25 + 0.6 * pick(seed, 6)) });
        if (f < 0.17 + 0.06 * pick(seed, 7)) falls.push({ mast: next, joint: pick(seed, 8) < 0.5 ? 0 : 1, angle: side * (0.35 + 0.3 * pick(seed, 9)) });
      } else if (f < 0.42 + 0.1 * pick(seed, 5)) falls.push({ mast: first, joint: 2, angle: side * (0.6 + 0.8 * pick(seed, 6)) });
    }
    return {
      stage: stage, hurt: hurt, side: side, falls: falls,
      holes: hurt > 0 ? Math.min(F.holes, Math.ceil(hurt * F.holes * 1.15)) : 0,
      fires: stage < 2 ? 0 : Math.min(F.fires, stage === 2 ? (pick(seed, 10) < 0.6 ? 1 : 0) : F.fires),
      list: side * F.list * (stage < 2 ? 0 : ease((hurt - 0.3) / 0.7)), low: hurt * 0.022
    };
  }

  // Seconds each type takes to go down.
  var SINK_TIME = { longboat: 0.95, gunboat: 1.2, cutter: 1.15, raider: 1.5, liner: 2.7, flagship: 3.7 };

  // Which way this ship goes down. burning: she was on fire.
  //   style: bow, stern, roll, breakup (small craft), wreck (burning), magazine
  function sinkPlan(type, seed, burning) {
    var r = pick(seed, 20), big = type === "liner" || type === "flagship", style;
    var dur = (SINK_TIME[type] || 1.2) * (0.92 + 0.16 * pick(seed, 21));
    if (big && r < (type === "flagship" ? 0.3 : 0.14)) style = "magazine"; // rare, so it stays a surprise
    else if (burning && pick(seed, 22) < 0.6) style = "wreck";
    else if (!big && r < 0.4) style = "breakup";
    else { r = pick(seed, 23); style = r < 0.36 ? "bow" : r < 0.72 ? "stern" : "roll"; }
    return { style: style, dur: dur, side: pick(seed, 1) < 0.5 ? -1 : 1, boom: style === "magazine" ? 0.14 : 0 };
  }

  // Where a sinking hull is, t seconds after she was sunk. roll and pitch in
  // radians; depth 0 afloat to 1 under; split: how far her halves have parted;
  // fall: how far the rest of her masts have gone over.
  function sinkPose(plan, t) {
    var f = clamp01(t / plan.dur), go = ease((f - 0.18) / 0.82), p = { roll: 0, pitch: 0, split: 0, f: f };
    p.depth = Math.pow(clamp01((f - 0.2) / 0.8), 1.7);
    p.fall = ease((f - 0.08) / 0.4);
    var lurch = Math.sin(clamp01(f / 0.22) * Math.PI) * 0.07;
    switch (plan.style) {
      case "bow": p.pitch = -0.62 * go; p.roll = 0.22 * go; break;
      case "stern": p.pitch = 0.58 * go; p.roll = 0.2 * go; break;
      case "roll": p.roll = 1.35 * ease((f - 0.05) / 0.7); p.pitch = 0.1 * go; break;
      case "breakup": p.split = 0.75 * ease((f - 0.05) / 0.75); p.roll = 0.3 * go; break;
      case "wreck": p.roll = 0.42 * go; p.pitch = -0.16 * go; p.depth = Math.pow(clamp01((f - 0.3) / 0.7), 1.5); break;
      case "magazine": p.split = f < plan.boom ? 0 : 0.6 * ease((f - plan.boom) / 0.6); p.roll = 0.25 * go; p.fall = f < plan.boom ? 0 : ease((f - plan.boom) / 0.2); break;
    }
    p.roll = (p.roll + lurch) * plan.side;
    p.done = t >= plan.dur;
    return p;
  }

  var api = {
    LOOK: LOOK, SCALE: SCALE, SINK_TIME: SINK_TIME, FRAME: FRAME, pick: pick,
    nationFor: nationFor, nightLevel: nightLevel, damageLook: damageLook, sinkPlan: sinkPlan, sinkPose: sinkPose
  };

  if (typeof THREE === "undefined") {
    // Node tests (or no WebGL): only the pure helpers.
    if (typeof module !== "undefined") module.exports = api;
    else (root.EE = root.EE || {}).ships3d = api;
    return;
  }

  var EE = root.EE, K = EE.modelkit3d, G = K.G;

  // ---------------- materials, one set per ship ----------------
  // A set is a few small uniforms; the compiled programs are shared. Sets go
  // back in a pool when a ship leaves, so a long battle makes no new ones.

  var pool = {};
  function takeSet(sail, flags, detail) {
    var key = sail + "|" + flags + "|" + detail, list = pool[key] || (pool[key] = []);
    var set = list.pop() || K.materials({ sail: sail, flags: flags, detail: detail });
    set.key = key;
    return set;
  }
  function release(obj) {
    var u = obj.userData;
    if (u.set && pool[u.set.key]) { pool[u.set.key].push(u.set); u.set = null; }
  }

  var glowMat = null;
  function lampGlow() {
    if (glowMat) return glowMat;
    var tex = K.canvasTex(64, 64, function (g, w) {
      var gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      gr.addColorStop(0, "rgba(255,230,160,1)"); gr.addColorStop(0.25, "rgba(255,190,90,0.55)"); gr.addColorStop(1, "rgba(255,150,40,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    });
    glowMat = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
    glowMat.userData.shared = true;
    return glowMat;
  }

  // ---------------- models ----------------

  function makeShip(type, enemy, rd) {
    var k = LOOK[type], id = enemy ? enemy.id || 0 : 0, nation = nationFor(rd && rd.battleId, id), high = !rd || rd.quality !== "low";
    var p = EE.hulls3d.parts(type, nation, k), set = takeSet(k.sail, type === "raider" ? "raider" : nation, high);
    var g = new THREE.Group(), body = new THREE.Group(); // g turns; body bobs, pitches, heels and sinks
    g.add(body);
    var mesh = function (geo, mat, shadow) {
      var m = new THREE.Mesh(geo, mat);
      m.castShadow = !!shadow; m.receiveShadow = !!shadow; if (shadow) m.customDepthMaterial = set.depth;
      body.add(m); return m;
    };
    mesh(p.solid, set.paint, true);
    var fine = p.fine ? mesh(p.fine, set.paint, false) : null;
    var sails = p.sails ? mesh(p.sails, set.sail, true) : null;
    if (sails) sails.receiveShadow = false; // sails shading each other turned them grey
    if (p.flags) mesh(p.flags, set.flag, false);
    if (p.rope) body.add(new THREE.LineSegments(p.rope, set.rope));
    var glow = new THREE.Sprite(lampGlow());
    glow.position.fromArray(p.lamp); glow.scale.setScalar(0.16 + k.len * 0.28); glow.visible = false;
    body.add(glow);
    var oars = null;
    if (p.oar) {
      oars = new THREE.InstancedMesh(p.oar, set.paint, p.spec.oars * 2);
      oars.castShadow = true; oars.frustumCulled = false;
      body.add(oars);
    }
    g.userData = { body: body, look: k, type: type, parts: p, set: set, fine: fine, sails: sails, glow: glow, oars: oars, seed: id, frac: 1, hurt: 0, falls: [0, 0, 0], shake: 0, shakeV: 0 };
    freshDamage(g);
    if (oars) poseOars(g, 0, 0);
    return g;
  }

  // Sets the uniforms for an undamaged ship, and lays out where she will be hit.
  function freshDamage(obj) {
    var u = obj.userData, D = u.set.D, F = FRAME[u.type], S = u.parts.S, h = u.parts.spec.hull, seed = u.seed, i;
    D.uHurt.value = D.uTorn.value = D.uChar.value = D.uSplit.value = 0;
    D.uSeed.value = pick(seed, 30) * 40;
    u.wounds = []; u.holeAt = [];
    for (i = 0; i < 8; i++) {
      // Two in every eight land on deck, the rest along both sides.
      var deck = i % 4 === 3, t = 0.14 + 0.74 * ((i * 0.381 + pick(seed, 40 + i) * 0.3) % 1), sd = i % 2 ? 1 : -1;
      if (pick(seed, 60) < 0.5) sd = -sd;
      var y = deck ? S.deckY(t) : h.free * (0.3 + 0.55 * pick(seed, 50 + i)), x = S.x(t), z = deck ? (pick(seed, 70 + i) - 0.5) * h.beam * 0.5 : sd;
      u.holeAt.push({ x: x, y: y, z: z, r: F.hole * (0.8 + 0.5 * pick(seed, 80 + i)) });
      u.wounds.push({ x: x, y: deck ? y + 0.01 : S.deckY(t) + 0.01, z: deck ? z : sd * h.beam * 0.28, size: 0.7 + 0.6 * pick(seed, 90 + i) });
      D.uHoles.value[i].set(0, 0, 0, 0);
    }
    // Fires start on deck first.
    u.wounds.sort(function (a, b) { return Math.abs(a.z) - Math.abs(b.z); });
    for (i = 0; i < 3; i++) D.uFall.value[i].set(0, 0, 0, 0);
    u.falls = [0, 0, 0];
  }

  // Oars sweep fore and aft together and dip into the water on the pull.
  // Shot away oars trail or are gone.
  var oM = new THREE.Matrix4(), oQ = new THREE.Quaternion(), oE = new THREE.Euler(), oP = new THREE.Vector3(), oS = new THREE.Vector3();
  function poseOars(obj, time, hurt) {
    var u = obj.userData, oars = u.oars, n = oars.count / 2, ph = time * 4.6 + u.seed * 0.9, S = u.parts.S;
    for (var i = 0; i < n; i++) [1, -1].forEach(function (sd, k) {
      var j = i * 2 + k, lost = hurt > 0.3 && pick(u.seed, 100 + j) < (hurt - 0.2) * 0.8, late = (pick(u.seed, 110 + j) - 0.5) * (0.15 + hurt * 2.2);
      var sweep = Math.sin(ph + late) * 0.5, lift = Math.max(-0.35, Math.cos(ph + late)) * 0.2;
      oE.set(0.3 - lift, sd > 0 ? sweep : Math.PI - sweep, 0, "YXZ");
      var x = -0.072 + i * 0.056;
      oM.compose(oP.set(x, S.top(S.tOf(x)) + 0.004, sd * S.z(S.tOf(x), 1)), oQ.setFromEuler(oE), oS.setScalar(lost ? 0.0001 : 1));
      oars.setMatrixAt(j, oM);
    });
    oars.instanceMatrix.needsUpdate = true;
  }

  // One builder per ship type (render3d compiles them all before a battle).
  var MODELS = {};
  Object.keys(LOOK).forEach(function (t) { MODELS[t] = function (enemy, rd) { return makeShip(t, enemy, rd); }; });

  function create(type, enemy, rd) {
    var obj = (MODELS[type] || MODELS.gunboat)(enemy, rd);
    obj.scale.setScalar(SCALE);
    return obj;
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function seaAt(x, z, time) {
    var w = EE.world3d;
    return w && w.seaHeight ? w.seaHeight(x, z, time) : 0;
  }

  // The way she points: along the chord of her route from stern to bow, so she
  // starts to swing before a corner and straightens after it, while her middle
  // stays exactly where the game has her.
  function chordHeading(enemy, half) {
    var m = EE.map, p = enemy.path;
    if (!p || !m || !m.positionAt) return null;
    var a = m.positionAt(p, Math.max(0, enemy.dist - half)), b = m.positionAt(p, Math.min(p.length, enemy.dist + half));
    var dx = b.x - a.x, dy = b.y - a.y;
    return dx * dx + dy * dy < 1e-6 ? enemy.angle : Math.atan2(dy, dx);
  }

  function update(obj, enemy, dt, time) {
    var u = obj.userData, k = u.look, seed = u.seed;
    G.uTime.value = time;
    var chord = chordHeading(enemy, k.len * SCALE * 0.55 + 0.14), want = chord === null ? enemy.angle : chord;
    if (u.heading === undefined) u.heading = want;
    var diff = wrapAngle(want - u.heading);
    var turn = chord === null ? diff * Math.min(1, dt * 5) : diff * Math.min(1, dt * 14);
    u.heading = wrapAngle(u.heading + turn);
    obj.rotation.y = -u.heading;

    // Ride the swell: sample the sea at bow, stern and both sides.
    var fx = Math.cos(u.heading), fz = Math.sin(u.heading), sx = -fz, sz = fx;
    var hl = k.len * SCALE * 0.45, hb = k.beam * SCALE * 0.6, x = obj.position.x, z = obj.position.z, s1 = pick(seed, 11) * 6.28, s2 = pick(seed, 12) * 6.28;
    var hBow = seaAt(x + fx * hl, z + fz * hl, time), hStern = seaAt(x - fx * hl, z - fz * hl, time);
    var hS = seaAt(x + sx * hb, z + sz * hb, time), hP = seaAt(x - sx * hb, z - sz * hb, time);
    var small = 1.45 - Math.min(1.1, k.len), pace = 1.9 - Math.min(1.1, k.len) * 0.75; // small boats toss more, and quicker
    pace *= 0.9 + 0.2 * pick(seed, 13);

    batter(u, enemy, dt);

    // Lean into the turn, heel a little to the breeze, and shudder when struck.
    var lean = dt > 0 ? Math.max(-0.2, Math.min(0.2, -turn / dt * 0.14 * (0.6 + k.len * 0.5))) : u.lean || 0;
    u.lean = (u.lean || 0) + (lean - (u.lean || 0)) * Math.min(1, dt * 3.5);
    u.shakeV += (-u.shake * 90 - u.shakeV * 9) * Math.min(0.05, dt);
    u.shake += u.shakeV * Math.min(0.05, dt);
    var body = u.body, heel = u.sails ? 0.035 : 0;
    body.position.y = (hBow + hStern + hS + hP) / 4 / SCALE + Math.sin(time * pace + s1) * 0.0065 * small - (u.low || 0);
    body.rotation.x = Math.atan2(hP - hS, hb * 2) * 0.9 + Math.sin(time * pace * 0.8 + s2) * 0.036 * small + u.lean + heel + (u.list || 0) + u.shake;
    body.rotation.z = Math.atan2(hBow - hStern, hl * 2) * 0.9 + Math.sin(time * pace * 0.62 + s1 * 0.7) * 0.021 * small - Math.abs(u.list || 0) * 0.12;

    if (u.oars) poseOars(obj, time, u.hurt);

    // Speed through the water, for the wake.
    if (u.lastX !== undefined && dt > 0) u.speed = Math.hypot(x - u.lastX, z - u.lastZ) / dt;
    else if (u.speed === undefined) u.speed = 0;
    u.lastX = x; u.lastZ = z;
  }

  // Brings her looks towards what her health says, over a moment, so a heavy
  // blow is seen to land rather than switching the picture.
  function batter(u, enemy, dt) {
    var D = u.set.D;
    u.frac = enemy.maxHp ? enemy.hp / enemy.maxHp : 1;
    var L = damageLook(u.frac, u.seed, u.type), step = Math.min(1, dt * 3);
    u.stage = L.stage; u.fires = L.fires;
    u.burning = (enemy.burnTimer || 0) > 0;
    u.hurt += (L.hurt - u.hurt) * step;
    if (Math.abs(L.hurt - u.hurt) < 0.002) u.hurt = L.hurt;
    u.list = (u.list || 0) + (L.list - (u.list || 0)) * step * 0.6;
    u.low = (u.low || 0) + (L.low - (u.low || 0)) * step * 0.6;
    D.uHurt.value = u.hurt;
    D.uTorn.value += (((enemy.slowTimer || 0) > 0 ? 1 : 0) - D.uTorn.value) * Math.min(1, dt * 6); // chain shot, until the sails are mended
    D.uChar.value += ((u.burning ? 1 : L.stage === 3 ? 0.5 : 0) - D.uChar.value) * Math.min(1, dt * 1.5);
    for (var i = 0; i < u.holeAt.length; i++) {
      var h = u.holeAt[i], H = D.uHoles.value[i], r = i < L.holes ? h.r : 0;
      H.set(h.x, h.y, h.z, H.w + (r - H.w) * Math.min(1, dt * 9));
    }
    u.fallPlan = L.falls;
    L.falls.forEach(function (f) { topple(u, f, u.falls[f.mast] + (f.angle - u.falls[f.mast]) * Math.min(1, dt * 2.4)); });
  }

  // Leans mast f.mast over by `angle` at the joint f.joint.
  function topple(u, f, angle) {
    var m = u.parts.masts[f.mast];
    if (!m) return;
    u.falls[f.mast] = angle;
    var y = m.breaks[f.joint], away = (pick(u.seed, 14 + f.mast) - 0.5) * 1.1; // not straight abeam
    u.set.D.uFall.value[f.mast].set(m.x, y, away, angle);
  }

  var BLOW = { marines: 0, chainshot: 0.25, carronade: 0.8, longgun: 0.9, victory: 1.15, fireship: 1.3 };
  function hit(obj, e) {
    var u = obj.userData, b = BLOW[e.towerType] || 0;
    if (!b) return;
    var size = 0.55 / (0.35 + u.look.len);
    u.shakeV += (pick(Math.round(e.x * 50 + e.y * 90), 1) < 0.5 ? -1 : 1) * b * size * 0.55;
    u.shakeV = Math.max(-1.4, Math.min(1.4, u.shakeV));
  }

  // Where smoke and fire come from, in the model's own (unscaled) axes.
  function wounds(obj) { return obj.userData.wounds; }

  // ---------------- going down ----------------

  function sink(obj, dt, time) {
    var u = obj.userData, k = u.look, D = u.set.D;
    if (!u.plan) { u.plan = sinkPlan(u.type, u.seed, u.burning); u.sinkAge = 0; u.from = { x: u.body.rotation.x, z: u.body.rotation.z, y: u.body.position.y }; }
    u.sinkAge += dt;
    var p = sinkPose(u.plan, u.sinkAge), b = u.body, w = Math.min(1, u.sinkAge * 5);
    u.pose = p;
    var sea = seaAt(obj.position.x, obj.position.z, time) / SCALE, deep = k.beam * 0.9 + k.mastH * 0.5 + Math.abs(Math.sin(p.pitch)) * k.len * 0.55 + 0.1;
    b.rotation.x = u.from.x * (1 - w) + p.roll + (u.list || 0) * w;
    b.rotation.z = u.from.z * (1 - w) + p.pitch;
    b.position.y = u.from.y * (1 - w) + sea * w - p.depth * deep;
    b.visible = !p.done;
    D.uSplit.value = p.split;
    D.uHurt.value = Math.min(1, D.uHurt.value + dt * 1.6);
    D.uChar.value = u.burning || u.plan.style === "magazine" ? 1 : D.uChar.value;
    for (var i = 0; i < u.parts.masts.length; i++) {
      var was = u.falls[i], plan = (u.fallPlan || []).filter(function (f) { return f.mast === i; })[0];
      var over = u.plan.side * (0.75 + 0.8 * pick(u.seed, 120 + i)), late = clamp01(p.fall * 1.5 - i * 0.2 * pick(u.seed, 125));
      topple(u, { mast: i, joint: plan ? plan.joint : pick(u.seed, 130 + i) < 0.6 ? 0 : 1 }, Math.abs(was) > Math.abs(over * late) ? was : over * late);
    }
    if (u.oars) u.oars.visible = p.f < 0.25;
    u.glow.visible = false;
    // She drifts on a little as she goes.
    var drift = (u.speed || 0) * 0.35 * Math.max(0, 1 - p.f * 1.6) * dt;
    obj.position.x += Math.cos(u.heading || 0) * drift; obj.position.z += Math.sin(u.heading || 0) * drift;
    return !p.done;
  }

  // ---------------- per frame ----------------

  function frame(rd, state, dt, time) {
    G.uTime.value = time;
    var night = nightLevel(rd.battleId, state, rd.env && typeof rd.env.night === "number" ? rd.env.night : rd.night);
    G.uNight.value = night;
    lampGlow().opacity = night * 0.95;
    if (rd.env && rd.env.wind) G.uWind.value.set(rd.env.wind.x, rd.env.wind.z);
    // Rigging and small fittings come in as the camera draws near.
    var close = rd.cam ? rd.cam.cur.zoom : 1, fine = rd.quality !== "low" && close < 1.05;
    G.uRope.value = rd.quality === "low" ? 0.3 : Math.max(0.28, Math.min(0.85, 1.25 - close * 0.9));
    var each = function (obj) { var u = obj.userData; if (u.fine) u.fine.visible = fine; if (u.glow && !u.plan) u.glow.visible = night > 0.03; };
    Object.keys(rd.ships).forEach(function (id) { each(rd.ships[id]); });
    if (EE.wakes3d) EE.wakes3d.frame(rd, dt, time);
  }

  api.MODELS = MODELS;
  api.create = create; api.update = update; api.hit = hit; api.sink = sink; api.release = release; api.frame = frame; api.wounds = wounds;
  EE.ships3d = api;
})();
