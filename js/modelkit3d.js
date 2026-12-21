// modelkit3d.js: what the battle's 3D models are made from. Shared by the
// ships (hulls3d, ships3d) and the batteries (towers3d).
//   - Kit collects small parts (planks, stones, guns, men), each with a colour
//     and a tag, and merges them into one geometry. A whole hull or fort is
//     then one draw call.
//   - materials(opts) makes the matching set of materials: paint (wood, stone,
//     iron, glass and lamps, told apart by the tag), sail, flag and rope. One
//     vertex program drops masts and breaks hulls in two, one fragment program
//     adds plank lines, shot holes, scorching, torn canvas and lit windows, all
//     from a few uniforms per ship. Nothing is rebuilt while ships fight.
//   - G holds the uniforms every model shares: time, night, wind, the light of
//     the England Expects signal, the glint of a finished upgrade.
// Browser only.
(function () {
  "use strict";
  if (typeof THREE === "undefined") return;

  // What a part is made of; the shader treats each differently.
  var KIND = { plain: 0, deck: 1, hull: 2, trim: 3, metal: 4, brass: 5 };

  var G = {
    uTime: { value: 0 }, uNight: { value: 0 }, uWind: { value: new THREE.Vector2(0.9, 0.35) },
    uGust: { value: 1 },                             // how hard flags fly (more while the signal flies)
    uSignal: { value: new THREE.Vector4(-99, 0, 0, 0) }, // x: where the light has got to, y: steady gleam, z: strength of the light
    uBuilt: { value: new THREE.Vector4(0, 0, 0, 0) },   // x, z of the last battery built or raised, w: its glint
    uRope: { value: 0.6 }                            // rigging fades out as the camera draws back
  };

  // ---------------- a small seeded random source ----------------
  // Models must come out the same every time, and nothing here may touch the
  // game's own state, so each kit draws from its own sequence.
  function rand(a, b) {
    var h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // ---------------- geometry ----------------

  var geos = {};
  function geo(key, make) {
    if (!geos[key]) { var g = make(); geos[key] = g.index ? g.toNonIndexed() : g; geos[key].userData.shared = true; }
    return geos[key];
  }
  var shapes = {
    box: function () { return geo("box", function () { return new THREE.BoxGeometry(1, 1, 1); }); },
    // radius 1 at the foot, `top` at the head, height 1, standing on y = 0
    cyl: function (seg, top, open) {
      return geo("cyl" + seg + "_" + top + (open ? "o" : ""), function () {
        var g = new THREE.CylinderGeometry(top, 1, 1, seg, 1, !!open); g.translate(0, 0.5, 0); return g;
      });
    },
    ball: function (seg) { return geo("ball" + seg, function () { return new THREE.SphereGeometry(1, seg, Math.max(3, seg >> 1)); }); },
    // pitched roof: ridge along x, 1 x 1 x 1, standing on y = 0
    roof: function () {
      return geo("roof", function () {
        var P = [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0, -0.5, 0, -0.5, 0.5, 0, -0.5];
        var g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(12), 2));
        g.setIndex([0, 1, 2, 0, 2, 3, 5, 4, 3, 5, 3, 2, 1, 5, 2, 4, 0, 3]);
        return g;
      });
    }
  };

  // A grid surface from fn(u, v) -> [x, y, z], with uv = (u, v).
  function sheet(fn, nu, nv) {
    var pos = [], uv = [], idx = [], i, j;
    for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) {
      var p = fn(i / nu, j / nv);
      pos.push(p[0], p[1], p[2]); uv.push(i / nu, j / nv);
    }
    for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) {
      var a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // ---------------- the kit ----------------

  var M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();
  var UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color(), HSL = {};

  // seed: colour variation comes out the same every time.
  function Kit(seed) {
    this.parts = []; this.seed = seed || 1; this.n = 0;
    this.vary = 0;          // how much each part's shade may wander
    this.tag = {};          // what the next parts are: see tagged()
  }
  // Runs fn with these tag fields set: kind (KIND), mast (1-3: falls with that
  // mast), ref (height that decides whether it goes when a mast breaks), half
  // (1 fore, -1 aft; by position if left out), glow (0-1: lit at night), id
  // (0-1: for trim, how much damage carries it away).
  Kit.prototype.tagged = function (t, fn) {
    var old = this.tag; this.tag = Object.assign({}, old, t); fn.call(this, this); this.tag = old; return this;
  };
  Kit.prototype.push = function (g, colour) {
    if (g.index) g = g.toNonIndexed();
    this.parts.push({ g: g, c: colour, t: this.tag, j: this.vary ? (rand(this.seed, this.n++) - 0.5) * 2 * this.vary : 0 });
    return this;
  };
  Kit.prototype.add = function (g, colour, x, y, z, sx, sy, sz, rx, ry, rz, order) {
    E.set(rx || 0, ry || 0, rz || 0, order || "XYZ");
    M.compose(P.set(x, y, z), Q.setFromEuler(E), S.set(sx, sy, sz));
    var c = g.index ? g.toNonIndexed() : g.clone();
    return this.push(c.applyMatrix4(M), colour);
  };
  // A box centred on (x, y, z), w along x, h up, d along z; ry turns it.
  Kit.prototype.box = function (colour, x, y, z, w, h, d, ry, rx, rz) { return this.add(shapes.box(), colour, x, y, z, w, h, d, rx, ry, rz); };
  // An upright round part standing on y.
  Kit.prototype.cyl = function (colour, x, y, z, r, h, seg, top) { return this.add(shapes.cyl(seg || 8, top === undefined ? 1 : top), colour, x, y, z, r, h, r); };
  Kit.prototype.ball = function (colour, x, y, z, r, seg, sy) { return this.add(shapes.ball(seg || 6), colour, x, y, z, r, r * (sy || 1), r); };
  Kit.prototype.roof = function (colour, x, y, z, w, h, d, ry) { return this.add(shapes.roof(), colour, x, y, z, w, h, d, 0, ry || 0, 0); };
  // A round spar from a to b, r0 thick at a and r1 at b.
  Kit.prototype.spar = function (colour, a, b, r0, r1, seg) {
    P.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    var len = P.length();
    if (len < 1e-5) return this;
    Q.setFromUnitVectors(UP, P.divideScalar(len));
    var g = shapes.cyl(seg || 5, Math.round((r1 === undefined ? 1 : r1 / r0) * 20) / 20).clone();
    M.compose(P.set(a[0], a[1], a[2]), Q, S.set(r0, len, r0));
    return this.push(g.applyMatrix4(M), colour);
  };
  // A flat board between two points, w wide and h thick, upright.
  Kit.prototype.board = function (colour, a, b, w, h) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], flat = Math.hypot(dx, dz);
    return this.add(shapes.box(), colour, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.hypot(flat, dy), h, w, 0, -Math.atan2(dz, dx), Math.atan2(dy, flat), "YZX");
  };
  // Triangles given as a flat list of corners; colours one per triangle or one for all.
  Kit.prototype.tris = function (list, colour) {
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(list, 3));
    return this.push(g, colour);
  };
  // A man about h tall, standing at (x, y, z) and facing ry. pose: "stand", "aim", "sit", "haul".
  Kit.prototype.man = function (x, y, z, h, o) {
    o = o || {};
    var ry = o.ry || 0, c = Math.cos(ry), s = Math.sin(ry), k = this;
    var at = function (fx, fy, fz) { return [x + (fx * c - fz * s) * h, y + fy * h, z + (fx * s + fz * c) * h]; };
    var bx = function (col, fx, fy, fz, w, hh, d, rz) { var p = at(fx, fy, fz); k.box(col, p[0], p[1], p[2], w * h, hh * h, d * h, -ry, 0, rz || 0); };
    var sit = o.pose === "sit", up = sit ? -0.24 : 0;
    if (!sit) { bx(o.legs || 0xece7da, 0, 0.17, 0.08, 0.15, 0.34, 0.13); bx(o.legs || 0xece7da, 0, 0.17, -0.08, 0.15, 0.34, 0.13); }
    bx(o.coat || 0xb3201f, 0, 0.5 + up, 0, 0.23, 0.36, 0.36);                 // body
    if (o.belts) { // white crossbelts, front and back
      var B = function (sgn, front) { var p = at(front * 0.118, 0.52 + up, 0); k.add(shapes.box(), 0xf6f1e4, p[0], p[1], p[2], 0.012 * h, 0.44 * h, 0.06 * h, sgn * 0.62, -ry, 0, "YXZ"); };
      B(1, 1); B(-1, 1); B(1, -1);
      bx(0xf6f1e4, 0, 0.33 + up, 0, 0.25, 0.045, 0.38);
    }
    var head = at(0, 0.8 + up, 0); this.ball(o.skin || 0xe3b48e, head[0], head[1], head[2], 0.13 * h, 6, 1.1);
    if (o.hat === "shako") { // the marines' round black hat with a white band
      var b0 = at(0, 0.86 + up, 0); this.cyl(0x17181c, b0[0], b0[1], b0[2], 0.19 * h, 0.035 * h, 8); this.cyl(0x17181c, b0[0], b0[1], b0[2], 0.13 * h, 0.23 * h, 8, 0.92);
      this.cyl(0xe9e2cf, b0[0], b0[1] + 0.035 * h, b0[2], 0.137 * h, 0.03 * h, 8);
      if (o.plume) bx(o.plume, 0.02, 1.12 + up, 0.12, 0.05, 0.2, 0.05);
    } else if (o.hat === "bicorne") {
      var b1 = at(0, 0.88 + up, 0); this.add(shapes.roof(), 0x17181c, b1[0], b1[1], b1[2], 0.2 * h, 0.17 * h, 0.46 * h, 0, -ry, 0);
      bx(0xd9ad48, 0.09, 0.95 + up, 0, 0.03, 0.1, 0.05);
    } else if (o.hat) { var b2 = at(0, 0.84 + up, 0); this.cyl(o.hat, b2[0], b2[1], b2[2], 0.15 * h, 0.12 * h, 6, 0.7); }
    if (o.epaulettes) { bx(0xd9ad48, 0, 0.68, 0.17, 0.16, 0.05, 0.12); bx(0xd9ad48, 0, 0.68, -0.17, 0.16, 0.05, 0.12); }
    var arm = o.coat || 0xb3201f;
    if (o.pose === "aim") { bx(arm, 0.2, 0.62, 0.17, 0.34, 0.11, 0.11); bx(arm, 0.17, 0.6, -0.14, 0.3, 0.11, 0.11); }
    else if (o.pose === "haul" || sit) { bx(arm, 0.18, 0.55 + up, 0.17, 0.32, 0.1, 0.1, -0.25); bx(arm, 0.18, 0.55 + up, -0.17, 0.32, 0.1, 0.1, -0.25); }
    else { bx(arm, 0, 0.47, 0.22, 0.12, 0.32, 0.1); bx(arm, 0, 0.47, -0.22, 0.12, 0.32, 0.1); }
    return this;
  };

  // One geometry from every part: position, normal, uv, colour, aPart
  // (mast, half, kind, glow) and aRef (height that decides, id).
  // smooth: keep the parts' own normals (sails); solid models are flat shaded.
  Kit.prototype.merge = function (smooth) {
    if (!this.parts.length) return null;
    var n = 0, o = 0;
    this.parts.forEach(function (p) { n += p.g.attributes.position.count; });
    var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3), part = new Float32Array(n * 4), ref = new Float32Array(n * 2);
    this.parts.forEach(function (p) {
      var a = p.g.attributes, c = a.position.count, t = p.t, X = a.position.array;
      pos.set(X, o * 3);
      if (a.normal && smooth) nor.set(a.normal.array, o * 3);
      if (a.uv) uv.set(a.uv.array, o * 2);
      var list = Array.isArray(p.c) ? p.c : null;
      for (var i = 0; i < c; i++) {
        if (i % 3 === 0 || !list) {
          C.setHex(list ? list[(i / 3) | 0] : p.c === undefined ? 0xffffff : p.c);
          if (p.j) { C.getHSL(HSL); C.setHSL(HSL.h, HSL.s, Math.max(0, Math.min(1, HSL.l * (1 + p.j)))); }
        }
        var k = o + i, t0 = (i - i % 3) * 3;
        col[k * 3] = C.r; col[k * 3 + 1] = C.g; col[k * 3 + 2] = C.b;
        part[k * 4] = t.mast || 0;
        part[k * 4 + 1] = t.half !== undefined ? t.half : (X[t0] + X[t0 + 3] + X[t0 + 6]) >= 0 ? 1 : -1;
        part[k * 4 + 2] = t.kind || 0; part[k * 4 + 3] = t.glow || 0;
        ref[k * 2] = t.ref || 0; ref[k * 2 + 1] = t.id || 0;
      }
      o += c;
    });
    var g = new THREE.BufferGeometry();
    var set = function (name, arr, size) { g.setAttribute(name, new THREE.BufferAttribute(arr, size)); };
    set("position", pos, 3); set("normal", nor, 3); set("uv", uv, 2); set("color", col, 3); set("aPart", part, 4); set("aRef", ref, 2);
    if (!smooth) g.computeVertexNormals();
    g.computeBoundingSphere(); g.computeBoundingBox();
    g.userData.shared = true;
    this.parts = [];
    return g;
  };

  // Rigging: lines, each { a, b, mast, ref }.
  function ropeGeometry(lines) {
    if (!lines.length) return null;
    var pos = [], part = [], ref = [];
    lines.forEach(function (l) {
      [l.a, l.b].forEach(function (p) {
        pos.push(p[0], p[1], p[2]);
        part.push(l.mast || 0, (l.a[0] + l.b[0]) >= 0 ? 1 : -1, 0, 0); ref.push(l.ref || 0, 0);
      });
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 4));
    g.setAttribute("aRef", new THREE.Float32BufferAttribute(ref, 2));
    g.userData.shared = true;
    return g;
  }

  // Flags: each { row (of the flag sheet), at: [x, y, z] top of the hoist, w, h,
  // taper, mast }. The cloth is laid out aft; the shader turns it downwind.
  var ROWS = 8;
  function flagGeometry(flags) {
    if (!flags.length) return null;
    var kit = new Kit();
    flags.forEach(function (f) {
      var g = sheet(function (u, v) {
        var hh = f.h * (1 - (f.taper || 0) * u);
        return [f.at[0] - u * f.w, f.at[1] - f.h / 2 + (v - 0.5) * hh, f.at[2]];
      }, 7, 1).toNonIndexed(), U = g.attributes.uv;
      for (var i = 0; i < U.count; i++) U.setY(i, 1 - (f.row + 0.96 - U.getY(i) * 0.92) / ROWS);
      kit.tag = { mast: f.mast || 0, half: f.at[0] >= 0 ? 1 : -1, glow: f.w, kind: f.lift || 0, ref: f.at[0], id: f.at[2] };
      kit.push(g, 0xffffff);
    });
    return kit.merge(true);
  }

  // ---------------- textures ----------------

  function canvasTex(w, h, paint) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    paint(c.getContext("2d"), w, h);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.userData.shared = true;
    return t;
  }

  // Sailcloth: panel seams, reef bands with their points, a darker bolt rope.
  var sailTex = null;
  function sailTexture() {
    return sailTex || (sailTex = canvasTex(128, 128, function (g, w, h) {
      g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
      for (var x = 0; x < 8; x++) {
        g.fillStyle = "rgba(120,92,52," + (0.02 + (x * 37 % 5) * 0.012) + ")"; g.fillRect(x * 16, 0, 16, h);
        g.fillStyle = "rgba(110,84,50,0.26)"; g.fillRect(x * 16, 0, 1.6, h);
      }
      [24, 40].forEach(function (y) {
        g.fillStyle = "rgba(120,92,56,0.16)"; g.fillRect(0, y, w, 4);
        g.fillStyle = "rgba(96,70,40,0.5)"; for (var k = 4; k < w; k += 10) g.fillRect(k, y + 1, 1.6, 9);
      });
      g.strokeStyle = "rgba(96,70,42,0.6)"; g.lineWidth = 5; g.strokeRect(1, 1, w - 2, h - 2);
    }));
  }

  function bars(g, x, y, w, h, cols, upright) {
    cols.forEach(function (c, i) {
      var n = cols.length; g.fillStyle = c;
      if (upright) g.fillRect(x + i * w / n, y, w / n + 1, h); else g.fillRect(x, y + i * h / n, w, h / n + 1);
    });
  }
  function union(g, x, y, w, h) {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = "#1f3a7a"; g.fillRect(x, y, w, h);
    [["#fff", 0.22], ["#c8102e", 0.08]].forEach(function (s) {
      g.strokeStyle = s[0]; g.lineWidth = h * s[1];
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke();
    });
    g.fillStyle = "#fff"; g.fillRect(x + w * 0.41, y, w * 0.18, h); g.fillRect(x, y + h * 0.32, w, h * 0.36);
    g.fillStyle = "#c8102e"; g.fillRect(x + w * 0.45, y, w * 0.1, h); g.fillRect(x, y + h * 0.4, w, h * 0.2);
    g.restore();
  }
  function cross(g, w, h, field, arm, at) {
    g.fillStyle = field; g.fillRect(0, 0, w, h);
    g.fillStyle = arm; g.fillRect(w * at - h * 0.1, 0, h * 0.2, h); g.fillRect(0, h * 0.4, w, h * 0.2);
  }
  function gilt(g, w, h) { g.strokeStyle = "#e0b64e"; g.lineWidth = h * 0.16; g.strokeRect(0, 0, w, h); }

  // Rows of the flag sheet. Enemy fleets: 0 ensign, 1 pennant, 2 admiral's
  // flag. British: 0 white ensign, 1 pennant, 2 Union, 3 St George (Nelson's
  // flag as admiral), 4-7 flags of the signal book.
  var FLAG = { ensign: 0, pennant: 1, command: 2, george: 3, signal: 4 };
  var TRI = ["#23479f", "#f7f3e8", "#d32c2c"];
  var SHEETS = {
    france: [
      function (g, w, h) { bars(g, 0, 0, w, h, TRI, true); },
      function (g, w, h) { bars(g, 0, 0, w, h, TRI, true); },
      function (g, w, h) { bars(g, 0, 0, w, h, TRI, true); gilt(g, w, h); }],
    denmark: [
      function (g, w, h) { cross(g, w, h, "#c8102e", "#fff", 0.34); },
      function (g, w, h) { cross(g, w, h, "#c8102e", "#fff", 0.1); },
      function (g, w, h) { cross(g, w, h, "#c8102e", "#fff", 0.34); gilt(g, w, h); }],
    spain: [
      function (g, w, h) { bars(g, 0, 0, w, h, ["#c60b1e", "#f6c500", "#f6c500", "#c60b1e"]); g.fillStyle = "#a0141c"; g.fillRect(w * 0.24, h * 0.34, w * 0.11, h * 0.32); },
      function (g, w, h) { bars(g, 0, 0, w, h, ["#c60b1e", "#f6c500", "#c60b1e"]); },
      function (g, w, h) { bars(g, 0, 0, w, h, ["#c60b1e", "#f6c500", "#f6c500", "#c60b1e"]); gilt(g, w, h); }],
    raider: [
      function (g, w, h) { g.fillStyle = "#16130f"; g.fillRect(0, 0, w, h); g.fillStyle = "#c8432b"; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.5, h / 2); g.lineTo(0, h); g.fill(); },
      function (g, w, h) { g.fillStyle = "#16130f"; g.fillRect(0, 0, w, h); g.fillStyle = "#c8432b"; g.fillRect(0, 0, w * 0.16, h); }],
    britain: [
      function (g, w, h) { cross(g, w, h, "#f7f4ea", "#c8102e", 0.5); union(g, 0, 0, w * 0.42, h * 0.42); },
      function (g, w, h) { g.fillStyle = "#c8102e"; g.fillRect(0, 0, w, h); g.fillStyle = "#f7f4ea"; g.fillRect(0, 0, w * 0.18, h); g.fillStyle = "#c8102e"; g.fillRect(w * 0.07, 0, w * 0.04, h); g.fillRect(0, h * 0.4, w * 0.18, h * 0.2); },
      function (g, w, h) { union(g, 0, 0, w, h); },
      function (g, w, h) { cross(g, w, h, "#f7f4ea", "#c8102e", 0.5); },
      function (g, w, h) { g.fillStyle = "#d8b13a"; g.fillRect(0, 0, w, h); g.fillStyle = "#1f3a7a"; g.beginPath(); g.moveTo(w, 0); g.lineTo(w, h); g.lineTo(0, h); g.fill(); },
      function (g, w, h) { bars(g, 0, 0, w, h, ["#1f3a7a", "#f7f4ea", "#1f3a7a"]); },
      function (g, w, h) { g.fillStyle = "#c8282d"; g.fillRect(0, 0, w, h); g.fillStyle = "#f7f4ea"; g.fillRect(w * 0.28, h * 0.28, w * 0.44, h * 0.44); },
      function (g, w, h) { g.fillStyle = "#f7f4ea"; g.fillRect(0, 0, w, h); g.fillStyle = "#c8282d"; g.fillRect(w / 2, 0, w / 2, h / 2); g.fillRect(0, h / 2, w / 2, h / 2); }]
  };
  var sheets = {};
  function flagSheet(name) {
    return sheets[name] || (sheets[name] = canvasTex(128, 512, function (g, w, h) {
      var rows = SHEETS[name] || SHEETS.france, rh = h / ROWS;
      rows.forEach(function (paint, i) {
        g.save(); g.translate(0, i * rh); g.beginPath(); g.rect(0, 0, w, rh); g.clip(); paint(g, w, rh);
        g.fillStyle = "rgba(255,255,255,0.75)"; g.fillRect(0, 0, 3, rh); // the canvas edge the halyard is sewn to
        g.restore();
      });
    }));
  }

  // ---------------- shaders ----------------

  var NOISE = [
    "float eeHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }",
    "float eeNoise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);",
    "  return mix(mix(eeHash(i), eeHash(i + vec2(1.0, 0.0)), f.x), mix(eeHash(i + vec2(0.0, 1.0)), eeHash(i + vec2(1.0, 1.0)), f.x), f.y); }"
  ].join("\n");

  // Falling masts and a broken back. uFall[mast]: foot of the break (x, y),
  // which way it goes over, and how far. uSplit: how far the halves have parted.
  var DEFORM = [
    "attribute vec4 aPart; attribute vec2 aRef;",
    "uniform vec4 uFall[3], uRipple; uniform float uSplit, uHurt, uTime;",
    "void eeTurn(inout vec3 p, inout vec3 n, vec3 c, vec3 ax, float a) {",
    "  float k = cos(a), s = sin(a); p -= c;",
    "  p = p * k + cross(ax, p) * s + ax * dot(ax, p) * (1.0 - k) + c;",
    "  n = n * k + cross(ax, n) * s + ax * dot(ax, n) * (1.0 - k);",
    "}",
    "float eeDeform(inout vec3 p, inout vec3 n, float ref) {",
    "  float gone = 0.0; int m = int(aPart.x + 0.5);",
    "  if (m > 0) {",
    "    vec4 F = m == 1 ? uFall[0] : m == 2 ? uFall[1] : uFall[2];",
    "    if (abs(F.w) > 0.002 && ref >= F.y - 0.001) { eeTurn(p, n, vec3(F.x, F.y, 0.0), vec3(cos(F.z), 0.0, sin(F.z)), F.w); gone = abs(F.w); }",
    "  }",
    "  if (uSplit > 0.0) { eeTurn(p, n, vec3(0.0), vec3(0.0, 0.0, 1.0), aPart.y * uSplit); p.x += aPart.y * uSplit * 0.12; }",
    "  return gone;",
    "}"
  ].join("\n");

  function inject(mat, key, uniforms, vert, frag) {
    mat.onBeforeCompile = function (sh) {
      Object.keys(uniforms).forEach(function (k) { sh.uniforms[k] = uniforms[k]; });
      var edit = function (src, map) {
        Object.keys(map).forEach(function (k) {
          var inc = "#include <" + k + ">";
          src = src.replace(inc, k === "common" ? inc + "\n" + map[k] : k[0] === "!" ? inc : inc + "\n" + map[k]);
        });
        return src;
      };
      sh.vertexShader = edit(sh.vertexShader, vert);
      if (frag) sh.fragmentShader = edit(sh.fragmentShader, frag);
    };
    mat.customProgramCacheKey = function () { return "ee-kit-" + key; };
    mat.userData.shared = true;
    return mat;
  }

  var BREAK = "if (aPart.z > 2.5 && aPart.z < 3.5 && aRef.y > 0.0 && uHurt > aRef.y) transformed = vec3(0.0, -0.05, 0.0);"; // trim shot away

  // Ship's guns run in as a broadside ripples past them, bow to stern: uRipple
  // holds the seconds since each side fired (starboard, port), hull length, reach.
  var RECOIL = [
    "if (aPart.z > 3.5 && aPart.z < 4.5 && aRef.y > 0.5) {",
    "  float rt = (position.z > 0.0 ? uRipple.x : uRipple.y) - (0.5 - position.x / uRipple.z) * 0.42;",
    "  if (rt > 0.0 && rt < 1.2) transformed.z -= sign(position.z) * uRipple.w * min(1.0, rt * 25.0) * (1.0 - smoothstep(0.15, 1.2, rt));",
    "}"
  ].join("\n");

  // detail: plank lines and shot holes (High and Low both; Low skips plank lines).
  function paintMaterial(D, detail) {
    var U = Object.assign({}, G, D);
    return inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.0, flatShading: true, side: THREE.DoubleSide }),
      "paint" + (detail ? 1 : 0), U, {
        common: DEFORM + "\nvarying vec3 vL; varying vec4 vPart; varying vec2 vWP;",
        begin_vertex: "vL = position; vPart = aPart; vec3 eeN = objectNormal;\n" + BREAK + "\n" + RECOIL + "\neeDeform(transformed, eeN, aRef.x);\nvWP = (modelMatrix * vec4(transformed, 1.0)).xz;"
      }, {
        common: NOISE + "\n" + [
          "varying vec3 vL; varying vec4 vPart; varying vec2 vWP;",
          "uniform vec4 uHoles[8]; uniform float uHurt, uSeed, uNight, uTime, uAlly, uChar, uPlank; uniform vec4 uSignal, uBuilt;",
          "float eeEmber;",
          "float eeLines(float v, float w) { float f = abs(fract(v) - 0.5), a = fwidth(v); return smoothstep(0.5 - w - a, 0.5 - w * 0.3, f) * (1.0 - smoothstep(0.3, 0.9, a)); }"
        ].join("\n"),
        color_fragment: [
          "eeEmber = 0.0;",
          "float kd = floor(vPart.z + 0.5);",
          detail ? [
            "if (kd == 1.0) {", // deck: planks along the ship, with staggered butts
            "  float pl = vL.z * uPlank; float row = floor(pl);",
            "  diffuseColor.rgb *= 1.0 - 0.42 * max(eeLines(pl, 0.05), eeLines(vL.x * 7.0 + eeHash(vec2(row, 3.0)), 0.012));",
            "  diffuseColor.rgb *= 0.93 + 0.14 * eeHash(vec2(row, floor(vL.x * 7.0 + eeHash(vec2(row, 3.0)) + 0.5)));",
            "} else if (kd == 2.0) {", // hull: strakes
            "  diffuseColor.rgb *= 1.0 - 0.2 * eeLines(vL.y * 48.0, 0.05);",
            "}"
          ].join("\n") : "",
          "if (uHurt > 0.001 && (kd == 1.0 || kd == 2.0)) {",
          "  float sm = eeNoise2(vL.xy * vec2(9.0, 14.0) + uSeed) * 0.6 + eeNoise2(vL.xz * 23.0 + uSeed * 2.0) * 0.4;",
          "  diffuseColor.rgb *= 1.0 - (0.35 + 0.35 * uChar) * smoothstep(0.75 - uHurt * 0.55, 1.0 - uHurt * 0.35, sm);", // smoke and scorching
          "  for (int i = 0; i < 8; i++) {",
          "    vec4 H = uHoles[i];", // x, y, side (+1 or -1), radius; or, in the deck, x, -, z, radius
          "    if (H.w <= 0.0 || (kd == 2.0 ? H.z * sign(vL.z) < 0.5 : abs(H.z) > 0.5)) continue;",
          "    vec2 d = kd == 1.0 ? vL.xz - H.xz : vL.xy - H.xy;",
          "    float a = atan(d.y, d.x), r = length(d) * (1.0 + 0.16 * sin(a * 3.0 + H.x * 90.0) + 0.12 * sin(a * 7.0 + H.y * 70.0));",
          "    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.24, 0.11) * (0.7 + 0.5 * step(0.5, fract(a * 2.4 + H.x * 40.0))), 1.0 - smoothstep(H.w * 1.15, H.w * 1.45, r));", // torn oak round the hole
          "    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.008, 0.006), 1.0 - smoothstep(H.w * 0.8, H.w, r));",
          "    eeEmber += uChar * (1.0 - smoothstep(H.w * 0.7, H.w * 1.15, r)) * (0.5 + 0.5 * sin(uTime * 5.0 + H.x * 50.0));",
          "  }",
          "}"
        ].join("\n"),
        roughnessmap_fragment: "if (kd > 3.5) roughnessFactor = kd > 4.5 ? 0.36 : 0.46;",
        metalnessmap_fragment: "if (kd > 3.5) metalnessFactor = kd > 4.5 ? 0.55 : 0.45;",
        emissivemap_fragment: [
          "float lampN = max(uNight, 0.12);",
          "totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.74, 0.36) * vPart.w * lampN * 2.2;",
          "totalEmissiveRadiance += vec3(1.0, 0.28, 0.04) * eeEmber * 0.7;",
          // The signal: a band of gold light crosses the line of batteries, then brass and iron keep a gleam.
          "float sw = uAlly * uSignal.z * (1.0 - smoothstep(0.0, 1.5, abs(vWP.x - uSignal.x)));",
          "float gl = uAlly * uSignal.y * (kd > 3.5 ? 0.8 : 0.2) * (0.8 + 0.2 * sin(uTime * 3.0 + vWP.x));",
          "totalEmissiveRadiance += diffuseColor.rgb * vec3(0.8, 0.88, 1.1) * uNight * 0.16;", // moonlight, so guns and hulls read at the Nile by night
          "float bu = uBuilt.w * (1.0 - smoothstep(0.4, 0.75, distance(vWP, uBuilt.xy)));",
          "totalEmissiveRadiance += vec3(1.0, 0.72, 0.28) * (sw * 0.6 + gl + bu * 0.42) * (0.35 + diffuseColor.rgb);"
        ].join("\n")
      });
  }

  function sailMaterial(D, colour) {
    var U = Object.assign({}, G, D);
    return inject(new THREE.MeshStandardMaterial({ color: colour, map: sailTexture(), roughness: 0.95, side: THREE.DoubleSide, vertexColors: true,
      emissive: new THREE.Color(colour).multiplyScalar(0.16) }), "sail", U, {
      common: DEFORM + "\nuniform float uGust; varying vec2 vS; varying vec2 vRef;",
      begin_vertex: [
        "vS = uv; vRef = aRef;",
        "vec3 eeW = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;",
        "float ph = eeW.x * 1.7 + eeW.z * 1.1 + aRef.y * 9.0;",
        "float pin = sin(3.14159 * clamp(uv.x, 0.0, 1.0)) * (0.3 + 0.7 * sin(3.14159 * uv.y));",
        "transformed += objectNormal * pin * aPart.w * (0.12 * sin(uTime * 1.7 + ph) + 0.05 * sin(uTime * 4.3 + ph * 2.0 + uv.y * 4.0) + uHurt * 0.12 * sin(uTime * 8.0 + uv.y * 7.0 + ph));",
        "vec3 eeN = objectNormal; eeDeform(transformed, eeN, aRef.x); vNormal = normalize(normalMatrix * eeN);"
      ].join("\n")
    }, {
      common: NOISE + "\nvarying vec2 vS; varying vec2 vRef; uniform float uHurt, uSeed, uTorn; float eeEdge;",
      map_fragment: [
        "eeEdge = 0.0;",
        "float tear = max(uHurt, uTorn * 0.62);",
        "if (tear > 0.01) {",
        "  float id = floor(vRef.y * 1000.0 + 0.5) * 0.057 + floor(uSeed * 8.0) * 0.125, luck = eeHash(vec2(id, 1.7));",
        // round shot holes, a few more with every blow
        "  vec2 q = vS * 3.0, ce = floor(q); vec2 off = vec2(eeHash(ce + id), eeHash(ce.yx + id * 1.3)) * 0.5 + 0.25;",
        "  float hd = length(fract(q) - off) * (1.0 + 0.18 * sin(atan(fract(q).y - off.y, fract(q).x - off.x) * 3.0 + id * 7.0 + ce.x) + 0.1 * sin(atan(fract(q).y - off.y, fract(q).x - off.x) * 7.0 + id));",
        "  float hr = eeHash(ce * 1.7 + id) < tear * 1.1 ? 0.10 + 0.12 * tear : 0.0;",
        // long rents, and a foot blown to ribbons on the unlucky sails
        "  float rent = eeNoise2(vS * vec2(4.2, 2.4) + id) * 0.8 + eeNoise2(vS * vec2(9.0, 5.0) + id * 2.0) * 0.2;",
        "  float cut = smoothstep(0.3, 1.0, tear) * (0.2 + 0.24 * luck);",
        "  float foot = smoothstep(0.34, 1.0, tear) * luck * 0.72 * (0.45 + 1.1 * eeNoise2(vec2(vS.x * 7.0 + id, 0.5)));",
        "  if (hd < hr || rent < cut || vS.y < foot - 0.06) discard;",
        "  eeEdge = max(max((1.0 - smoothstep(hr, hr + 0.09, hd)) * step(0.01, hr), 1.0 - smoothstep(cut, cut + 0.06, rent)), 1.0 - smoothstep(foot - 0.06, foot + 0.02, vS.y));",
        "  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.11, 0.07), eeEdge * 0.75);",
        "  diffuseColor.rgb *= 1.0 - 0.3 * uHurt * eeNoise2(vS * 3.0 + id);",
        "}"
      ].join("\n"),
      emissivemap_fragment: "totalEmissiveRadiance *= 1.0 - eeEdge;"
    });
  }

  function flagMaterial(D, sheetName) {
    var U = Object.assign({}, G, D);
    return inject(new THREE.MeshStandardMaterial({ map: flagSheet(sheetName), roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.12, emissiveMap: flagSheet(sheetName) }),
      "flag", U, {
        common: DEFORM + "\nuniform vec2 uWind; uniform float uGust;",
        begin_vertex: [
          "vec3 eeN = objectNormal;",
          "vec3 lw = vec3(uWind.x, 0.0, uWind.y) * mat3(modelMatrix); lw.y = 0.0; lw = normalize(lw + vec3(1e-5, 0.0, 0.0));", // downwind, in the model's own axes
          "vec3 ac = vec3(-lw.z, 0.0, lw.x);",
          "float fw = aPart.w, ph = modelMatrix[3].x * 2.3 + modelMatrix[3].z * 1.3 + aRef.x * 9.0;",
          "float run = uv.x * fw, wv = sin(uTime * (6.0 + 2.5 * uGust) - uv.x * 6.5 + ph);",
          "transformed.x = aRef.x + lw.x * run * 0.96 + ac.x * wv * run * 0.17 * uGust;",
          "transformed.z = aRef.y + lw.z * run * 0.96 + ac.z * wv * run * 0.17 * uGust;",
          "transformed.y += -run * 0.16 / uGust + run * 0.05 * sin(uTime * 5.0 - uv.x * 5.0 + ph);",
          "eeN = normalize(ac + lw * -0.5 * cos(uTime * (6.0 + 2.5 * uGust) - uv.x * 6.5 + ph) * uv.x);",
          "eeDeform(transformed, eeN, 99.0); vNormal = normalize(normalMatrix * eeN);"
        ].join("\n")
      });
  }

  function ropeMaterial(D) {
    return inject(new THREE.LineBasicMaterial({ color: 0x2a1e14, transparent: true, opacity: 0.99 }), "rope", Object.assign({}, G, D), {
      common: DEFORM,
      begin_vertex: "vec3 eeN = vec3(0.0, 1.0, 0.0); if (eeDeform(transformed, eeN, aRef.x) > 0.12) transformed = vec3(0.0, -0.05, 0.0);"
    }, { common: "uniform float uRope;", color_fragment: "diffuseColor.a *= uRope;" });
  }

  // Shadows must fall with the masts too.
  function depthMaterial(D) {
    return inject(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), "depth", Object.assign({}, G, D), {
      common: DEFORM, begin_vertex: "vec3 eeN = vec3(0.0, 1.0, 0.0);\n" + BREAK + "\neeDeform(transformed, eeN, aRef.x);"
    });
  }

  // The uniforms one ship (or one group of batteries) keeps to itself.
  function damageUniforms(seed) {
    var holes = [], i;
    for (i = 0; i < 8; i++) holes.push(new THREE.Vector4(0, 0, 0, 0));
    return {
      uHurt: { value: 0 }, uTorn: { value: 0 }, uChar: { value: 0 }, uSeed: { value: seed || 0 }, uSplit: { value: 0 }, uAlly: { value: 0 }, uPlank: { value: 62 }, uRipple: { value: new THREE.Vector4(99, 99, 1, 0) },
      uHoles: { value: holes }, uFall: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] }
    };
  }

  // A full set: { D, paint, sail, flag, rope, depth }.
  function materials(o) {
    var D = damageUniforms(o.seed);
    D.uAlly.value = o.ally || 0;
    if (o.plank) D.uPlank.value = o.plank;
    return {
      D: D, paint: paintMaterial(D, o.detail !== false), sail: o.sail === undefined ? null : sailMaterial(D, o.sail),
      flag: flagMaterial(D, o.flags || "britain"), rope: ropeMaterial(D), depth: depthMaterial(D)
    };
  }

  var api = {
    KIND: KIND, G: G, FLAG: FLAG, Kit: Kit, shapes: shapes, sheet: sheet, rand: rand, canvasTex: canvasTex,
    ropeGeometry: ropeGeometry, flagGeometry: flagGeometry, flagSheet: flagSheet, materials: materials
  };
  (window.EE = window.EE || {}).modelkit3d = api;
})();
