// camera3d.js: the tilted three-quarter camera over the 3D battle.
// Scroll or pinch zooms (towards the cursor), right-drag turns it a little,
// and reset() eases back to the starting view. Limits keep the map readable.
// Browser only. Owned by the interface work; render3d.js calls update() each frame.
(function () {
  "use strict";
  var EE = window.EE;

  var DEG = Math.PI / 180;
  var LIMITS = {
    yaw: 35 * DEG,                      // turn at most this far either way
    pitchMin: 34 * DEG, pitchMax: 74 * DEG,
    zoomMin: 0.45, zoomMax: 1.12        // as a share of the distance that fits the whole map
  };
  var DEFAULT = { yaw: 0, pitch: 55 * DEG, zoom: 1 };
  var FOV = 36;

  function create(rd, dom) {
    var map = rd.map;
    // Looks a little towards a way out on the right, so the signal fort just
    // past the map's edge (exit3d) is in the picture.
    var out = EE.route.routeEnds(map).exit;
    var centre = new THREE.Vector3(map.cols / 2 + (out.x > map.cols - 1 ? 0.55 : 0), 0, map.rows / 2);
    var cam = {
      rd: rd, dom: dom, centre: centre,
      // goal values (input changes these) and current values (eased towards them)
      goal: { yaw: DEFAULT.yaw, pitch: DEFAULT.pitch, zoom: DEFAULT.zoom, tx: centre.x, tz: centre.z },
      cur: { yaw: DEFAULT.yaw, pitch: DEFAULT.pitch, zoom: DEFAULT.zoom, tx: centre.x, tz: centre.z },
      fit: 20, dragging: false, dragged: false, pointers: {}, pinch: 0
    };
    rd.camera.fov = FOV;
    bind(cam);
    return cam;
  }

  // Distance at which the whole map fits the view at the default angle.
  function fitDistance(cam) {
    var map = cam.rd.map, camera = cam.rd.camera;
    var t = Math.tan(camera.fov * DEG / 2);
    var w = map.cols + 0.6, d = map.rows + 0.6;
    var byWidth = w / (2 * t * camera.aspect);
    var byDepth = (d * Math.sin(DEFAULT.pitch) + 0.8) / (2 * t);
    return Math.max(byWidth, byDepth) * 1.08;
  }

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // Zoomed in, the target may wander from the centre towards the cursor;
  // zoomed out it is pulled back so the map stays framed.
  function clampTarget(cam, g) {
    var map = cam.rd.map;
    var room = clamp((1 - g.zoom) / (1 - LIMITS.zoomMin), 0, 1);
    var hx = map.cols / 2 * room, hz = map.rows / 2 * room;
    g.tx = clamp(g.tx, cam.centre.x - hx, cam.centre.x + hx);
    g.tz = clamp(g.tz, cam.centre.z - hz, cam.centre.z + hz);
  }

  function zoomBy(cam, factor, clientX, clientY) {
    var g = cam.goal;
    var before = g.zoom;
    g.zoom = clamp(g.zoom * factor, LIMITS.zoomMin, LIMITS.zoomMax);
    if (clientX !== undefined && g.zoom < before) {
      var p = EE.render3d.groundPoint(cam.rd, clientX, clientY, 0);
      if (p) {
        var k = 1 - g.zoom / before;
        g.tx += (p.x - g.tx) * k;
        g.tz += (p.z - g.tz) * k;
      }
    }
    clampTarget(cam, g);
  }

  function reset(cam) {
    cam.goal.yaw = DEFAULT.yaw; cam.goal.pitch = DEFAULT.pitch; cam.goal.zoom = DEFAULT.zoom;
    cam.goal.tx = cam.centre.x; cam.goal.tz = cam.centre.z;
  }

  function bind(cam) {
    var dom = cam.dom;
    // The canvas is reused across battles, so listeners are bound once and
    // always act on the camera that is current for that canvas.
    dom._eeCam = cam;
    if (dom._eeCamBound) return;
    dom._eeCamBound = true;
    function cur() { return dom._eeCam; }

    dom.addEventListener("wheel", function (ev) {
      var c = cur(); if (!c) return;
      ev.preventDefault();
      var dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
      zoomBy(c, Math.exp(dy * 0.0015), ev.clientX, ev.clientY);
    }, { passive: false });

    var last = null;
    dom.addEventListener("pointerdown", function (ev) {
      var c = cur(); if (!c) return;
      if (ev.pointerType === "touch") {
        c.pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
        var ids = Object.keys(c.pointers);
        if (ids.length === 2) c.pinch = pinchDist(c);
        return;
      }
      if (ev.button === 2) {
        c.dragging = true; c.dragged = false; last = { x: ev.clientX, y: ev.clientY, sx: ev.clientX, sy: ev.clientY };
        try { dom.setPointerCapture(ev.pointerId); } catch (e) { /* older browsers */ }
      }
    });
    dom.addEventListener("pointermove", function (ev) {
      var c = cur(); if (!c) return;
      if (ev.pointerType === "touch" && c.pointers[ev.pointerId]) {
        c.pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
        if (Object.keys(c.pointers).length === 2 && c.pinch > 0) {
          var d = pinchDist(c);
          zoomBy(c, c.pinch / d);
          c.pinch = d;
        }
        return;
      }
      if (!c.dragging || !last) return;
      var dx = ev.clientX - last.x, dy = ev.clientY - last.y;
      last.x = ev.clientX; last.y = ev.clientY;
      if (Math.abs(ev.clientX - last.sx) + Math.abs(ev.clientY - last.sy) > 4) c.dragged = true;
      c.goal.yaw = clamp(c.goal.yaw - dx * 0.006, -LIMITS.yaw, LIMITS.yaw);
      c.goal.pitch = clamp(c.goal.pitch + dy * 0.005, LIMITS.pitchMin, LIMITS.pitchMax);
    });
    function end(ev) {
      var c = cur(); if (!c) return;
      if (ev.pointerType === "touch") { delete c.pointers[ev.pointerId]; c.pinch = 0; return; }
      if (ev.button === 2 || ev.type === "pointercancel") c.dragging = false;
    }
    dom.addEventListener("pointerup", end);
    dom.addEventListener("pointercancel", end);
  }

  function pinchDist(cam) {
    var p = Object.keys(cam.pointers).map(function (k) { return cam.pointers[k]; });
    return Math.max(1, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y));
  }

  // Eases the camera towards its goal and places it.
  function update(cam, dt) {
    var k = 1 - Math.exp(-dt * 10);
    var c = cam.cur, g = cam.goal;
    ["yaw", "pitch", "zoom", "tx", "tz"].forEach(function (n) { c[n] += (g[n] - c[n]) * k; });
    cam.fit = fitDistance(cam);
    var dist = cam.fit * c.zoom;
    var camera = cam.rd.camera;
    var h = Math.cos(c.pitch) * dist;
    camera.position.set(c.tx + Math.sin(c.yaw) * h, Math.sin(c.pitch) * dist, c.tz + Math.cos(c.yaw) * h);
    camera.lookAt(c.tx, 0, c.tz);
  }

  var api = { create: create, update: update, reset: reset, zoomBy: zoomBy, LIMITS: LIMITS, DEFAULT: DEFAULT };
  (window.EE = window.EE || {}).camera3d = api;
})();
