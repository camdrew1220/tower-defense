// title3d.js: the slow 3D flyover behind the title menu. A ship of the line
// under sail on a late-afternoon sea, with two consorts on the horizon,
// while the camera drifts slowly around her. Has its own small scene and
// WebGL renderer on #title3d; runs only while the title screen shows.
// Uses ships3d for the ships, so better models appear here for free.
// Browser only; does nothing when WebGL or Three.js is missing.
(function () {
  "use strict";
  var EE = window.EE;

  var t3 = null; // { gl, scene, camera, sea, ships, raf, canvas, time }

  var SEA_VERT = [
    "uniform float uTime;",
    "varying vec3 vWorld; varying vec3 vNormal; varying float vCrest;",
    "float wave(vec2 p, vec2 d, float k, float a, float s) { return a * sin(dot(p, d) * k + uTime * s); }",
    "vec3 dwave(vec2 p, vec2 d, float k, float a, float s) {",
    "  float c = a * k * cos(dot(p, d) * k + uTime * s);",
    "  return vec3(d.x * c, wave(p, d, k, a, s), d.y * c);",
    "}",
    "void main() {",
    "  vec3 pos = position;",
    "  vec2 p = (modelMatrix * vec4(pos, 1.0)).xz;",
    "  vec3 w = dwave(p, normalize(vec2(1.0, 0.3)), 0.9, 0.09, 1.1)",
    "         + dwave(p, normalize(vec2(-0.4, 1.0)), 1.7, 0.04, 1.6)",
    "         + dwave(p, normalize(vec2(0.7, -0.8)), 3.1, 0.015, 2.3)",
    "         + dwave(p, normalize(vec2(0.2, 1.0)), 5.3, 0.006, 3.1);",
    "  pos.y += w.y;",
    "  vCrest = w.y;",
    "  vNormal = normalize(vec3(-w.x, 1.0, -w.z));",
    "  vec4 world = modelMatrix * vec4(pos, 1.0);",
    "  vWorld = world.xyz;",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}"
  ].join("\n");

  var SEA_FRAG = [
    "uniform vec3 uSun; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky; uniform vec3 uSunCol;",
    "varying vec3 vWorld; varying vec3 vNormal; varying float vCrest;",
    "void main() {",
    "  vec3 n = normalize(vNormal);",
    "  vec3 v = normalize(cameraPosition - vWorld);",
    "  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);",
    "  vec3 col = mix(uDeep, uShallow, clamp(vCrest * 5.0 + 0.45, 0.0, 1.0));",
    "  col = mix(col, uSky, fres * 0.75);",
    "  vec3 h = normalize(uSun + v);",
    "  col += uSunCol * pow(max(dot(n, h), 0.0), 90.0) * 0.8;",
    "  col += vec3(1.0) * smoothstep(0.085, 0.13, vCrest) * 0.35;", // whitecaps on the crests
    "  float d = length(vWorld.xz - cameraPosition.xz);",
    "  col = mix(col, uSky, smoothstep(14.0, 46.0, d));",
    "  gl_FragColor = vec4(col, 1.0);",
    "}"
  ].join("\n");

  function skyTexture() {
    var c = document.createElement("canvas");
    c.width = 4; c.height = 256;
    var g = c.getContext("2d");
    var grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#3c5f8f");
    grad.addColorStop(0.42, "#8fb0c8");
    grad.addColorStop(0.52, "#f2d7a6");
    grad.addColorStop(0.56, "#e9b47a");
    grad.addColorStop(1, "#2b4a68");
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    var tex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function fakeShip(type, id, angle) {
    var def = (EE.enemies && EE.enemies.ENEMY_TYPES[type]) || {};
    return { id: id, type: type, x: 0, y: 0, angle: angle, hp: def.hp || 100, maxHp: def.hp || 100, raider: false };
  }

  function build(canvas) {
    var quality = EE.render3d ? EE.render3d.loadQuality() : "high";
    var gl = new THREE.WebGLRenderer({ canvas: canvas, antialias: quality === "high" });
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === "high" ? 1.5 : 1));
    var scene = new THREE.Scene();
    scene.background = skyTexture();
    var camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 120);

    var sunDir = new THREE.Vector3(-0.6, 0.32, -0.75).normalize();
    var hemi = new THREE.HemisphereLight(0xcfe0f0, 0x3a4a55, 1.1);
    var sun = new THREE.DirectionalLight(0xffe2b0, 2.4);
    sun.position.copy(sunDir).multiplyScalar(20);
    scene.add(hemi); scene.add(sun);

    var seg = quality === "high" ? 160 : 80;
    var seaGeo = new THREE.PlaneGeometry(90, 90, seg, seg).rotateX(-Math.PI / 2);
    var seaMat = new THREE.ShaderMaterial({
      vertexShader: SEA_VERT, fragmentShader: SEA_FRAG,
      uniforms: {
        uTime: { value: 0 }, uSun: { value: sunDir },
        uDeep: { value: new THREE.Color(0x123a55) }, uShallow: { value: new THREE.Color(0x2f7088) },
        uSky: { value: new THREE.Color(0xd9c7a2) }, uSunCol: { value: new THREE.Color(0xfff0c8) }
      }
    });
    var sea = new THREE.Mesh(seaGeo, seaMat);
    scene.add(sea);

    // The hero ship and two consorts further off.
    var ships = [];
    var spec = [
      { type: "liner", x: 0, z: 0, angle: 0, scale: 1.6 },
      { type: "liner", x: -7, z: -6, angle: 0.08, scale: 1.4 },
      { type: "gunboat", x: 5, z: -9, angle: -0.1, scale: 1.4 }
    ];
    spec.forEach(function (s, i) {
      if (!EE.ships3d) return;
      try {
        var e = fakeShip(s.type, 900 + i, s.angle);
        var obj = EE.ships3d.create(s.type, e);
        obj.userData.heading = e.angle;
        obj.scale.multiplyScalar(s.scale);
        var holder = new THREE.Group();
        holder.position.set(s.x, 0, s.z);
        holder.add(obj);
        scene.add(holder);
        ships.push({ obj: obj, holder: holder, e: e, base: { x: s.x, z: s.z } });
      } catch (err) { /* a ship model that can't be built is left out */ }
    });

    return { gl: gl, scene: scene, camera: camera, sea: sea, ships: ships, canvas: canvas, time: 0, raf: 0, last: 0, quality: quality, w: 0, h: 0 };
  }

  function resize(t) {
    var w = window.innerWidth, h = window.innerHeight;
    if (w === t.w && h === t.h) return;
    t.w = w; t.h = h;
    t.gl.setSize(w, h, false);
    t.camera.aspect = w / h;
    t.camera.updateProjectionMatrix();
  }

  function frame(now) {
    var t = t3;
    if (!t || !t.raf) return;
    var dt = Math.min(0.05, t.last ? (now - t.last) / 1000 : 0.016);
    t.last = now;
    t.time += dt;
    render(t, dt);
    t.raf = requestAnimationFrame(frame);
  }

  function render(t, dt) {
    resize(t);
    var time = t.time;
    t.sea.material.uniforms.uTime.value = time;
    // The fleet sails on: the sea is moved past the ships, so they never leave view.
    var drift = time * 0.35;
    t.sea.position.x = -(drift % 6.0);
    t.ships.forEach(function (s) {
      s.e.x = s.base.x + drift; s.e.y = s.base.z;
      try { EE.ships3d.update(s.obj, s.e, dt, time); } catch (err) { /* keep flying */ }
      s.obj.position.set(0, 0, 0);
    });
    // A slow orbit that swings round the bow and back, rising and falling a little.
    var a = -0.9 + Math.sin(time * 0.045) * 1.3;
    var r = 6.2 + Math.sin(time * 0.07) * 0.8;
    t.camera.position.set(Math.cos(a) * r + 0.6, 1.5 + Math.sin(time * 0.09) * 0.3, Math.sin(a) * r + 0.8);
    t.camera.lookAt(0.3, -0.35, 0);
    t.gl.render(t.scene, t.camera);
  }

  function available() {
    return !!(window.THREE && EE.render && EE.render.want3d && EE.render.want3d());
  }

  function start(canvas) {
    if (!canvas || !available()) { if (canvas) canvas.hidden = true; return false; }
    try {
      if (!t3 || t3.canvas !== canvas) t3 = build(canvas);
    } catch (err) {
      console.warn("Title flyover unavailable:", err && err.message);
      canvas.hidden = true;
      return false;
    }
    canvas.hidden = false;
    var screen = canvas.parentNode;
    if (screen) screen.classList.add("has-3d");
    if (!t3.raf) { t3.last = 0; t3.raf = requestAnimationFrame(frame); }
    return true;
  }

  function stop() {
    if (t3 && t3.raf) { cancelAnimationFrame(t3.raf); t3.raf = 0; }
  }

  // Graphics quality changed: rebuild on the next start (or now, if running).
  function setQuality() {
    if (!t3) return;
    var running = !!t3.raf, canvas = t3.canvas;
    stop();
    t3.scene.traverse(function (o) {
      if (o.geometry && !(o.geometry.userData && o.geometry.userData.shared)) o.geometry.dispose();
      if (o.material && !(o.material.userData && o.material.userData.shared)) o.material.dispose();
    });
    t3.gl.dispose();
    t3 = null;
    if (running) {
      // A canvas keeps its first context, so swap in a fresh canvas element.
      var fresh = canvas.cloneNode(false);
      canvas.parentNode.replaceChild(fresh, canvas);
      start(fresh);
    }
  }

  // Draws one frame at a given time (for checks and screenshots).
  function renderAt(time) {
    if (!t3) return;
    t3.time = time;
    render(t3, 0.016);
  }

  var api = { start: start, stop: stop, setQuality: setQuality, renderAt: renderAt, isRunning: function () { return !!(t3 && t3.raf); } };
  (window.EE = window.EE || {}).title3d = api;
})();
