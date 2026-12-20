const test = require("node:test");
const assert = require("node:assert");
const S = require("../js/save.js");

function fakeStorage(initial) {
  const data = Object.assign({}, initial);
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; }
  };
}

test("stars follow the lives left", () => {
  assert.strictEqual(S.starsFor(20), 3);
  assert.strictEqual(S.starsFor(19), 2);
  assert.strictEqual(S.starsFor(10), 2);
  assert.strictEqual(S.starsFor(9), 1);
  assert.strictEqual(S.starsFor(1), 1);
  assert.strictEqual(S.starsFor(0), 0);
  assert.strictEqual(S.starsFor(20, false), 0);
});

test("only The Nile is open at first; each win unlocks the next", () => {
  const s = S.createStore(fakeStorage());
  assert.ok(s.isUnlocked("nile"));
  assert.ok(!s.isUnlocked("copenhagen"));
  assert.ok(!s.isUnlocked("trafalgar"));
  assert.ok(!s.isVictoryUnlocked());
  assert.strictEqual(s.recordResult("nile", 0, false), 0);
  assert.ok(!s.isUnlocked("copenhagen"), "a defeat unlocks nothing");
  assert.strictEqual(s.recordResult("nile", 5, true), 1);
  assert.ok(s.isUnlocked("copenhagen"));
  assert.ok(s.isVictoryUnlocked());
  assert.ok(!s.isUnlocked("trafalgar"));
  s.recordResult("copenhagen", 12, true);
  assert.ok(s.isUnlocked("trafalgar"));
  assert.ok(!s.isUnlocked("atlantis"));
});

test("the best result is kept", () => {
  const s = S.createStore(fakeStorage());
  s.recordResult("nile", 20, true);
  s.recordResult("nile", 3, true);
  s.recordResult("nile", 0, false);
  assert.strictEqual(s.getStars("nile"), 3);
  assert.strictEqual(s.getProgress().battles.nile.bestLives, 20);
  assert.strictEqual(s.getProgress().battles.nile.plays, 3);
  assert.strictEqual(s.totalStars(), 3);
});

test("progress survives a reload through storage", () => {
  const st = fakeStorage();
  S.createStore(st).recordResult("nile", 15, true);
  assert.ok(st.data[S.KEY]);
  const again = S.createStore(st);
  assert.strictEqual(again.getStars("nile"), 2);
  assert.ok(again.isUnlocked("copenhagen"));
  again.reset();
  assert.strictEqual(S.createStore(st).getStars("nile"), 0);
});

test("broken or missing storage never throws", () => {
  const corrupt = S.createStore(fakeStorage({ [S.KEY]: "{not json" }));
  assert.strictEqual(corrupt.getStars("nile"), 0);
  const throwing = {
    getItem() { throw new Error("denied"); },
    setItem() { throw new Error("full"); },
    removeItem() { throw new Error("denied"); }
  };
  const s = S.createStore(throwing);
  assert.strictEqual(s.recordResult("nile", 20, true), 3);
  assert.strictEqual(s.getStars("nile"), 3, "kept in memory for this visit");
  s.reset();
  const none = S.createStore(null);
  assert.strictEqual(none.recordResult("nile", 8, true), 1);
});

test("progress saved by version 1 still loads", () => {
  // Exactly what version 1 wrote after winning The Nile (2 stars) and Copenhagen (3).
  const storage = fakeStorage();
  storage.setItem("ee.progress", '{"battles":{"nile":{"stars":2,"bestLives":14,"plays":3},"copenhagen":{"stars":3,"bestLives":20,"plays":1}}}');
  const s = S.createStore(storage);
  assert.strictEqual(s.getStars("nile"), 2);
  assert.strictEqual(s.getStars("copenhagen"), 3);
  assert.ok(s.isUnlocked("trafalgar"));
  assert.ok(s.isVictoryUnlocked());
  assert.strictEqual(s.totalStars(), 5);
});
