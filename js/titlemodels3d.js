// titlemodels3d.js: models made only for the title screen, so the battle's
// own ships, batteries and materials are never touched by the menu scene.
//   - ship(type, opts): detailed sailing warships (curved hulls with Nelson
//     chequer or French and Spanish paint, gun ports with barrels and lids,
//     stern galleries with lit windows, three masts with tops, yards,
//     billowing sails, headsails and spanker, rigging, ensigns, pennants and
//     Victory's signal hoist) at three levels of detail.
//   - headland(), tower(), outcrop(), gull(): the coast, the foreground
//     battery on its rock, and seabirds.
//   - patch(material, opts): adds the title's lighting to a three material:
//     haze that is gold toward the sun and slate elsewhere and thicker low
//     over the water, rim light on edges against the sun, light through the
//     sails, sails that breathe and flags that stream in the wind.
//   - U: the shared uniforms that title3d.js updates each frame.
// Browser only; needs Three.js. Nothing here is used during a battle.
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.THREE) return;
  var EE = window.EE = window.EE || {};
  var THREE = window.THREE;

  // ---------- shared uniforms and the material patch ----------

  var U = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.35, 0.07, -0.93).normalize() }, // world, toward the sun
    uSunView: { value: new THREE.Vector3(0, 0, -1) },                     // the same in view space
    uSunCol: { value: new THREE.Color(1.0, 0.72, 0.42) },
    uRimCol: { value: new THREE.Color(1.0, 0.74, 0.42) },
    uHazeFar: { value: new THREE.Color(0.42, 0.45, 0.52) },
    uHazeSun: { value: new THREE.Color(1.15, 0.78, 0.46) },
    uHazeDensity: { value: 0.0062 },
    uHazeFall: { value: 0.35 },
    uHazeMax: { value: 0.9 },
    uWind: { value: 1.0 }
  };

  var HAZE_VERT_PARS = "varying vec3 vTW;\n";
  var HAZE_VERT = [
    "{ vec4 tw = vec4(transformed, 1.0);",
    "#ifdef USE_INSTANCING",
    "  tw = instanceMatrix * tw;",
    "#endif",
    "  vTW = (modelMatrix * tw).xyz; }"
  ].join("\n");
  var HAZE_FRAG_PARS = [
    "varying vec3 vTW;",
    "uniform vec3 uSunDir; uniform vec3 uSunView; uniform vec3 uSunCol; uniform vec3 uRimCol;",
    "uniform vec3 uHazeFar; uniform vec3 uHazeSun; uniform float uHazeDensity; uniform float uHazeFall; uniform float uHazeMax;",
    "uniform float uRim; uniform float uTrans;",
    "vec3 titleHaze(vec3 c, vec3 wp) {",
    "  vec3 tv = wp - cameraPosition; float td = length(tv); vec3 dir = tv / max(td, 1e-4);",
    "  float sunAmt = pow(max(dot(dir, uSunDir), 0.0), 5.0);",
    "  vec3 hz = mix(uHazeFar, uHazeSun, sunAmt);",
    "  float low = exp(-max(wp.y, 0.0) * uHazeFall);",
    "  float f = 1.0 - exp(-td * uHazeDensity * (0.45 + 0.75 * low));",
    "  return mix(c, hz, clamp(f, 0.0, uHazeMax));",
    "}"
  ].join("\n");

  // opts: rim (edge light against the sun), trans (light through cloth),
  // sail (the cloth breathes: needs an aBillow attribute), flag (streams in
  // the wind, hoist at x = 0), noHaze.
  function patch(mat, opts) {
    opts = opts || {};
    var lit = !mat.isMeshBasicMaterial && !mat.isLineBasicMaterial;
    mat.onBeforeCompile = function (shader) {
      Object.keys(U).forEach(function (k) { shader.uniforms[k] = U[k]; });
      shader.uniforms.uRim = { value: opts.rim || 0 };
      shader.uniforms.uTrans = { value: opts.trans || 0 };
      var vs = shader.vertexShader, fs = shader.fragmentShader;
      var vpars = HAZE_VERT_PARS + "uniform float uTime; uniform float uWind;\nvarying float vFlagShade;\n";
      if (opts.sail) vpars += "attribute float aBillow;\n";
      vs = vpars + vs;
      var anim = "";
      if (opts.sail) {
        anim += "{ float ph = modelMatrix[3].x * 0.7 + modelMatrix[3].z * 0.4;\n" +
          "  transformed += objectNormal * aBillow * (0.05 * sin(uTime * 0.83 + ph + position.y * 0.35) + 0.025 * sin(uTime * 2.1 + position.x * 2.0 + ph)) * uWind; }\n";
      }
      if (opts.flag) {
        anim += "{ float fu = uv.x; float ph = modelMatrix[3].x * 1.3 + modelMatrix[3].y * 2.1 + modelMatrix[3].z * 0.7;\n" +
          "  float w1 = sin(fu * 7.0 - uTime * 6.5 * uWind + ph); float w2 = sin(fu * 13.0 - uTime * 9.0 + ph * 1.7);\n" +
          "  transformed.z += (w1 * 0.11 + w2 * 0.03) * position.x * uWind;\n" +
          "  transformed.y -= position.x * position.x * 0.06 * (1.2 - uWind);\n" +
          "  vFlagShade = cos(fu * 7.0 - uTime * 6.5 * uWind + ph) * fu; }\n";
      }
      vs = vs.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + anim);
      vs = vs.replace("#include <project_vertex>", "#include <project_vertex>\n" + HAZE_VERT);
      fs = HAZE_FRAG_PARS + "\nvarying float vFlagShade;\n" + fs;
      if (opts.flag) fs = fs.replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= 0.82 + 0.18 * vFlagShade;");
      var extra = "";
      if (lit && (opts.rim || opts.trans)) {
        extra += "{ vec3 vd = normalize(vViewPosition); float back = max(dot(-vd, uSunView), 0.0);\n";
        if (opts.rim) extra += "  float rim = pow(1.0 - clamp(abs(dot(normal, vd)), 0.0, 1.0), 3.0);\n  outgoingLight += uRimCol * rim * pow(back, 1.4) * uRim;\n";
        if (opts.trans) extra += "  outgoingLight += uSunCol * diffuseColor.rgb * pow(back, 2.5) * uTrans * (0.35 + 0.65 * abs(dot(normal, uSunView)));\n";
        extra += "}\n";
      }
      var haze = opts.noHaze ? "" : "gl_FragColor.rgb = titleHaze(gl_FragColor.rgb, vTW);\n";
      fs = fs.replace("#include <opaque_fragment>", extra + "#include <opaque_fragment>\n" + haze);
      shader.vertexShader = vs;
      shader.fragmentShader = fs;
    };
    mat.customProgramCacheKey = function () { return "title|" + JSON.stringify(opts); };
    return mat;
  }

  // ---------- small helpers ----------

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(e0, e1, x) { var t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
  function rng(seed) {
    var s = (seed * 9301 + 49297) % 233280 || 1;
    return function () { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  }
  function hash2(x, y) { var h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
  function vnoise(x, y) {
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    var a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
  }
  function fbm(x, y, oct) { var v = 0, a = 0.5, t = 0; for (var i = 0; i < (oct || 4); i++) { v += a * vnoise(x, y); t += a; x *= 2.03; y *= 2.03; a *= 0.5; } return v / t; }

  function canvas(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
  function texture(c, opts) {
    var t = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (opts && opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    return t;
  }

  // Collects transformed geometry into one mesh's worth of arrays.
  function Acc() { this.p = []; this.n = []; this.uv = []; this.i = []; this.extra = null; }
  Acc.prototype.add = function (geo, m, extraVal) {
    var pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
    var base = this.p.length / 3, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (var k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).applyMatrix4(m); this.p.push(v.x, v.y, v.z);
      if (nor) { v.fromBufferAttribute(nor, k).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); } else this.n.push(0, 1, 0);
      if (uv) this.uv.push(uv.getX(k), uv.getY(k)); else this.uv.push(0, 0);
      if (this.extra) this.extra.push(extraVal || 0);
    }
    if (geo.index) for (var j = 0; j < geo.index.count; j++) this.i.push(base + geo.index.getX(j));
    else for (var q = 0; q < pos.count; q++) this.i.push(base + q);
  };
  Acc.prototype.geometry = function (recomputeNormals) {
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.extra) g.setAttribute("aBillow", new THREE.Float32BufferAttribute(this.extra, 1));
    g.setIndex(this.i);
    if (recomputeNormals) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  };

  var UP = new THREE.Vector3(0, 1, 0);
  // A matrix that turns a unit cylinder (along y, centred) into a spar from a to b.
  function segMatrix(a, b) {
    var d = new THREE.Vector3().subVectors(b, a), len = d.length();
    var q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
    return new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1));
  }
  var cylCache = {};
  function unitCyl(r0, r1, seg) {
    var k = r0 + "|" + r1 + "|" + seg;
    return cylCache[k] || (cylCache[k] = new THREE.CylinderGeometry(r1, r0, 1, seg, 1, false));
  }
  function V(x, y, z) { return new THREE.Vector3(x, y, z); }

  // ---------- flags ----------

  var HOIST_FLAGS = [["#c8282d", "#f4ecd6", "cross"], ["#1f3a7a", "#f4ecd6", "border"], ["#e8c547", "#1f3a7a", "diag"],
    ["#f4ecd6", "#c8282d", "quarter"], ["#1f3a7a", "#e8c547", "stripe"], ["#c8282d", "#e8c547", "diag"],
    ["#f4ecd6", "#1f3a7a", "cross"], ["#e8c547", "#c8282d", "border"], ["#1f3a7a", "#f4ecd6", "quarter"]];

  function drawUnion(g, x, y, w, h) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = "#1d2f6b"; g.fillRect(x, y, w, h);
    var t = Math.min(w, h);
    g.lineCap = "butt";
    g.strokeStyle = "#f4f0e6"; g.lineWidth = t * 0.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke();
    g.strokeStyle = "#c22a2e"; g.lineWidth = t * 0.07;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke();
    g.fillStyle = "#f4f0e6"; g.fillRect(x + w / 2 - t * 0.17, y, t * 0.34, h); g.fillRect(x, y + h / 2 - t * 0.17, w, t * 0.34);
    g.fillStyle = "#c22a2e"; g.fillRect(x + w / 2 - t * 0.1, y, t * 0.2, h); g.fillRect(x, y + h / 2 - t * 0.1, w, t * 0.2);
    g.restore();
  }

  var flagTexCache = {};
  function flagTexture(name) {
    if (flagTexCache[name]) return flagTexCache[name];
    var c = canvas(128, 80), g = c.getContext("2d"), W = 128, H = 80;
    if (name === "ensign") { // the White Ensign of 1801
      g.fillStyle = "#f2eee4"; g.fillRect(0, 0, W, H);
      g.fillStyle = "#c22a2e"; g.fillRect(0, H / 2 - 6, W, 12); g.fillRect(W * 0.62 - 6, 0, 12, H);
      drawUnion(g, 0, 0, W * 0.5, H * 0.5);
    } else if (name === "union") { drawUnion(g, 0, 0, W, H); }
    else if (name === "french") {
      g.fillStyle = "#23397a"; g.fillRect(0, 0, W / 3, H); g.fillStyle = "#f2eee4"; g.fillRect(W / 3, 0, W / 3, H);
      g.fillStyle = "#c4262b"; g.fillRect(W * 2 / 3, 0, W / 3 + 1, H);
    } else if (name === "spanish") {
      g.fillStyle = "#b8232a"; g.fillRect(0, 0, W, H); g.fillStyle = "#e8bf3a"; g.fillRect(0, H / 4, W, H / 2);
      g.fillStyle = "#9a2a24"; g.fillRect(W * 0.18, H * 0.34, W * 0.12, H * 0.32);
    } else if (name === "pennant-british") {
      g.fillStyle = "#f2eee4"; g.fillRect(0, 0, W, H); g.fillStyle = "#c22a2e"; g.fillRect(0, H / 2 - 9, 26, 18); g.fillRect(9, 0, 10, H);
    } else if (name === "pennant-french") {
      g.fillStyle = "#23397a"; g.fillRect(0, 0, 22, H); g.fillStyle = "#f2eee4"; g.fillRect(22, 0, 22, H); g.fillStyle = "#c4262b"; g.fillRect(44, 0, W, H);
    } else if (name === "pennant-spanish") {
      g.fillStyle = "#b8232a"; g.fillRect(0, 0, W, H); g.fillStyle = "#e8bf3a"; g.fillRect(0, H * 0.3, W, H * 0.4);
    } else if (name.indexOf("signal") === 0) {
      var f = HOIST_FLAGS[+name.slice(6) % HOIST_FLAGS.length];
      g.fillStyle = f[0]; g.fillRect(0, 0, W, H); g.fillStyle = f[1];
      if (f[2] === "cross") { g.fillRect(W * 0.38, 0, W * 0.24, H); g.fillRect(0, H * 0.35, W, H * 0.3); }
      else if (f[2] === "border") { g.fillRect(0, 0, W, H); g.fillStyle = f[0]; g.fillRect(W * 0.2, H * 0.22, W * 0.6, H * 0.56); }
      else if (f[2] === "diag") { g.beginPath(); g.moveTo(W, 0); g.lineTo(W, H); g.lineTo(0, H); g.fill(); }
      else if (f[2] === "quarter") { g.fillRect(W / 2, 0, W / 2, H / 2); g.fillRect(0, H / 2, W / 2, H / 2); }
      else { g.fillRect(W * 0.34, 0, W * 0.32, H); }
    }
    // A little cloth: soft vertical creases.
    for (var x = 0; x < W; x += 2) {
      var s = Math.sin(x * 0.21) * 0.5 + Math.sin(x * 0.53 + 1) * 0.3;
      g.fillStyle = s > 0 ? "rgba(255,255,255," + (s * 0.07).toFixed(3) + ")" : "rgba(0,0,0," + (-s * 0.1).toFixed(3) + ")";
      g.fillRect(x, 0, 2, H);
    }
    return (flagTexCache[name] = texture(c));
  }

  var flagMats = {};
  function flagMaterial(name) {
    return flagMats[name] || (flagMats[name] = patch(new THREE.MeshLambertMaterial({ map: flagTexture(name), side: THREE.DoubleSide }), { flag: true, rim: 0.4, trans: 0.6 }));
  }

  // A flag whose hoist is at x = 0, flying toward +x, centred on y = 0.
  function flagGeometry(w, h, taper, segs) {
    var g = new THREE.PlaneGeometry(w, h, segs || 10, 3);
    g.translate(w / 2, 0, 0);
    if (taper) {
      var p = g.attributes.position;
      for (var i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (1 - taper * p.getX(i) / w));
    }
    return g;
  }

  // ---------- hull ----------

  // Paint schemes: topsides, gun-deck bands, port lids, the stern's trim.
  var PAINT = {
    nelson: { hull: "#17130e", band: "#c99a45", lid: "#141009", inner: "#7a2c1e", trim: "#c79a3c", net: "#8b8775" },
    french: { hull: "#1b1611", band: "#9b4a2a", lid: "#1a120c", inner: "#6e2618", trim: "#a88a46", net: "#77736a" },
    spanish: { hull: "#4e1a15", band: "#cfa45a", lid: "#1c0f0b", inner: "#7a2c1e", trim: "#c9a24c", net: "#7e7a6c" },
    plain: { hull: "#1d1914", band: "#b59050", lid: "#16110c", inner: "#6e2618", trim: "#a88a46", net: "#7f7b6d" }
  };

  var TYPES = {
    victory: { decks: 3, L: 9.0, beam: 2.5, draft: 1.0, poop: 0.62, fore: 0.3, tumble: 0.2, rig: 1.0, paint: "nelson", nation: "british", lanterns: 3 },
    three: { decks: 3, L: 8.8, beam: 2.45, draft: 1.0, poop: 0.6, fore: 0.28, tumble: 0.2, rig: 0.98, paint: "nelson", nation: "british", lanterns: 1 },
    seventyfour: { decks: 2, L: 8.0, beam: 2.2, draft: 0.9, poop: 0.42, fore: 0.15, tumble: 0.18, rig: 0.92, paint: "nelson", nation: "british", lanterns: 1 },
    frigate: { decks: 1, L: 6.6, beam: 1.75, draft: 0.75, poop: 0.25, fore: 0.1, tumble: 0.12, rig: 0.8, paint: "nelson", nation: "british", lanterns: 1 },
    french80: { decks: 2, L: 8.6, beam: 2.3, draft: 0.95, poop: 0.46, fore: 0.16, tumble: 0.2, rig: 0.95, paint: "french", nation: "french", lanterns: 1 },
    french74: { decks: 2, L: 8.0, beam: 2.2, draft: 0.9, poop: 0.42, fore: 0.15, tumble: 0.2, rig: 0.92, paint: "french", nation: "french", lanterns: 1 },
    spanish4: { decks: 4, L: 9.6, beam: 2.6, draft: 1.05, poop: 0.5, fore: 0.2, tumble: 0.24, rig: 1.02, paint: "spanish", nation: "spanish", lanterns: 3 }
  };

  var ROW0 = 0.45, ROW_GAP = 0.41;
  function hullShape(T) {
    var L = T.L, B = T.beam / 2, D = T.draft;
    var free = ROW0 + (T.decks - 1) * ROW_GAP + 0.37 + (T.decks === 1 ? 0.06 : 0);
    function sheer(s) {
      var h = free;
      if (s < 0.5) h += T.poop * Math.pow(1 - s / 0.5, 1.9);
      if (s > 0.62) h += T.fore * Math.pow((s - 0.62) / 0.38, 1.7);
      return h;
    }
    function half(s, y) {
      var yw = 0.18, top = sheer(s);
      var v = y >= yw ? 1 - T.tumble * Math.pow(clamp01((y - yw) / Math.max(0.05, top - yw)), 1.4)
        : Math.sqrt(Math.max(0, 1 - Math.pow(clamp01((yw - y) / (yw + D)), 2.3)));
      var low = clamp01((yw - y) / (yw + D));
      var bow0 = 0.7 - 0.2 * low, stern1 = 0.22 + 0.12 * low, p = 1;
      if (s > bow0) { var t = (s - bow0) / (1 - bow0); p = Math.pow(Math.max(0, 1 - t * t), 0.5 + 0.45 * low); }
      if (s < stern1) {
        var tw = lerp(0.68, 0.1, smooth(0.45, -0.6, y)), t2 = 1 - s / stern1;
        p *= 1 - (1 - tw) * Math.pow(t2, 1.6);
      }
      return B * v * p;
    }
    function xAt(s, y) {
      var x = -L / 2 + s * L;
      x -= 0.2 * Math.max(0, y) * smooth(0.12, 0, s);       // the stern overhangs
      x += 0.3 * Math.max(0, y - 0.2) / (T.decks * 0.45 + 0.5) * smooth(0.84, 1, s); // the bow flares forward
      x -= 0.45 * Math.max(0, -y) / D * smooth(0.82, 1, s);  // the stem rakes under water
      return x;
    }
    // Bands and ports rise a little with the sheer toward bow and stern.
    function band(s) { return 0.45 * (sheer(s) - free); }
    return { L: L, B: B, D: D, free: free, sheer: sheer, half: half, xAt: xAt, band: band, top: free + T.poop + 0.1 };
  }

  function portRows(T) { var r = []; for (var k = 0; k < T.decks; k++) r.push(ROW0 + k * ROW_GAP); return r; }
  function portStations(T) {
    var n = Math.round(T.L * 0.8 / 0.5), list = [];
    for (var i = 0; i < n; i++) list.push(lerp(0.15, 0.84, (i + 0.5) / n));
    return list;
  }

  function hullTexture(T, H) {
    var P = PAINT[T.paint], W = 1024, HH = 256, c = canvas(W, HH), g = c.getContext("2d");
    var y0 = -H.D, y1 = H.top;
    function py(y) { return (1 - (y - y0) / (y1 - y0)) * HH; }
    g.fillStyle = "#3e2c22"; g.fillRect(0, 0, W, HH);                 // copper, gone brown
    g.fillStyle = P.hull; g.fillRect(0, 0, W, py(0.04));
    g.fillStyle = "#e6dcc6"; g.globalAlpha = 0.25; g.fillRect(0, py(0.07), W, py(0.02) - py(0.07)); g.globalAlpha = 1;
    var rows = portRows(T), st = portStations(T);
    rows.forEach(function (y, k) {
      g.fillStyle = P.band; g.fillRect(0, py(y + 0.125), W, py(y - 0.125) - py(y + 0.125));
      g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(0, py(y - 0.105), W, 2);       // the wale's shadow
      g.fillStyle = "rgba(255,240,200,0.18)"; g.fillRect(0, py(y + 0.125), W, 1.5); // its lit edge
      st.forEach(function (s) {
        var x = s * W, pw = 0.17 / T.L * W, ph = py(y - 0.075) - py(y + 0.075);
        g.fillStyle = P.inner; g.fillRect(x - pw / 2 - 1, py(y + 0.075) - 1, pw + 2, ph + 2);
        g.fillStyle = "#050403"; g.fillRect(x - pw / 2, py(y + 0.075), pw, ph);
      });
      void k;
    });
    // Hammock nettings and the black rail, following the sheer.
    for (var xi = 0; xi < W; xi += 4) {
      var s = xi / W, rail = H.sheer(s) - H.band(s);
      g.fillStyle = P.net; g.fillRect(xi, py(rail), 4, py(rail - 0.16) - py(rail));
      g.fillStyle = "#0c0a08"; g.fillRect(xi, py(rail - 0.16), 4, 3);
      g.fillStyle = "#0c0a08"; g.fillRect(xi, py(rail) - 2, 4, 3);
    }
    // Gilded carving at the quarters and the head.
    g.fillStyle = P.trim;
    for (var q = 0; q < 2; q++) {
      var x0 = q ? W * 0.94 : 0, x1 = q ? W : W * 0.07;
      for (var gx = x0; gx < x1; gx += 6) {
        var r = H.sheer(gx / W) - H.band(gx / W);
        g.globalAlpha = 0.65; g.fillRect(gx, py(r - 0.2), 3, 2); g.fillRect(gx + 2, py(r - 0.24), 2, 2);
      }
    }
    g.globalAlpha = 1;
    // Planking and weathering.
    var rand = rng(7 + T.decks * 13);
    for (var yy = 0; yy < HH; yy += 3) { g.fillStyle = "rgba(0,0,0," + (0.05 + rand() * 0.05).toFixed(3) + ")"; g.fillRect(0, yy, W, 1); }
    for (var k2 = 0; k2 < 160; k2++) {
      var sx = rand() * W, sy = rand() * py(0.1), len = 10 + rand() * 40;
      g.fillStyle = rand() < 0.5 ? "rgba(255,240,210,0.035)" : "rgba(0,0,0,0.08)";
      g.fillRect(sx, sy, 1 + rand() * 2, len);
    }
    return texture(c);
  }

  // The stern: tiers of windows with gilded pilasters and stern walks.
  function sternTextures(T, H, P) {
    var W = 256, HH = 256, c = canvas(W, HH), g = c.getContext("2d");
    var e = canvas(W, HH), ge = e.getContext("2d");
    var y0 = -H.D, y1 = H.top;
    function py(y) { return (1 - (y - y0) / (y1 - y0)) * HH; }
    g.fillStyle = P.hull; g.fillRect(0, 0, W, HH);
    g.fillStyle = "#3e2c22"; g.fillRect(0, py(0.04), W, HH);
    ge.fillStyle = "#000"; ge.fillRect(0, 0, W, HH);
    var tiers = Math.min(3, Math.max(1, T.decks)), top = H.sheer(0);
    for (var k = 0; k < tiers; k++) {
      var yc = top - 0.38 - k * 0.36, h = 0.22, n = 7 + (2 - k);
      var span = 0.78 - k * 0.05, x0 = W * (0.5 - span / 2), step = W * span / n;
      g.fillStyle = P.trim; g.fillRect(x0 - 4, py(yc + h / 2 + 0.04), W * span + 8, 4); // cornice
      g.fillRect(x0 - 6, py(yc - h / 2 - 0.02), W * span + 12, 5);                      // stern walk rail
      for (var i = 0; i < n; i++) {
        var x = x0 + i * step + 2, w = step - 5, y = py(yc + h / 2), hh = py(yc - h / 2) - py(yc + h / 2);
        g.fillStyle = "#2a1c10"; g.fillRect(x, y, w, hh);
        var glow = 0.65 + 0.35 * ((i * 37 + k * 11) % 7) / 7;
        var col = "rgba(255," + Math.round(170 + 50 * glow) + "," + Math.round(90 + 40 * glow) + "," + glow.toFixed(2) + ")";
        g.fillStyle = col; g.fillRect(x + 1, y + 1, w - 2, hh - 2);
        ge.fillStyle = col; ge.fillRect(x + 1, y + 1, w - 2, hh - 2);
        g.fillStyle = "rgba(40,25,10,0.8)"; ge.fillStyle = "#000";
        g.fillRect(x + w / 2 - 0.5, y, 1.5, hh); ge.fillRect(x + w / 2 - 0.5, y, 1.5, hh);
        g.fillRect(x, y + hh / 2 - 0.5, w, 1.5); ge.fillRect(x, y + hh / 2 - 0.5, w, 1.5);
        g.fillStyle = P.trim; g.fillRect(x - 3, y - 2, 3, hh + 4); // pilaster
      }
      // Balusters of the stern walk.
      g.fillStyle = P.trim;
      for (var b = x0; b < x0 + W * span; b += 5) g.fillRect(b, py(yc - h / 2 - 0.02) + 4, 1.5, 7);
    }
    // The taffrail's carving and a name board.
    g.fillStyle = P.trim; g.fillRect(W * 0.15, py(top - 0.04), W * 0.7, 6);
    g.beginPath(); g.ellipse(W / 2, py(top - 0.08), W * 0.12, 9, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1a120a"; g.font = "bold 9px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(T.nation === "british" ? "VICTORY" : "", W / 2, py(top - 0.08) + 1);
    return { map: texture(c), emissive: texture(e) };
  }

  function buildHull(T, H, detail) {
    var NS = [16, 30, 56][detail], NR = [8, 12, 20][detail];
    var pos = [], uv = [], idx = [];
    for (var side = -1; side <= 1; side += 2) {
      var base = pos.length / 3;
      for (var i = 0; i <= NS; i++) {
        var s = 0.5 - 0.5 * Math.cos(Math.PI * i / NS);
        var top = H.sheer(s);
        for (var j = 0; j <= NR; j++) {
          var f = j / NR, y = -H.D + (top + H.D) * (1 - Math.pow(1 - f, 1.25));
          pos.push(H.xAt(s, y), y, side * H.half(s, y));
          uv.push(s, (y - H.band(s) + H.D) / (H.top + H.D));
        }
      }
      for (var a = 0; a < NS; a++) {
        for (var b = 0; b < NR; b++) {
          var p0 = base + a * (NR + 1) + b, p1 = p0 + NR + 1;
          if (side > 0) idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1);
          else idx.push(p0, p0 + 1, p1, p1, p0 + 1, p1 + 1);
        }
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // The transom: the stern section filled as a fan, mapped for its windows.
  function buildStern(H, detail) {
    var NR = [8, 12, 20][detail], pos = [], uv = [], idx = [];
    var top = H.sheer(0), wmax = H.half(0, top * 0.6) * 1.05;
    function vtx(y, z) {
      pos.push(H.xAt(0, y) - 0.004, y, z);
      uv.push(0.5 + z / (2 * wmax), (y + H.D) / (H.top + H.D));
    }
    var ym = top * 0.45;
    vtx(ym, 0);
    for (var side = -1; side <= 1; side += 2) {
      for (var j = 0; j <= NR; j++) { var y = -H.D + (top + H.D) * j / NR; vtx(y, side * H.half(0, y)); }
    }
    var n = NR + 1;
    for (var k = 0; k < NR; k++) { idx.push(0, 1 + k + 1, 1 + k); idx.push(0, 1 + n + k, 1 + n + k + 1); }
    idx.push(0, 1, 1 + n); idx.push(0, 1 + n + NR, 1 + NR);
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Face it aft.
    var nrm = g.attributes.normal;
    for (var q = 0; q < nrm.count; q++) nrm.setXYZ(q, -0.97, 0.1, 0);
    return g;
  }

  function buildDeck(H) {
    var NS = 20, pos = [], idx = [];
    for (var i = 0; i <= NS; i++) {
      var s = 0.02 + 0.96 * i / NS, y = H.sheer(s) - 0.24, w = H.half(s, y) * 0.97;
      pos.push(H.xAt(s, y), y, -w, H.xAt(s, y), y, w);
      if (i < NS) { var b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // ---------- sails ----------

  var sailTex = null;
  function sailTexture() {
    if (sailTex) return sailTex;
    var W = 256, c = canvas(W, W), g = c.getContext("2d");
    var grad = g.createLinearGradient(0, 0, 0, W);
    grad.addColorStop(0, "#e9dcbc"); grad.addColorStop(0.5, "#f3e8cd"); grad.addColorStop(1, "#d9c9a4");
    g.fillStyle = grad; g.fillRect(0, 0, W, W);
    var rand = rng(31);
    for (var i = 0; i < 260; i++) { // weathering
      g.fillStyle = "rgba(" + (rand() < 0.5 ? "90,70,40" : "255,250,235") + "," + (0.02 + rand() * 0.04).toFixed(3) + ")";
      var r = 6 + rand() * 30; g.beginPath(); g.arc(rand() * W, rand() * W, r, 0, Math.PI * 2); g.fill();
    }
    for (var x = 0; x < W; x += W / 14) { g.fillStyle = "rgba(120,95,55,0.35)"; g.fillRect(x, 0, 1.2, W); g.fillStyle = "rgba(255,250,235,0.2)"; g.fillRect(x + 1.2, 0, 1, W); }
    [0.1, 0.18, 0.26].forEach(function (f) { // reef bands with their points
      g.fillStyle = "rgba(110,85,50,0.4)"; g.fillRect(0, f * W, W, 2);
      for (var p = 6; p < W; p += 10) g.fillRect(p, f * W - 3, 1, 8);
    });
    g.strokeStyle = "rgba(90,68,40,0.75)"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, W - 3, W - 3);
    var dark = g.createLinearGradient(0, 0, 0, W * 0.12); // shade under the yard
    dark.addColorStop(0, "rgba(40,30,20,0.4)"); dark.addColorStop(1, "rgba(40,30,20,0)");
    g.fillStyle = dark; g.fillRect(0, 0, W, W * 0.12);
    sailTex = texture(c);
    return sailTex;
  }

  // A square sail from its top corners' half-width at yTop to its foot's at
  // yBot, bellied toward +x. Vertices go into acc (aBillow = how much it breathes).
  function squareSail(acc, m, wTop, wBot, yTop, yBot, depth, n) {
    var g = new THREE.BufferGeometry(), pos = [], uv = [], ex = [], idx = [];
    for (var j = 0; j <= n; j++) {
      var v = j / n;
      for (var i = 0; i <= n; i++) {
        var u = i / n, hw = lerp(wTop, wBot, v);
        var z = (u - 0.5) * 2 * hw;
        var roach = (yTop - yBot) * 0.08 * Math.sin(Math.PI * u) * v * v;
        var y = lerp(yTop, yBot, v) + roach;
        var pv = 0.28 + 0.72 * Math.sin(Math.PI * (0.1 + 0.72 * v));
        var pu = Math.pow(Math.sin(Math.PI * u), 0.8);
        var d = depth * pu * pv;
        pos.push(d, y, z); uv.push(u, 1 - v); ex.push(pu * pv);
      }
    }
    for (var b = 0; b < n; b++) for (var a = 0; a < n; a++) {
      var p0 = b * (n + 1) + a, p1 = p0 + n + 1;
      idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    addWithBillow(acc, g, m, ex);
  }

  // Any four-cornered sail (spanker) or three-cornered (headsail, d === c),
  // bellied sideways by `belly` along +z.
  function quadSail(acc, m, a, b, c, d, belly, n) {
    var g = new THREE.BufferGeometry(), pos = [], uv = [], ex = [], idx = [];
    for (var j = 0; j <= n; j++) {
      var v = j / n;
      for (var i = 0; i <= n; i++) {
        var u = i / n;
        var top = a.clone().lerp(b, u), bot = d.clone().lerp(c, u), p = top.lerp(bot, v);
        var k = Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.15 + 0.7 * v));
        p.z += belly * k;
        pos.push(p.x, p.y, p.z); uv.push(u, 1 - v); ex.push(k);
      }
    }
    for (var bb = 0; bb < n; bb++) for (var aa = 0; aa < n; aa++) {
      var p0 = bb * (n + 1) + aa, p1 = p0 + n + 1;
      idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    addWithBillow(acc, g, m, ex);
  }

  function addWithBillow(acc, g, m, ex) {
    var start = acc.extra.length;
    acc.add(g, m, 0);
    for (var i = 0; i < ex.length; i++) acc.extra[start + i] = ex[i];
  }

  // ---------- the whole ship ----------

  var matCache = {};
  function cachedMat(key, make) { return matCache[key] || (matCache[key] = make()); }

  // opts: detail 0 (far) to 2 (hero), brace (yard angle, radians), wind
  // (the wind's direction in the ship's frame, radians from +x toward -z),
  // lee (+1 or -1: the side the fore-and-aft sails belly to), hoist (signal
  // flags), courses (set the lowest sails), seed.
  function ship(type, opts) {
    opts = opts || {};
    var T = TYPES[type] || TYPES.seventyfour;
    var detail = opts.detail == null ? 1 : opts.detail;
    var H = hullShape(T), P = PAINT[T.paint];
    var root = new THREE.Group(), body = new THREE.Group();
    root.add(body);
    var guns = [], lanterns = [];

    // Hull, deck and stern.
    var hullMat = cachedMat("hull|" + type, function () {
      return patch(new THREE.MeshStandardMaterial({ map: hullTexture(T, H), roughness: 0.66, metalness: 0.0, side: THREE.DoubleSide }), { rim: 0.45 });
    });
    body.add(new THREE.Mesh(buildHull(T, H, detail), hullMat));
    var deckMat = cachedMat("deck", function () { return patch(new THREE.MeshStandardMaterial({ color: 0x6e5a40, roughness: 0.9 }), {}); });
    body.add(new THREE.Mesh(buildDeck(H), deckMat));
    var st = cachedMat("stern|" + type, function () {
      var tx = sternTextures(T, H, P);
      return patch(new THREE.MeshStandardMaterial({ map: tx.map, emissiveMap: tx.emissive, emissive: new THREE.Color(1.0, 0.62, 0.3), emissiveIntensity: 2.2, roughness: 0.55 }), { rim: 0.6 });
    });
    body.add(new THREE.Mesh(buildStern(H, detail), st));

    var spar = new Acc(), yard = new Acc(), dark = new Acc(), gold = new Acc();
    var sails = new Acc(); sails.extra = [];
    var lines = [];
    function line(a, b) { lines.push(a.x, a.y, a.z, b.x, b.y, b.z); }
    function cyl(acc, a, b, r0, r1, segs) { acc.add(unitCyl(r0, r1, segs || (detail === 2 ? 8 : 5)), segMatrix(a, b)); }
    function box(acc, cx, cy, cz, sx, sy, sz, ry) {
      var m = new THREE.Matrix4().compose(V(cx, cy, cz), new THREE.Quaternion().setFromAxisAngle(UP, ry || 0), V(sx, sy, sz));
      acc.add(unitBox, m);
    }

    // Quarter galleries: lit windows on each quarter.
    if (detail >= 1 && T.decks >= 2) {
      var qs = 0.05, qy = H.sheer(qs) - 0.42, qw = H.half(qs, qy);
      [-1, 1].forEach(function (sd) {
        var gal = new THREE.Mesh(galleryGeo(detail), st);
        gal.position.set(H.xAt(qs, qy) + 0.05, qy, sd * (qw + 0.05));
        gal.scale.set(0.75, Math.min(0.62, 0.2 + T.decks * 0.14), 0.16);
        body.add(gal);
      });
    }

    // Masts: fore, main, mizzen.
    var deckBase = H.free - 0.2, R = T.rig, Bm = T.beam;
    var masts = [{ s: 0.77, k: 0.93 }, { s: 0.52, k: 1.0 }, { s: 0.25, k: 0.73 }];
    var brace = opts.brace || 0, lee = opts.lee || 1;
    var ys = [];
    masts.forEach(function (mk, mi) {
      var x = H.xAt(mk.s, 1), k = mk.k * R;
      function hy(h) { return deckBase + (h - deckBase) * k; }
      var T1 = hy(5.15), T2 = hy(7.95), T3 = hy(9.9);
      var rake = -0.035 * (mi + 1) * 0.6;
      function at(y) { return V(x + (y - deckBase) * rake, y, 0); }
      cyl(spar, at(deckBase - 0.2), at(T1 + 0.1), 0.13 * k, 0.105 * k);
      cyl(spar, at(T1 - 0.55), at(T2), 0.085 * k, 0.065 * k);
      cyl(spar, at(T2 - 0.35), at(T3), 0.05 * k, 0.022 * k);
      // Top and crosstrees.
      var tp = at(T1);
      box(dark, tp.x + 0.04, T1 + 0.03, 0, 0.75 * k, 0.05, 1.25 * k);
      if (detail >= 1) box(dark, at(T2).x, T2 - 0.15, 0, 0.12, 0.04, 0.8 * k);
      if (detail === 2) { var tk = at(T3); dark.add(unitSphere, new THREE.Matrix4().compose(tk, new THREE.Quaternion(), V(0.05, 0.035, 0.05))); }
      // Yards and sails.
      var spanC = 2.05 * Bm * k, spanT = 1.52 * Bm * k, spanG = 1.0 * Bm * k, spanR = 0.66 * Bm * k;
      var yC = T1 - 0.32, yT = T2 - 0.6, yG = T3 - 1.0, yR = T3 - 0.32;
      var mizzen = mi === 2;
      var bq = new THREE.Quaternion().setFromAxisAngle(UP, brace * (mizzen ? 0.8 : 1));
      var sailM = new THREE.Matrix4().compose(V(at(yC).x + 0.11 * k, 0, 0), bq, V(1, 1, 1));
      function yardAt(y, span, r) {
        var c = at(y), dz = V(0, 0, span / 2).applyQuaternion(bq);
        var a = c.clone().add(dz).add(V(0.1 * k, 0, 0)), b = c.clone().sub(dz).add(V(0.1 * k, 0, 0));
        cyl(yard, a, b, r * 0.5, r * 0.5); // tapered by the shared cylinder is fine at this size
        ys.push({ a: a, b: b, mast: mi, y: y });
        return [a, b];
      }
      var courseSet = !mizzen && opts.courses !== false;
      yardAt(yC, mizzen ? spanC * 0.82 : spanC, 0.08 * k);
      yardAt(yT, spanT, 0.065 * k);
      yardAt(yG, spanG, 0.045 * k);
      if (!mizzen) yardAt(yR, spanR, 0.032 * k);
      var n = [2, 5, 9][detail], belly = 0.42 * k;
      if (courseSet) squareSail(sails, sailM, spanC * 0.47, spanC * 0.5, yC - 0.06, deckBase + 0.95, belly * 1.1, n);
      else if (!mizzen) { // furled along the yard
        var fz = V(0, 0, spanC * 0.44).applyQuaternion(bq), fc = at(yC + 0.02).add(V(0.12 * k, -0.05, 0));
        cyl(furl, fc.clone().add(fz), fc.clone().sub(fz), 0.07 * k, 0.07 * k);
      }
      squareSail(sails, sailM, spanT * 0.46, spanC * 0.46, yT - 0.05, yC + 0.1, belly, n);
      squareSail(sails, sailM, spanG * 0.46, spanT * 0.45, yG - 0.04, yT + 0.08, belly * 0.75, Math.max(2, n - 2));
      if (!mizzen) squareSail(sails, sailM, spanR * 0.46, spanG * 0.45, yR - 0.03, yG + 0.06, belly * 0.5, Math.max(2, n - 4));

      // Standing rigging: shrouds from each top down to the channels.
      var nS = [0, 3, 6][detail];
      if (nS) {
        var chY = H.sheer(mk.s) - 0.1;
        [-1, 1].forEach(function (sd) {
          var feet = [];
          for (var q = 0; q < nS; q++) {
            var fs = mk.s + lerp(-0.07, 0.02, q / Math.max(1, nS - 1)) * (mi === 2 ? 0.8 : 1);
            var fy = chY, foot = V(H.xAt(fs, fy), fy, sd * (H.half(fs, fy) + 0.2));
            var head = at(T1 - 0.1).add(V(0, 0, sd * 0.1));
            line(head, foot); feet.push([head, foot]);
          }
          // Ratlines across the lower shrouds.
          if (detail === 2) {
            for (var r = 0.08; r < 0.9; r += 0.065) {
              for (var q2 = 0; q2 < feet.length - 1; q2++) {
                line(feet[q2][1].clone().lerp(feet[q2][0], r), feet[q2 + 1][1].clone().lerp(feet[q2 + 1][0], r));
              }
            }
          }
          // Topmast and topgallant shrouds to the tops' edges.
          for (var q3 = 0; q3 < (detail === 2 ? 3 : 1); q3++) {
            line(at(T2 - 0.2), at(T1).add(V(-0.25 + q3 * 0.22, 0.03, sd * 0.6 * k)));
            line(at(T3 - 0.8), at(T2).add(V(-0.1 + q3 * 0.1, -0.15, sd * 0.38 * k)));
          }
          // Backstays to the side, well aft.
          var bs = mk.s - 0.16, by = H.sheer(Math.max(0, bs)) - 0.1;
          line(at(T2 - 0.1), V(H.xAt(Math.max(0.02, bs), by), by, sd * (H.half(Math.max(0.02, bs), by) + 0.15)));
          if (detail === 2) line(at(T3 - 0.5), V(H.xAt(Math.max(0.02, bs - 0.04), by), by, sd * (H.half(Math.max(0.02, bs - 0.04), by) + 0.15)));
        });
      }
      masts[mi].at = at; masts[mi].T1 = T1; masts[mi].T2 = T2; masts[mi].T3 = T3; masts[mi].x = x;
    });

    // Bowsprit and jib boom.
    var stemY = H.sheer(1) - 0.2, stem = V(H.xAt(0.985, stemY), stemY, 0);
    var bsDir = V(Math.cos(0.32), Math.sin(0.32), 0);
    var bsEnd = stem.clone().add(bsDir.clone().multiplyScalar(3.0 * R)), jbEnd = bsEnd.clone().add(bsDir.clone().multiplyScalar(2.1 * R));
    cyl(spar, stem.clone().sub(bsDir.clone().multiplyScalar(0.8)), bsEnd.clone().add(bsDir.clone().multiplyScalar(0.3)), 0.12 * R, 0.08 * R);
    cyl(spar, bsEnd.clone().sub(bsDir.clone().multiplyScalar(0.5)), jbEnd, 0.06 * R, 0.035 * R);
    var fm = masts[0], mm = masts[1], zm = masts[2];
    // Stays: each mast to the one ahead, the fore to the bowsprit.
    if (detail >= 1) {
      line(fm.at(fm.T1 - 0.05), bsEnd);
      line(fm.at(fm.T2 - 0.15), jbEnd);
      line(fm.at(fm.T3 - 0.3), jbEnd);
      line(mm.at(mm.T1 - 0.05), V(fm.x + 0.3, deckBase + 0.3, 0));
      line(mm.at(mm.T2 - 0.15), fm.at(fm.T1 + 0.05));
      line(mm.at(mm.T3 - 0.3), fm.at(fm.T2 - 0.1));
      line(zm.at(zm.T1 - 0.05), mm.at(deckBase + 1.2));
      line(zm.at(zm.T2 - 0.15), mm.at(mm.T1 + 0.05));
      line(stem.clone().add(V(0.15, -stemY + 0.1, 0)), bsEnd); // bobstay
      // Braces and lifts from the yard arms.
      if (detail === 2) {
        ys.forEach(function (yd) {
          [yd.a, yd.b].forEach(function (end) {
            var aft = yd.mast < 2 ? masts[yd.mast + 1] : null;
            var tgt = aft ? aft.at(Math.min(aft.T2, yd.y - 0.4)) : V(H.xAt(0.03, H.sheer(0)), H.sheer(0), end.z > 0 ? 0.5 : -0.5);
            line(end, tgt);
            line(end, masts[yd.mast].at(yd.y + 0.55));
          });
        });
      }
    }
    // Headsails on the fore stays, bellied to leeward.
    var nH = [2, 4, 7][detail];
    var lm = new THREE.Matrix4();
    function stayPt(a, b, t) { return a.clone().lerp(b, t); }
    var stayA = fm.at(fm.T2 - 0.15), stayB = jbEnd;
    var headA = stayPt(stayA, stayB, 0.14), tackA = stayPt(stayA, stayB, 0.92);
    quadSail(sails, lm, headA, tackA, V(lerp(headA.x, tackA.x, 0.3), tackA.y + 0.35, 0), V(lerp(headA.x, tackA.x, 0.3), tackA.y + 0.35, 0), 0.35 * lee, nH);
    if (detail >= 1) {
      var s2a = fm.at(fm.T1 - 0.05), s2b = bsEnd;
      var h2 = stayPt(s2a, s2b, 0.12), t2 = stayPt(s2a, s2b, 0.9);
      quadSail(sails, lm, h2, t2, V(lerp(h2.x, t2.x, 0.2), t2.y + 0.25, 0), V(lerp(h2.x, t2.x, 0.2), t2.y + 0.25, 0), 0.28 * lee, nH);
    }
    // Spanker on the mizzen's gaff and boom.
    var gaff0 = zm.at(zm.T1 - 0.15), gaff1 = gaff0.clone().add(V(-2.3 * R, 0.75 * R, 0));
    var boom0 = zm.at(deckBase + 0.85), boom1 = boom0.clone().add(V(-3.2 * R, 0.1, 0));
    cyl(yard, gaff0, gaff1, 0.04 * R, 0.03 * R);
    cyl(yard, boom0, boom1, 0.045 * R, 0.035 * R);
    var spRot = new THREE.Matrix4().makeRotationY(-0.35 * lee);
    var piv = boom0.clone();
    var spM = new THREE.Matrix4().makeTranslation(piv.x, 0, piv.z).multiply(spRot).multiply(new THREE.Matrix4().makeTranslation(-piv.x, 0, -piv.z));
    quadSail(sails, spM, gaff0.clone().add(V(-0.08, -0.05, 0)), gaff1.clone().add(V(0, -0.05, 0)), boom1.clone().add(V(0.1, 0.05, 0)), boom0.clone().add(V(-0.08, 0.1, 0)), 0.3 * lee, nH);

    // Sails: one mesh. Spars, yards, tops: one mesh each.
    var sailTint = T.nation === "british" ? 0xffffff : (T.nation === "french" ? 0xe6ddc8 : 0xeadcc0);
    var sailMat = cachedMat("sail|" + sailTint, function () {
      return patch(new THREE.MeshStandardMaterial({ map: sailTexture(), color: sailTint, roughness: 0.92, side: THREE.DoubleSide }), { sail: true, rim: 0.7, trans: 0.75 });
    });
    var sailMesh = new THREE.Mesh(sails.geometry(true), sailMat);
    body.add(sailMesh);
    var sparMat = cachedMat("spar", function () { return patch(new THREE.MeshStandardMaterial({ color: 0x7a5e3a, roughness: 0.75 }), { rim: 0.8 }); });
    var yardMat = cachedMat("yard", function () { return patch(new THREE.MeshStandardMaterial({ color: 0x1e1812, roughness: 0.7 }), { rim: 0.8 }); });
    var furlMat = cachedMat("furl", function () { return patch(new THREE.MeshStandardMaterial({ color: 0xd8cbaa, roughness: 0.9 }), { rim: 0.6 }); });
    body.add(new THREE.Mesh(spar.geometry(), sparMat));
    if (yard.p.length) body.add(new THREE.Mesh(yard.geometry(), yardMat));
    if (dark.p.length) body.add(new THREE.Mesh(dark.geometry(), yardMat));
    if (furl.p.length) { body.add(new THREE.Mesh(furl.geometry(), furlMat)); }
    furl = new Acc(); // fresh for the next ship

    // Gun barrels and open port lids, instanced.
    if (detail === 2 || (detail === 1 && opts.guns)) {
      var rows = portRows(T), stations = portStations(T), count = rows.length * stations.length * 2;
      var barrel = new THREE.InstancedMesh(barrelGeo(), cachedMat("iron", function () {
        return patch(new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.45, metalness: 0.6 }), { rim: 0.25 });
      }), count);
      var lid = new THREE.InstancedMesh(unitBox, cachedMat("lid|" + T.paint, function () {
        return patch(new THREE.MeshStandardMaterial({ color: new THREE.Color(P.inner), roughness: 0.8 }), {});
      }), count);
      var mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), ii = 0;
      rows.forEach(function (ry, k) {
        stations.forEach(function (s) {
          var y = ry + H.band(s);
          [-1, 1].forEach(function (sd) {
            var hw = H.half(s, y), x = H.xAt(s, y);
            // Barrel: run out through the port, along ±z.
            q.setFromEuler(new THREE.Euler(sd * Math.PI / 2, 0, 0));
            mtx.compose(V(x, y - 0.01, sd * (hw + 0.07)), q, V(1, 1, 1));
            barrel.setMatrixAt(ii, mtx);
            // Lid: hinged at the top, raised outward.
            q.setFromEuler(new THREE.Euler(-sd * 1.15, 0, 0));
            mtx.compose(V(x, y + 0.1, sd * (hw + 0.06)), q, V(0.19, 0.16, 0.022));
            lid.setMatrixAt(ii, mtx);
            guns.push({ x: x, y: y, z: sd * (hw + 0.2), side: sd, deck: k });
            ii++;
          });
        });
      });
      body.add(barrel); body.add(lid);
    } else {
      portRows(T).forEach(function (ry, k) {
        portStations(T).forEach(function (s) {
          var y = ry + H.band(s);
          [-1, 1].forEach(function (sd) { guns.push({ x: H.xAt(s, y), y: y, z: sd * (H.half(s, y) + 0.2), side: sd, deck: k }); });
        });
      });
    }

    // Head: cutwater, figurehead and catheads.
    if (detail >= 1) {
      var gm = cachedMat("gold", function () { return patch(new THREE.MeshStandardMaterial({ color: 0xc9a24c, roughness: 0.35, metalness: 0.7 }), { rim: 1.2 }); });
      // The cutwater: a knee from the forefoot up under the bowsprit.
      var sx0 = H.xAt(0.999, 0.2), kn = new THREE.Shape();
      kn.moveTo(H.xAt(0.999, -0.5), -0.6); kn.lineTo(sx0 + 0.15, 0.1); kn.quadraticCurveTo(sx0 + 0.55, stemY - 0.7, sx0 + 0.85, stemY - 0.42);
      kn.lineTo(sx0 + 0.55, stemY - 0.25); kn.lineTo(sx0 - 0.1, stemY - 0.3); kn.lineTo(sx0 - 0.1, -0.6);
      var kg = new THREE.ExtrudeGeometry(kn, { depth: 0.09, bevelEnabled: false });
      kg.translate(0, 0, -0.045);
      body.add(new THREE.Mesh(kg, yardMat));
      // Head rails sweeping from the bow down to the figurehead.
      var rails = new Acc();
      [-1, 1].forEach(function (sd) {
        for (var rI = 0; rI < 2; rI++) {
          var hs = 0.955, hy = stemY - 0.28 - rI * 0.22, hw = H.half(hs, hy);
          var curve = new THREE.CatmullRomCurve3([V(H.xAt(hs, hy) - 0.2, hy + 0.08, sd * hw * 1.0), V(sx0 + 0.25, hy - 0.06, sd * hw * 0.55), V(sx0 + 0.72, stemY - 0.45 - rI * 0.05, sd * 0.04)]);
          rails.add(new THREE.TubeGeometry(curve, 10, 0.028, 5, false), new THREE.Matrix4());
        }
      });
      body.add(new THREE.Mesh(rails.geometry(), yardMat));
      var fh = new THREE.Mesh(unitSphere, gm);
      fh.position.set(sx0 + 0.82, stemY - 0.38, 0); fh.scale.set(0.12, 0.2, 0.1);
      body.add(fh);
      [-1, 1].forEach(function (sd) {
        var ch = new THREE.Mesh(unitBox, yardMat), cs = 0.93, cy = H.sheer(cs) - 0.12;
        ch.position.set(H.xAt(cs, cy), cy, sd * (H.half(cs, cy) + 0.15)); ch.scale.set(0.12, 0.1, 0.4);
        body.add(ch);
      });
      // Stern lanterns.
      var lmat = cachedMat("lantern", function () { return patch(new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.0, 0.9) }), { noHaze: false }); });
      var tY = H.sheer(0) + 0.06, tX = H.xAt(0, tY) + 0.08;
      var lz = T.lanterns === 3 ? [-0.45, 0, 0.45] : [0];
      lz.forEach(function (z) {
        var ln = new THREE.Mesh(unitSphere, lmat);
        ln.position.set(tX, tY + (z === 0 ? 0.3 : 0.2), z); ln.scale.set(0.07, 0.11, 0.07);
        body.add(ln);
        var post = new THREE.Mesh(unitBox, gm);
        post.position.set(tX, tY + 0.07, z); post.scale.set(0.03, 0.18, 0.03);
        body.add(post);
        lanterns.push(ln.position.clone());
      });
      // Channels where the shrouds come down.
      masts.forEach(function (mk) {
        [-1, 1].forEach(function (sd) {
          var cy = H.sheer(mk.s) - 0.14, c = new THREE.Mesh(unitBox, yardMat);
          c.position.set(H.xAt(mk.s - 0.02, cy), cy, sd * (H.half(mk.s, cy) + 0.08)); c.scale.set(1.0 * mk.k, 0.04, 0.2);
          body.add(c);
        });
      });
    }

    // A boat hanging from the stern davits.
    if (detail === 2) {
      var bmat = cachedMat("boat", function () { return patch(new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.8 }), { rim: 0.9 }); });
      var boat = new THREE.Mesh(boatGeo(), bmat), by2 = H.sheer(0) - 0.15;
      boat.position.set(H.xAt(0, by2) - 0.42, by2 - 0.25, 0); boat.scale.set(0.42, 0.16, 0.85);
      boat.rotation.y = Math.PI / 2;
      body.add(boat);
      [-0.55, 0.55].forEach(function (z) { line(V(H.xAt(0, by2) - 0.42, by2 + 0.35, z), V(H.xAt(0, by2) - 0.42, by2 - 0.15, z * 0.8)); });
    }

    // Flags: ensign at the gaff's peak, pennant at the main truck, jack forward.
    var nat = T.nation;
    var wind = opts.wind || 0;
    var flagRot = wind; // +x of the flag points along the wind
    function addFlag(name, at, w, h, taper) {
      var m = new THREE.Mesh(flagGeometry(w, h, taper, detail === 2 ? 12 : 6), flagMaterial(name));
      m.position.copy(at); m.rotation.y = flagRot;
      body.add(m);
      return m;
    }
    var flags = [];
    var ensignName = nat === "british" ? "ensign" : nat;
    flags.push(addFlag(ensignName, gaff1.clone().add(V(-0.02, -0.38, 0)), 1.05 * R, 0.66 * R, 0));
    flags.push(addFlag("pennant-" + nat, mm.at(mm.T3 + 0.02).add(V(0, -0.06, 0)), 2.6 * R, 0.13 * R, 0.85));
    if (detail >= 1) {
      flags.push(addFlag(nat === "british" ? "union" : nat, fm.at(fm.T3 - 0.05).add(V(0, -0.2, 0)), 0.6 * R, 0.38 * R, 0));
    }
    // Victory's hoist: "England expects…", from the mizzen topgallant to the taffrail.
    if (opts.hoist && detail >= 1) {
      var A = zm.at(zm.T3 - 0.05), Bp = V(H.xAt(0, H.sheer(0)) + 0.2, H.sheer(0) + 0.3, 0);
      var nF = 9;
      for (var fI = 0; fI < nF; fI++) {
        var f = (fI + 0.5) / nF;
        var p = A.clone().lerp(Bp, f); p.x -= Math.sin(f * Math.PI) * 0.25;
        flags.push(addFlag("signal" + ((fI * 4 + 3) % 9), p, 0.32 * R, 0.24 * R, 0));
      }
      var hl = [];
      for (var hI = 0; hI <= 12; hI++) { var hf = hI / 12, hp = A.clone().lerp(Bp, hf); hp.x -= Math.sin(hf * Math.PI) * 0.25; hl.push(hp); }
      for (var hj = 0; hj < 12; hj++) line(hl[hj], hl[hj + 1]);
    }
    // Rigging lines.
    if (lines.length) {
      var lg = new THREE.BufferGeometry();
      lg.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
      body.add(new THREE.LineSegments(lg, cachedMat("rig", function () {
        return patch(new THREE.LineBasicMaterial({ color: 0x1a140e, transparent: true, opacity: 0.78 }), {});
      })));
    }


    root.userData = {
      body: body, guns: guns, lanterns: lanterns, len: H.L, beam: T.beam, free: H.free, type: type,
      sails: sailMesh, mastTop: masts[1].T3, nation: nat, stern: V(H.xAt(0, H.free), H.free, 0)
    };
    return root;
  }

  var furl = new Acc();
  var unitBox = new THREE.BoxGeometry(1, 1, 1);
  var unitSphere = new THREE.SphereGeometry(1, 10, 8);
  var barrelG = null;
  function barrelGeo() {
    if (barrelG) return barrelG;
    // A gun's profile: breech, reinforces, chase and muzzle swell.
    var pts = [[0, -0.2], [0.05, -0.2], [0.055, -0.15], [0.05, -0.05], [0.043, 0.06], [0.04, 0.14], [0.048, 0.17], [0.046, 0.19], [0.0, 0.19]];
    barrelG = new THREE.LatheGeometry(pts.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 8);
    return barrelG;
  }
  var galleryG = null;
  function galleryGeo() {
    if (galleryG) return galleryG;
    galleryG = new THREE.CylinderGeometry(0.5, 0.42, 1, 8, 1, false, 0, Math.PI);
    galleryG.rotateY(-Math.PI / 2);
    return galleryG;
  }
  var boatG = null;
  function boatGeo() {
    if (boatG) return boatG;
    boatG = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    return boatG;
  }

  // ---------- coast, battery and birds ----------

  // A headland: a ridge of hills with a cliff on the seaward side.
  function headland(opts) {
    var w = opts.width, d = opts.depth, h = opts.height, seed = opts.seed || 1, nx = 90, nz = 22;
    var g = new THREE.PlaneGeometry(w, d, nx, nz).rotateX(-Math.PI / 2);
    var p = g.attributes.position, colors = [];
    var rock = new THREE.Color(opts.rock || 0x6a5e50), grass = new THREE.Color(opts.grass || 0x55603e), sand = new THREE.Color(0x9a8664);
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), z = p.getZ(i);
      var u = x / w + 0.5, v = z / d + 0.5; // v = 1 at the seaward edge
      var env = Math.pow(Math.sin(Math.PI * clamp01(u)), opts.shape || 0.6);
      if (opts.taper) env *= lerp(1, 0.15, Math.pow(u, 1.5));
      var ridge = fbm(u * 5 + seed, v * 2 + seed * 3, 5);
      var cliff = smooth(1.0, 0.72, v); // drops steeply to the sea
      var hh = h * env * (0.45 + 0.75 * ridge) * cliff * smooth(0.0, 0.35, v);
      p.setY(i, hh - (v > 0.98 ? 0.6 : 0));
      var c = rock.clone().lerp(grass, smooth(0.25, 0.55, hh / h) * smooth(0.85, 0.65, v));
      if (hh < 0.4) c.lerp(sand, 0.5);
      c.multiplyScalar(0.8 + 0.4 * fbm(u * 40, v * 12, 3));
      colors.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    var m = new THREE.Mesh(g, patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), { rim: 0.5 }));
    m.userData.heightAt = function (lx) { // rough top height near local x (for placing towers)
      var best = 0;
      for (var i2 = 0; i2 < p.count; i2++) if (Math.abs(p.getX(i2) - lx) < w / nx) best = Math.max(best, p.getY(i2));
      return best;
    };
    return m;
  }

  // A round stone watchtower with a parapet.
  function tower(h, r) {
    var gp = new THREE.Group();
    var mat = patch(new THREE.MeshStandardMaterial({ color: 0x8a7a64, roughness: 0.9 }), { rim: 0.8 });
    var t = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r, h, 10), mat); t.position.y = h / 2; gp.add(t);
    var top = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.05, r * 0.95, h * 0.12, 10), mat); top.position.y = h * 1.02; gp.add(top);
    for (var i = 0; i < 8; i++) {
      var c = new THREE.Mesh(unitBox, mat), a = i / 8 * Math.PI * 2;
      c.position.set(Math.cos(a) * r * 0.95, h * 1.12, Math.sin(a) * r * 0.95); c.scale.set(r * 0.3, h * 0.1, r * 0.3); gp.add(c);
    }
    return gp;
  }

  function stoneTexture() {
    var W = 256, c = canvas(W, W), g = c.getContext("2d"), rand = rng(91);
    g.fillStyle = "#6f6455"; g.fillRect(0, 0, W, W);
    var rowH = 32;
    for (var y = 0; y < W; y += rowH) {
      var off = (y / rowH) % 2 ? 26 : 0;
      for (var x = -off; x < W; x += 52 + Math.floor(rand() * 10)) {
        var v = 85 + Math.floor(rand() * 45);
        g.fillStyle = "rgb(" + v + "," + Math.round(v * 0.92) + "," + Math.round(v * 0.8) + ")";
        g.fillRect(x + 2, y + 2, 48 + rand() * 8, rowH - 4);
        g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(x + 2, y + rowH - 7, 50, 5);
        g.fillStyle = "rgba(255,240,210,0.1)"; g.fillRect(x + 2, y + 2, 50, 3);
      }
    }
    for (var i = 0; i < 400; i++) { g.fillStyle = "rgba(" + (rand() < 0.5 ? "40,50,30" : "20,18,15") + "," + (rand() * 0.12).toFixed(3) + ")"; g.fillRect(rand() * W, rand() * W, 2 + rand() * 6, 2 + rand() * 14); }
    var t = texture(c, { repeat: true });
    return t;
  }

  // A rough rock: an icosahedron pushed about by noise.
  function rockGeo(r, seed, flat) {
    var g = new THREE.IcosahedronGeometry(r, 3), p = g.attributes.position, v = new THREE.Vector3(), colors = [];
    for (var i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      var n = v.clone().normalize();
      var k = 0.75 + 0.5 * fbm(n.x * 2.2 + seed, n.y * 2.2 + n.z * 1.7 + seed, 4);
      v.multiplyScalar(k);
      v.y *= flat || 0.7;
      if (v.y < 0) v.y *= 0.4;
      p.setXYZ(i, v.x, v.y, v.z);
      var wet = smooth(0.35, -0.1, v.y / r);
      var c = new THREE.Color(0x5a5248).lerp(new THREE.Color(0x26231f), wet);
      c.multiplyScalar(0.75 + 0.5 * fbm(v.x * 3 + seed, v.z * 3, 3));
      colors.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }

  // The foreground: the salient corner of a stone bastion on its rocks,
  // a long gun run out through an embrasure toward the fleet, a sentry box
  // on the point and the Union flag over it. `pts` is the wall's footprint
  // ([x, z] pairs, the salient in the middle); `toward` is a point out at
  // sea the faces turn to. Returns the group and its rocks (for surf).
  function bastion(pts, toward) {
    var gp = new THREE.Group();
    var stone = stoneTexture();
    var wallMat = patch(new THREE.MeshStandardMaterial({ map: stone, roughness: 0.92, color: 0xe8dcc8 }), { rim: 0.35 });
    var copeMat = patch(new THREE.MeshStandardMaterial({ map: stone, roughness: 0.85, color: 0xf2e8d6 }), { rim: 0.6 });
    var H = 1.7, batter = 0.4, foot = -0.6;
    // Outward normals, turned toward the sea.
    function seg(i) {
      var a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      var nx = dz / len, nz = -dx / len, mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if ((toward[0] - mx) * nx + (toward[1] - mz) * nz < 0) { nx = -nx; nz = -nz; }
      return { a: a, b: b, len: len, nx: nx, nz: nz, dx: dx / len, dz: dz / len };
    }
    var segs = [];
    for (var i = 0; i < pts.length - 1; i++) segs.push(seg(i));
    // Corner normals (averaged) so the battered faces meet cleanly.
    function cornerN(k) {
      var n = [0, 0];
      if (k > 0) { n[0] += segs[k - 1].nx; n[1] += segs[k - 1].nz; }
      if (k < segs.length) { n[0] += segs[k].nx; n[1] += segs[k].nz; }
      var l = Math.hypot(n[0], n[1]);
      var c = k > 0 && k < segs.length ? 1 / Math.max(0.5, (segs[k - 1].nx * n[0] + segs[k - 1].nz * n[1]) / l) : 1;
      return [n[0] / l * c, n[1] / l * c];
    }
    var pos = [], uv = [], idx = [], run = 0;
    for (var k = 0; k < segs.length; k++) {
      var s = segs[k], n0 = cornerN(k), n1 = cornerN(k + 1), base = pos.length / 3;
      // bottom a, bottom b, top b, top a (the top stepped back by the batter)
      pos.push(s.a[0] + n0[0] * batter, foot, s.a[1] + n0[1] * batter, s.b[0] + n1[0] * batter, foot, s.b[1] + n1[1] * batter,
        s.b[0], H, s.b[1], s.a[0], H, s.a[1]);
      uv.push(run / 1.6, foot / 1.6, (run + s.len) / 1.6, foot / 1.6, (run + s.len) / 1.6, H / 1.6, run / 1.6, H / 1.6);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      run += s.len;
    }
    var wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    wg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    wg.setIndex(idx);
    wg.computeVertexNormals();
    // Make the faces' normals point out to sea.
    var wn = wg.attributes.normal;
    if (wn.getX(0) * segs[0].nx + wn.getZ(0) * segs[0].nz < 0) {
      for (var f = 0; f < idx.length; f += 3) { var tmp = idx[f + 1]; idx[f + 1] = idx[f + 2]; idx[f + 2] = tmp; }
      wg.setIndex(idx); wg.computeVertexNormals();
    }
    gp.add(new THREE.Mesh(wg, patch(new THREE.MeshStandardMaterial({ map: stone, roughness: 0.92, color: 0xe8dcc8, side: THREE.DoubleSide }), { rim: 0.35 })));
    function block(mat, cx, cy, cz, sx, sy, sz, ang) {
      var g = new THREE.BoxGeometry(sx, sy, sz), u = g.attributes.uv;
      for (var q = 0; q < u.count; q++) u.setXY(q, u.getX(q) * Math.max(sx, sz) / 1.6, u.getY(q) * sy / 1.6);
      var m = new THREE.Mesh(g, mat);
      m.position.set(cx, cy, cz); m.rotation.y = ang;
      gp.add(m);
      return m;
    }
    var gunAt = null;
    segs.forEach(function (s, k) {
      var ang = Math.atan2(-s.dz, s.dx);
      // The cordon: a rounded string course just below the parapet.
      block(copeMat, (s.a[0] + s.b[0]) / 2 + s.nx * 0.08, H - 0.05, (s.a[1] + s.b[1]) / 2 + s.nz * 0.08, s.len + 0.3, 0.16, 0.35, ang);
      // Merlons and embrasures; the gun stands in the first embrasure from the salient.
      var unit = 2.1, n = Math.max(1, Math.floor(s.len / unit));
      for (var m = 0; m < n; m++) {
        var f0 = (m * unit + 0.15) / s.len, f1 = Math.min(1, (m * unit + unit - 0.75) / s.len);
        if (f1 <= f0) continue;
        var cx = s.a[0] + (s.b[0] - s.a[0]) * (f0 + f1) / 2 - s.nx * 0.35, cz = s.a[1] + (s.b[1] - s.a[1]) * (f0 + f1) / 2 - s.nz * 0.35;
        var len = (f1 - f0) * s.len;
        block(wallMat, cx, H + 0.38, cz, len, 0.78, 1.0, ang);
        block(copeMat, cx, H + 0.8, cz, len + 0.06, 0.1, 1.08, ang);
        var gapF = (m * unit + unit - 0.4) / s.len;
        if (!gunAt && gapF < 1 && ((k === 0 && m === n - 1) || (k === 1 && m === 0))) {
          gunAt = { x: s.a[0] + (s.b[0] - s.a[0]) * (k === 0 ? gapF : (m * unit - 0.2) / s.len), z: s.a[1] + (s.b[1] - s.a[1]) * (k === 0 ? gapF : (m * unit - 0.2) / s.len), nx: s.nx, nz: s.nz };
        }
      }
    });
    // A sentry box on the salient: round, domed, with a slit.
    var sal = pts[Math.floor(pts.length / 2)], cn = cornerN(Math.floor(pts.length / 2));
    var box = new THREE.Group();
    var drum = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.05, 16), wallMat); drum.position.y = 0.52; box.add(drum);
    var corbel = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.75, 16), wallMat); corbel.rotation.x = Math.PI; corbel.position.y = -0.37; box.add(corbel);
    var ring = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 16), copeMat); ring.position.y = 1.06; box.add(ring);
    var dome = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), copeMat); dome.position.y = 1.1; dome.scale.y = 1.25; box.add(dome);
    var fin = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 8), copeMat); fin.position.y = 1.7; box.add(fin);
    var slitMat = new THREE.MeshBasicMaterial({ color: 0x080604 });
    var slit = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.36, 0.05), slitMat); slit.position.set(0, 0.62, 0.35); box.add(slit);
    box.position.set(sal[0] + cn[0] * 0.25, H + 0.12, sal[1] + cn[1] * 0.25);
    box.rotation.y = Math.atan2(cn[0], cn[1]);
    gp.add(box);
    // The flag over the bastion.
    var poleMat = patch(new THREE.MeshStandardMaterial({ color: 0x3a2c1e, roughness: 0.8 }), { rim: 1 });
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 3.2, 6), poleMat);
    var pp = [sal[0] - cn[0] * 3.2, sal[1] - cn[1] * 3.2];
    pole.position.set(pp[0], H + 1.6, pp[1]); gp.add(pole);
    var flag = new THREE.Mesh(flagGeometry(0.95, 0.6, 0, 12), flagMaterial("union"));
    flag.position.set(pp[0], H + 2.88, pp[1]);
    gp.add(flag);
    gp.userData.flag = flag;
    // The gun: a long 24-pounder on a garrison carriage, run out.
    var iron = patch(new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.42, metalness: 0.55 }), { rim: 0.6 });
    var wood = patch(new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.85 }), { rim: 0.5 });
    var gun = new THREE.Group();
    var prof = [[0, -1.2], [0.2, -1.2], [0.24, -1.12], [0.27, -1.0], [0.27, -0.55], [0.24, -0.5], [0.23, 0.1], [0.2, 0.15], [0.19, 0.95], [0.23, 1.03], [0.24, 1.1], [0.21, 1.16], [0.14, 1.16], [0.14, 1.0]];
    var barrel = new THREE.Mesh(new THREE.LatheGeometry(prof.map(function (p) { return new THREE.Vector2(p[0], p[1]); }), 20), iron);
    barrel.rotation.x = Math.PI / 2;
    var knob = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), iron); knob.position.z = -1.26;
    var bore = new THREE.Mesh(new THREE.CircleGeometry(0.13, 14), slitMat); bore.position.z = 1.165;
    var bg = new THREE.Group(); bg.add(barrel); bg.add(knob); bg.add(bore);
    bg.position.set(0, 0.6, 0.55); bg.rotation.x = -0.05;
    gun.add(bg);
    [-0.32, 0.32].forEach(function (x) { var c = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 1.5), wood); c.position.set(x, 0.3, 0.2); gun.add(c); });
    [[-0.42, 0.75], [0.42, 0.75], [-0.42, -0.4], [0.42, -0.4]].forEach(function (w) {
      var wh = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 12), wood); wh.rotation.z = Math.PI / 2; wh.position.set(w[0], 0.17, w[1]); gun.add(wh);
    });
    if (gunAt) {
      gun.position.set(gunAt.x - gunAt.nx * 1.0, H - 0.1, gunAt.z - gunAt.nz * 1.0);
      gun.rotation.y = Math.atan2(toward[0] - gunAt.x, toward[1] - gunAt.z);
      gp.add(gun);
      gp.userData.muzzle = new THREE.Vector3(gunAt.x + gunAt.nx * 0.95, H + 0.5, gunAt.z + gunAt.nz * 0.95);
    }
    // Rocks along the foot of the wall.
    var rockMat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), { rim: 0.5 });
    var rocks = [], rr = rng(17);
    segs.forEach(function (s) {
      for (var d = 0.4; d < s.len; d += 1.7 + rr() * 1.2) {
        var r = 0.7 + rr() * 1.0, x = s.a[0] + s.dx * d + s.nx * (0.5 + rr() * 0.6), z = s.a[1] + s.dz * d + s.nz * (0.5 + rr() * 0.6);
        var m = new THREE.Mesh(rockGeo(r, rr() * 10, 0.55 + rr() * 0.25), rockMat);
        m.position.set(x, -0.15, z); m.rotation.y = rr() * 6;
        gp.add(m);
        rocks.push([x, z, r * 0.95]);
      }
    });
    gp.userData.rocks = rocks;
    return gp;
  }

  function gull() {
    var g = new THREE.Group();
    var mat = patch(new THREE.MeshLambertMaterial({ color: 0xe8e2d6, side: THREE.DoubleSide }), { rim: 1.4 });
    var wing = new THREE.BufferGeometry();
    wing.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, -0.12, 0, 0.45, 0.1, 0, 0.08, 0.1, 0, 0.08, -0.12, 0, 0.45, -0.05, 0, 0.55], 3));
    wing.computeVertexNormals();
    var l = new THREE.Mesh(wing, mat), r = new THREE.Mesh(wing, mat);
    r.scale.z = -1;
    var b = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 5).rotateZ(-Math.PI / 2), mat);
    g.add(l); g.add(r); g.add(b);
    g.userData.wings = [l, r];
    return g;
  }

  EE.titleModels = {
    U: U, patch: patch, ship: ship, TYPES: TYPES, headland: headland, tower: tower, bastion: bastion, gull: gull,
    flagTexture: flagTexture
  };
})();
