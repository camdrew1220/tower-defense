// index.html must load every script, Three.js before the 3D files, and the
// renderer chooser after both renderers. Catches a new file left out.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);

test("index.html loads every file in js/ exactly once", () => {
  const files = fs.readdirSync(path.join(root, "js")).filter((f) => f.endsWith(".js")).map((f) => "js/" + f);
  for (const f of files) assert.strictEqual(scripts.filter((s) => s === f).length, 1, f);
  assert.ok(scripts.includes("js/vendor/three.min.js"));
  for (const s of scripts) assert.ok(fs.existsSync(path.join(root, s)), s + " exists");
});

test("scripts load in dependency order", () => {
  const at = (f) => scripts.indexOf("js/" + f);
  assert.ok(at("map.js") < at("game.js"));
  assert.ok(at("map.js") < at("route.js") && at("route.js") < at("render2d.js"));
  assert.ok(at("vendor/three.min.js") < at("camera3d.js"));
  for (const f of ["camera3d.js", "world3d.js", "scenery3d.js", "ships3d.js", "towers3d.js", "effects3d.js", "overlay3d.js", "route3d.js", "exit3d.js"]) {
    assert.ok(at(f) > at("vendor/three.min.js") && at(f) < at("render3d.js"), f);
  }
  assert.ok(at("vendor/three.min.js") < at("modelkit3d.js") && at("modelkit3d.js") < at("hulls3d.js") && at("hulls3d.js") < at("wakes3d.js"));
  assert.ok(at("wakes3d.js") < at("ships3d.js") && at("hulls3d.js") < at("towers3d.js"));
  assert.ok(at("towers3d.js") < at("exit3d.js") && at("modelkit3d.js") < at("exit3d.js"));
  assert.ok(at("render2d.js") < at("render.js") && at("render3d.js") < at("render.js"));
  assert.ok(at("render.js") < at("ui.js") && at("ui.js") < at("main.js"));
  assert.ok(at("render.js") < at("hudart.js") && at("hudart.js") < at("tooltips.js") && at("tooltips.js") < at("ui.js"));
  assert.ok(at("tooltips.js") < at("modal.js") && at("modal.js") < at("previews.js") && at("previews.js") < at("screens.js"));
  assert.ok(at("controls.js") < at("tutorial.js") && at("tutorial.js") < at("ui.js"));
  assert.ok(at("render.js") < at("title3d.js") && at("title3d.js") < at("screens.js"));
  assert.ok(at("chartgeo-data.js") < at("chartgeo.js") && at("chartgeo.js") < at("chartdesk.js") && at("chartdesk.js") < at("screens.js"));
  assert.ok(at("vendor/three.min.js") < at("chartdesk.js"));
  assert.ok(at("vendor/three.min.js") < at("titlemodels3d.js") && at("titlemodels3d.js") < at("title3d.js"));
  assert.strictEqual(scripts[scripts.length - 1], "js/main.js");
});

test("no ES modules or external scripts", () => {
  assert.ok(!/type="module"/.test(html));
  for (const s of scripts) assert.ok(!/^https?:/.test(s), s);
});
