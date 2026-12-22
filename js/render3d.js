// render3d.js: the 3D battle view (Three.js). Reads game state, never changes it.
// This is the core: it owns the WebGL renderer, scene, camera and the
// per-frame sync of ships and batteries, and hands the rest to its parts:
//   world3d (sea, land, light), ships3d and towers3d (models, built from
//   modelkit3d and hulls3d), wakes3d,
//   effects3d (shot, smoke, splashes), exit3d (the fort and chain where
//   ships escape), overlay3d (health bars, text,
//   build markers and range rings), camera3d (zoom, turn, reset).
// World units are tiles: world x = tile x, world z = tile y, y is up,
// sea level is y = 0 and land tops are at world3d.heightAt(c, r).
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  var QUALITY_KEY = "ee.graphics";

  function loadQuality() {
    try { return localStorage.getItem(QUALITY_KEY) === "low" ? "low" : "high"; } catch (e) { return "high"; }
  }
  function saveQuality(q) {
    try { localStorage.setItem(QUALITY_KEY, q === "low" ? "low" : "high"); } catch (e) { /* private mode */ }
  }

  // Asked once and remembered. Settings asks on every step of a slider, and
  // each probe was a live context: enough of them and the browser drops the
  // battle's own.
  var available = null;
  function webglAvailable() {
    if (typeof window.THREE === "undefined") return false;
    if (available !== null) return available;
    try {
      var c = document.createElement("canvas");
      var gl = window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"));
      available = !!gl;
      var ext = gl && gl.getExtension("WEBGL_lose_context");
      if (ext) ext.loseContext();
    } catch (e) { available = false; }
    return available;
  }

  // One WebGL renderer per canvas, reused for every battle (browsers allow
  // only a few live WebGL contexts).
  function glFor(canvas) {
    if (canvas._eeGL) return canvas._eeGL;
    var gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    canvas._eeGL = gl;
    return gl;
  }

  function create(canvas, map, opts) {
    opts = opts || {};
    var quality = opts.quality || loadQuality();
    var gl = glFor(canvas);
    gl.shadowMap.enabled = quality === "high";

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(36, map.cols / map.rows, 0.1, 300);
    var rd = {
      kind: "3d", canvas: canvas, gl: gl, scene: scene, camera: camera, map: map,
      battleId: map.id, quality: quality, time: 0, width: 0, height: 0,
      groups: {}, ships: {}, towers: {}, sinking: []
    };
    ["world", "ships", "towers", "effects", "markers"].forEach(function (n) {
      var g = new THREE.Group(); g.name = n; rd.groups[n] = g; scene.add(g);
    });
    rd.cam = EE.camera3d.create(rd, canvas);
    EE.world3d.build(rd);
    EE.effects3d.init(rd);
    EE.overlay3d.init(rd);
    EE.route3d.init(rd);
    EE.exit3d.init(rd);
    resize(rd);
    EE.camera3d.update(rd.cam, 1);
    prewarm(rd);
    return rd;
  }

  // Compiles the shaders of every ship and battery model before the battle
  // starts. Otherwise the first Gunboat or the first upgraded fort compiles
  // its shaders mid-wave, which showed as a 100+ ms hitch in testing.
  function prewarm(rd) {
    var tmp = new THREE.Group(), id = -1000;
    try {
      Object.keys(EE.ships3d.MODELS).forEach(function (type) {
        // Trafalgar's fleet flies two flags, and each nation has its own hulls.
        (rd.battleId === "trafalgar" ? [0, 1] : [0]).forEach(function (n) {
          var e = { id: n, type: type, x: 0, y: 0, angle: 0, hp: 1, maxHp: 1, alive: true };
          tmp.add(EE.ships3d.create(type, e, rd));
        });
      });
      Object.keys(EE.towers3d.MODELS).forEach(function (type) {
        if (!EE.towers.TOWER_TYPES[type]) return;
        var t = EE.towers.createTower(type, id--, 0, 0);
        for (var lv = 1; lv <= EE.towers.MAX_LEVEL; lv++) {
          if (lv > 1) EE.towers.levelUp(t);
          tmp.add(EE.towers3d.create(t));
        }
      });
      tmp.position.set(-500, -500, -500);
      rd.scene.add(tmp);
      rd.gl.compile(rd.scene, rd.camera);
    } catch (err) { /* a missing model only costs the hitch it would have anyway */ }
    rd.scene.remove(tmp);
    tmp.children.slice().forEach(function (o) { removeObj(tmp, o); if (o.userData.set) EE.ships3d.release(o); });
  }

  // Frees GPU memory of a battle's scene (the WebGL renderer itself is kept).
  function dispose(rd) {
    rd.scene.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (m.map) m.map.dispose();
        m.dispose();
      });
    });
    EE.overlay3d.dispose(rd);
  }

  // Most pixels drawn a frame: High goes up to 2x the screen's pixels but
  // never past about 3.7 million (a large Retina window would be 6+ million,
  // which costs more than the sharpness is worth); Low draws at 1x.
  var MAX_PIXELS = { high: 3.7e6, low: 1.6e6 };
  function pixelRatioFor(quality, w, h) {
    var dpr = window.devicePixelRatio || 1;
    var cap = Math.sqrt((MAX_PIXELS[quality] || MAX_PIXELS.high) / Math.max(1, w * h));
    return Math.max(0.75, Math.min(dpr, quality === "high" ? 2 : 1, cap));
  }

  function resize(rd) {
    var w = rd.canvas.clientWidth || 960, h = rd.canvas.clientHeight || 576;
    var pr = pixelRatioFor(rd.quality, w, h);
    if (w === rd.width && h === rd.height && pr === rd.pixelRatio) return;
    rd.width = w; rd.height = h; rd.pixelRatio = pr;
    rd.gl.setPixelRatio(pr);
    rd.gl.setSize(w, h, false);
    rd.camera.aspect = w / h;
    rd.camera.updateProjectionMatrix();
  }

  // ---------- picking ----------

  var ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  // Where the pointer meets the horizontal plane at height y, or null.
  function groundPoint(rd, clientX, clientY, y) {
    var rect = rd.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    ndc.set((clientX - rect.left) / rect.width * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, rd.camera);
    var o = ray.ray.origin, d = ray.ray.direction;
    if (Math.abs(d.y) < 1e-6) return null;
    var t = (y - o.y) / d.y;
    if (t < 0) return null;
    return new THREE.Vector3(o.x + d.x * t, y, o.z + d.z * t);
  }

  // The tile under the pointer: tried against land tops first, then the sea.
  function pickTile(rd, clientX, clientY) {
    var map = rd.map;
    var heights = EE.world3d.pickHeights(rd);
    for (var i = 0; i < heights.length; i++) {
      var p = groundPoint(rd, clientX, clientY, heights[i]);
      if (!p) continue;
      var c = Math.floor(p.x), r = Math.floor(p.z);
      if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue;
      if (Math.abs(EE.world3d.heightAt(rd, c, r) - heights[i]) < 0.05 || i === heights.length - 1) return { c: c, r: r };
    }
    return null;
  }

  // ---------- per-frame sync ----------

  function syncShips(rd, state, dt, time) {
    var seen = {};
    state.enemies.forEach(function (e) {
      var obj = rd.ships[e.id];
      if (obj && obj.userData.ref !== e) { dropShip(rd, obj); obj = null; }
      if (!obj) {
        obj = EE.ships3d.create(e.type, e, rd);
        obj.userData.ref = e;
        rd.ships[e.id] = obj;
        rd.groups.ships.add(obj);
      }
      seen[e.id] = true;
      obj.position.set(e.x, 0, e.y);
      EE.ships3d.update(obj, e, dt, time);
    });
    Object.keys(rd.ships).forEach(function (id) {
      if (!seen[id]) { dropShip(rd, rd.ships[id]); delete rd.ships[id]; }
    });
    rd.sinking = rd.sinking.filter(function (obj) {
      var alive = EE.ships3d.sink(obj, dt, time);
      if (!alive) dropShip(rd, obj);
      return alive;
    });
    if (EE.ships3d.frame) EE.ships3d.frame(rd, state, dt, time); // wakes, lanterns, sail motion
  }

  function dropShip(rd, obj) {
    removeObj(rd.groups.ships, obj);
    EE.ships3d.release(obj); // her materials go to the next ship
  }

  // Wipes what only the view knows about: wrecks, smoke, wakes.
  function clearView(rd) {
    rd.sinking.forEach(function (obj) { dropShip(rd, obj); });
    rd.sinking = [];
    EE.effects3d.clear(rd);
    EE.wakes3d.clear(rd);
    EE.exit3d.clear(rd);
  }

  function syncTowers(rd, state, dt, time) {
    var seen = {};
    state.towers.forEach(function (t) {
      var obj = rd.towers[t.id];
      if (obj && (obj.userData.ref !== t || obj.userData.level !== t.level)) { removeObj(rd.groups.towers, obj); obj = null; }
      if (!obj) {
        obj = EE.towers3d.create(t);
        obj.userData.ref = t;
        obj.userData.level = t.level;
        obj.position.set(t.x, EE.world3d.heightAt(rd, Math.floor(t.x), Math.floor(t.y)), t.y);
        rd.towers[t.id] = obj;
        rd.groups.towers.add(obj);
      }
      seen[t.id] = true;
      EE.towers3d.update(obj, t, dt, time);
    });
    Object.keys(rd.towers).forEach(function (id) {
      if (!seen[id]) { removeObj(rd.groups.towers, rd.towers[id]); delete rd.towers[id]; }
    });
  }

  function removeObj(group, obj) {
    group.remove(obj);
    obj.traverse(function (o) {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
    });
  }

  function handleEvents(rd, events, state) {
    if (rd.state !== state) { if (rd.state) clearView(rd); rd.state = state; } // a new battle on the same map
    events.forEach(function (e) {
      if (e.type === "clearSea") clearView(rd); // the Sandbox swept the sea
      if (e.type === "sunk" && rd.ships[e.enemyId]) {
        // The model leaves the live set and plays its sinking.
        var obj = rd.ships[e.enemyId];
        delete rd.ships[e.enemyId];
        rd.sinking.push(obj);
      }
    });
    EE.effects3d.handleEvents(rd, events, state);
    EE.exit3d.handleEvents(rd, events);
    EE.overlay3d.handleEvents(rd, events, state);
  }

  function draw(rd, state, view, dt, time) {
    resize(rd);
    rd.time = time;
    EE.camera3d.update(rd.cam, Math.min(0.1, Math.max(dt, 1 / 120)));
    EE.world3d.update(rd, state, dt, time);
    syncShips(rd, state, dt, time);
    syncTowers(rd, state, dt, time);
    EE.towers3d.frame(rd, state, dt, time);
    EE.towers3d.syncFireships(rd, state, dt, time);
    EE.effects3d.update(rd, state, dt, time);
    EE.route3d.update(rd, state, dt, time, view);
    EE.exit3d.update(rd, state, dt, time);
    EE.overlay3d.update(rd, state, view, dt, time);
    rd.gl.render(rd.scene, rd.camera);
  }

  function resetCamera(rd) { EE.camera3d.reset(rd.cam); }

  var api = {
    create: create, dispose: dispose, draw: draw, handleEvents: handleEvents,
    pickTile: pickTile, groundPoint: groundPoint, resetCamera: resetCamera,
    webglAvailable: webglAvailable, loadQuality: loadQuality, saveQuality: saveQuality, QUALITY_KEY: QUALITY_KEY
  };
  (window.EE = window.EE || {}).render3d = api;
})();
