// previews.js: small landscapes of the battle maps, for the Sandbox document.
// Each is one still of the real 3D map (world3d and scenery3d) from a fixed,
// flattering angle, rendered in a throwaway WebGL context and then kept as an
// image, so the document costs no rendering while it is open. Without WebGL
// the flat chart view stands in.
//   load(ids, onPicture)  renders what is missing, one map per call-back, and
//                         calls onPicture(id, url) for each; returns a stop()
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;
  var W = 660, H = 440;
  var START = 260;   // ms before the first: the document finishes opening
  var GAP = 60;      // ms between maps, so clicks and hovers get through

  // Where the camera stands and looks, in tiles (y is up).
  var VIEWS = {
    nile: { at: [2, 5, 14], to: [6, 0, 6] },             // palms, sandstone and the old monument
    copenhagen: { at: [13, 4, 12.5], to: [18.8, 0, 6.8], fog: [13, 4, 12.5] }, // red roofs and pines in the mist
    trafalgar: { at: [14, 6, 15], to: [19, 0, 8] }        // white houses over a blue bay
  };
  var DEFAULT_VIEW = { at: [10, 12, 19], to: [10, 0, 6] };
  var pictures = {}; // id -> data URL

  function render3d(id) {
    var THREE = window.THREE, view = VIEWS[id] || DEFAULT_VIEW, gl;
    if (!THREE || !EE.render.want3d()) return null;
    var canvas = document.createElement("canvas");
    try { gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, preserveDrawingBuffer: true }); } catch (e) { return null; }
    try {
      gl.setPixelRatio(1); gl.setSize(W, H, false);
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
      var scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 300);
      // The parts of a renderer that world3d needs (see render3d.create).
      var rd = {
        kind: "3d", canvas: canvas, gl: gl, scene: scene, camera: cam, map: EE.map.createMap(id), battleId: id,
        quality: "high", time: 0, width: W, height: H, pixelRatio: 1, groups: {}, ships: {}, towers: {}, sinking: []
      };
      ["world", "ships", "towers", "effects", "markers"].forEach(function (n) { scene.add(rd.groups[n] = new THREE.Group()); });
      var state = EE.game.createGame(id);
      // The mist thickens with distance from where the camera stands on the first
      // update: the battle camera's place, or nearer (fog) for a thicker haze.
      cam.position.fromArray(view.fog || [10, 17, 18]);
      EE.world3d.build(rd);
      EE.world3d.update(rd, state, 0.016, 3);
      cam.position.fromArray(view.at);
      cam.lookAt(view.to[0], view.to[1], view.to[2]);
      EE.world3d.update(rd, state, 0.016, 3.016);
      gl.render(scene, cam);
      var url = canvas.toDataURL("image/jpeg", 0.88);
      scene.traverse(function (o) { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
      return url;
    } catch (err) {
      console.warn("Map preview falls back to the flat chart:", err && err.message);
      return null;
    } finally {
      gl.dispose();
      if (gl.forceContextLoss) gl.forceContextLoss();
    }
  }

  // The flat battle view, cropped to the plate's shape.
  function flat(id) {
    try {
      var src = document.createElement("canvas"), rd = EE.render2d.createRenderer(src, EE.map.createMap(id));
      EE.render2d.draw(rd, EE.game.createGame(id), {}, 0, 3);
      var out = document.createElement("canvas"), g = out.getContext("2d");
      out.width = W; out.height = H;
      var w = src.height * W / H;
      g.drawImage(src, (src.width - w) / 2, 0, w, src.height, 0, 0, W, H);
      return out.toDataURL("image/jpeg", 0.88);
    } catch (e) { return null; }
  }

  function load(ids, onPicture) {
    var queue = [], timer = 0;
    ids.forEach(function (id) { if (pictures[id]) onPicture(id, pictures[id]); else queue.push(id); });
    function next() {
      var id = queue.shift();
      pictures[id] = render3d(id) || flat(id);
      if (pictures[id]) onPicture(id, pictures[id]);
      if (queue.length) timer = setTimeout(next, GAP);
    }
    if (queue.length) timer = setTimeout(next, START);
    return function stop() { clearTimeout(timer); };
  }

  (window.EE = window.EE || {}).previews = { load: load };
})();
