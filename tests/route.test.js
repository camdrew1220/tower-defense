const test = require("node:test");
const assert = require("node:assert");
const M = require("../js/map.js");
const G = require("../js/game.js");
const S = require("../js/sandbox.js");
const R = require("../js/route.js");

test("route ends lie just inside the map where the channel enters and leaves", () => {
  for (const id of Object.keys(M.BATTLES)) {
    const map = M.createMap(id);
    const e = R.routeEnds(map, map.path);
    assert.ok(e.enter > 0 && e.leave < map.path.length && e.enter < e.leave, id);
    for (const p of [e.entry, e.exit]) {
      assert.ok(p.x >= 0.3 && p.y >= 0.3 && p.x <= map.cols - 0.3 && p.y <= map.rows - 0.3, `${id} ${p.x},${p.y}`);
      const near = Math.min(p.x, p.y, map.cols - p.x, map.rows - p.y);
      assert.ok(near < 0.5, `${id} marker sits at the edge`);
    }
  }
});

test("chevrons run the route in order, pointing the way ships sail, and drift", () => {
  const map = M.createMap("nile");
  const e = R.routeEnds(map, map.path);
  const a = R.marks(map.path, { spacing: 0.7, from: e.enter, to: e.leave, offset: 0 });
  const b = R.marks(map.path, { spacing: 0.7, from: e.enter, to: e.leave, offset: 0.3 });
  assert.ok(a.length > 30);
  for (let i = 1; i < a.length; i++) assert.ok(a[i].dist > a[i - 1].dist);
  assert.ok(Math.abs(b[0].dist - a[0].dist - 0.3) < 1e-9);
  assert.strictEqual(a[0].fade, 0);
  assert.ok(a.some((m) => m.fade === 1));
  const first = a[3];
  assert.ok(Math.abs(first.angle - map.path.segments[0].angle) < 1e-6, "first leg heads east");
});

test("ghost ship sails the route, then rests out of sight", () => {
  const map = M.createMap("copenhagen");
  const run = map.path.length / R.GHOST.speed;
  const g1 = R.ghost(map.path, run / 2);
  assert.ok(g1.visible && g1.alpha === 1);
  assert.ok(Math.abs(g1.dist - map.path.length / 2) < 1e-6);
  assert.strictEqual(R.ghost(map.path, run + R.GHOST.rest / 2).visible, false);
  assert.ok(R.ghost(map.path, run + R.GHOST.rest + 0.1).dist < 1);
});

test("ghost sails only before the first wave; raider route shows when raiders are due", () => {
  const state = G.createGame("nile");
  assert.ok(R.showGhost(state));
  assert.strictEqual(typeof R.ghostType(state), "string");
  G.startNextWave(state);
  assert.ok(!R.showGhost(state));
  state.phase = "build";
  assert.ok(!R.showGhost(state), "not before later waves");
  const ri = state.waves.findIndex((w) => w.groups.some((g) => g.type === "raider"));
  assert.ok(ri > 0);
  state.waveIndex = ri - 1;
  assert.ok(R.raidersNext(state) && R.showRaiderRoute(state));
  state.waveIndex = ri;
  state.enemies = [];
  if (!state.waves[ri + 1].groups.some((g) => g.type === "raider")) assert.ok(!R.showRaiderRoute(state));
  state.enemies = [{ raider: true }];
  assert.ok(R.showRaiderRoute(state));
});

test("no ghost in the sandbox", () => {
  assert.ok(!R.showGhost(S.createSandbox("nile")));
});

test("route chevrons: clear before wave 1 and while placing, faint in combat", () => {
  const state = G.createGame("nile");
  const L = R.LANE_LEVEL;
  assert.strictEqual(R.laneLevel(state, false), L.first);
  assert.strictEqual(R.laneLevel(state, true), L.placing);
  G.startNextWave(state);
  assert.strictEqual(R.laneLevel(state, false), L.combat);
  assert.strictEqual(R.laneLevel(state, true), L.placing, "placing a battery mid-wave shows the route again");
  state.phase = "build"; state.enemies = [];
  assert.strictEqual(R.laneLevel(state, false), L.between);
  assert.ok(L.combat < L.between && L.between < L.first);
  const sb = S.createSandbox("nile");
  assert.strictEqual(R.laneLevel(sb, false), L.between);
  sb.enemies = [{}];
  assert.strictEqual(R.laneLevel(sb, false), L.combat);
});

test("the signal fort stands on the bank by the way out, clear of every build site", () => {
  for (const id of Object.keys(M.BATTLES)) {
    const map = M.createMap(id), e = R.routeEnds(map, map.path).exit, f = R.fortSpot(map);
    assert.ok(f.land, id + ": on land");
    assert.ok(Math.hypot(f.x - e.x, f.y - e.y) < 1.5, id + ": beside the line");
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) {
      if (M.isBuildable(map, c, r)) assert.ok(Math.hypot(f.x - c - 0.5, f.y - r - 0.5) > 0.9, `${id} ${c},${r}`);
    }
    // It looks across the channel at the ships going by.
    const side = Math.cos(f.angle) * (e.x - f.x) + Math.sin(f.angle) * (e.y - f.y);
    assert.ok(side > 1, id + ": faces the channel");
  }
});

test("the alarm lights at once when a ship escapes, holds, then dies out", () => {
  assert.deepStrictEqual(R.alarm(Infinity), { beacon: 0, line: 0 });
  assert.strictEqual(R.alarm(0).line, 1);
  assert.strictEqual(R.alarm(R.ALARM.rise).beacon, 1);
  assert.strictEqual(R.alarm(R.ALARM.hold).beacon, 1);
  assert.strictEqual(R.alarm(R.ALARM.hold).line, 0);
  assert.strictEqual(R.alarm(R.ALARM.hold + R.ALARM.fade).beacon, 0);
});
