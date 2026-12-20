const test = require("node:test");
const assert = require("node:assert");
const Tut = require("../js/tutorial.js");
const G = require("../js/game.js");

function fakeStorage() {
  const data = {};
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

function firstSite(state, type) {
  for (let r = 0; r < state.map.rows; r++) for (let c = 0; c < state.map.cols; c++) {
    if (G.canBuild(state, type, c, r).ok) return { c, r };
  }
  return null;
}

test("tips only run on The Nile, the first time", () => {
  const st = fakeStorage();
  assert.strictEqual(Tut.create("copenhagen", st).active, false);
  const tut = Tut.create("nile", st);
  assert.strictEqual(tut.active, true);
  Tut.skip(tut);
  assert.strictEqual(Tut.create("nile", st).active, false, "skipped stays skipped");
  Tut.setEnabled(true, st);
  assert.strictEqual(Tut.create("nile", st).active, true, "turning tips back on replays them");
  Tut.setEnabled(false, st);
  assert.strictEqual(Tut.isEnabled(st), false);
});

test("tips follow the player: shop, build, start, upgrade, signal", () => {
  const st = fakeStorage();
  const tut = Tut.create("nile", st);
  const s = G.createGame("nile");
  const view = { buildType: null };
  assert.strictEqual(Tut.current(tut, s, view).id, "shop");
  view.buildType = "marines";
  assert.strictEqual(Tut.current(tut, s, view).id, "build");
  const site = firstSite(s, "marines");
  G.buildTower(s, "marines", site.c, site.r);
  view.buildType = null;
  assert.strictEqual(Tut.current(tut, s, view).id, "start");
  G.startNextWave(s);
  // Nothing to say until an upgrade is affordable.
  s.money = 0;
  assert.strictEqual(Tut.current(tut, s, view), null);
  s.money = 1000;
  assert.strictEqual(Tut.current(tut, s, view).id, "upgrade");
  G.upgradeTower(s, s.towers[0].id);
  // The signal tip waits for wave 2 in progress.
  assert.strictEqual(Tut.current(tut, s, view), null);
  s.waveIndex = 1; s.phase = "wave";
  const tip = Tut.current(tut, s, view);
  assert.strictEqual(tip.id, "signal");
  assert.strictEqual(tip.number, tip.total);
  G.useSignal(s);
  assert.strictEqual(Tut.current(tut, s, view), null);
  assert.strictEqual(tut.active, false);
  assert.strictEqual(JSON.parse(st.data[Tut.KEY]).done, true, "finishing is saved");
});

test("tips that are already done are skipped, and nothing shows after the battle", () => {
  const tut = Tut.create("nile", fakeStorage());
  const s = G.createGame("nile");
  const site = firstSite(s, "marines");
  G.buildTower(s, "marines", site.c, site.r);
  assert.strictEqual(Tut.current(tut, s, {}).id, "start");
  s.phase = "lost";
  assert.strictEqual(Tut.current(tut, s, {}), null);
});

test("broken storage never stops the game", () => {
  const bad = { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } };
  const tut = Tut.create("nile", bad);
  assert.strictEqual(tut.active, true);
  Tut.skip(tut);
  Tut.setEnabled(true, bad);
  assert.strictEqual(Tut.create("nile", null).active, true);
});
