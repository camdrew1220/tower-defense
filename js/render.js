// render.js: picks the battle renderer. The 3D view (render3d.js) is used
// when WebGL works; otherwise, or with ?renderer=2d in the address, the
// version 1 flat renderer (render2d.js) takes over. main.js and ui.js talk
// only to this file, so they don't care which one is running.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;
  var r2 = EE.render2d;

  function want3d() {
    try { if (/[?&]renderer=2d\b/.test(window.location.search)) return false; } catch (e) { /* no location */ }
    return !!(EE.render3d && EE.render3d.webglAvailable());
  }

  // wrap holds both canvases: #game (2D) and #game3d (WebGL).
  function createRenderer(wrap, map, previous) {
    if (previous) dispose(previous);
    var c2 = wrap.querySelector("#game"), c3 = wrap.querySelector("#game3d");
    if (c3 && want3d()) {
      try {
        c2.hidden = true; c3.hidden = false;
        var impl = EE.render3d.create(c3, map);
        return { kind: "3d", impl: impl, el: c3 };
      } catch (err) {
        console.warn("3D view unavailable, using the 2D view:", err && err.message);
      }
    }
    if (c3) c3.hidden = true;
    c2.hidden = false;
    return { kind: "2d", impl: r2.createRenderer(c2, map), el: c2 };
  }

  function dispose(rd) { if (rd && rd.kind === "3d") EE.render3d.dispose(rd.impl); }

  function handleEvents(rd, events, state) {
    if (rd.kind === "3d") EE.render3d.handleEvents(rd.impl, events, state);
    else r2.handleEvents(rd.impl, events, state);
  }

  function draw(rd, state, view, dt, time) {
    if (rd.kind === "3d") EE.render3d.draw(rd.impl, state, view, dt, time);
    else r2.draw(rd.impl, state, view, dt, time);
  }

  // The map tile under a screen point, or null.
  function pickTile(rd, clientX, clientY) {
    if (rd.kind === "3d") return EE.render3d.pickTile(rd.impl, clientX, clientY);
    var rect = rd.el.getBoundingClientRect(), map = rd.impl.map;
    var c = Math.floor((clientX - rect.left) / rect.width * map.cols);
    var r = Math.floor((clientY - rect.top) / rect.height * map.rows);
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return null;
    return { c: c, r: r };
  }

  // True if the last right-button press turned the camera (so it isn't a cancel).
  function rightDragged(rd) { return rd.kind === "3d" && rd.impl.cam.dragged; }

  function resetCamera(rd) { if (rd.kind === "3d") EE.render3d.resetCamera(rd.impl); }

  var api = {
    TILE_SIZE: r2.TILE_SIZE, drawShip: r2.drawShip, drawTower: r2.drawTower, // shop and preview icons
    createRenderer: createRenderer, dispose: dispose, handleEvents: handleEvents, draw: draw,
    pickTile: pickTile, rightDragged: rightDragged, resetCamera: resetCamera, want3d: want3d
  };
  (window.EE = window.EE || {}).render = api;
})();
