const test = require("node:test");
const assert = require("node:assert");
const audio = require("../js/audio.js");

// A tiny stand-in for the Web Audio API that records what was made.
function fakeContext() {
  const made = [];
  function param() { return { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v) { if (!(v > 0)) throw new Error("exp ramp to " + v); } }; }
  function node(kind, extra) {
    const n = Object.assign({ kind, connect() {}, start() {}, stop() {} }, extra);
    made.push(n); return n;
  }
  class Ctx {
    constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = "running"; this.destination = {}; Ctx.last = this; this.made = made; }
    createGain() { return node("gain", { gain: param() }); }
    createOscillator() { return node("osc", { type: "", frequency: param() }); }
    createBiquadFilter() { return node("filter", { type: "", frequency: param(), Q: param() }); }
    createBufferSource() { return node("src", { buffer: null }); }
    createDynamicsCompressor() { return node("comp"); }
    createBuffer(ch, len) { const d = new Float32Array(len); return { getChannelData: () => d }; }
    resume() {}
  }
  return Ctx;
}

function memStorage() {
  const m = {};
  return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m };
}

test("every game event in CLAUDE.md maps to real sounds", () => {
  for (const type of ["fire", "hit", "miss", "sunk", "leak", "build", "sell", "waveStart", "victory", "defeat", "upgrade", "signal", "burst"]) {
    const names = audio.soundsForEvent({ type, towerType: "marines" });
    assert.ok(names.length > 0, type);
    for (const n of names) assert.ok(audio.RECIPES[n], type + " -> " + n);
  }
  assert.deepStrictEqual(audio.soundsForEvent({ type: "nonsense" }), []);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "fire", towerType: "marines" }), ["musket"]);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "fire", towerType: "unknown" }), ["cannonMid"]);
  for (const n of Object.values(audio.FIRE_SOUNDS)) assert.ok(audio.RECIPES[n], n);
});

test("every recipe builds without errors", () => {
  const Ctx = fakeContext();
  audio.init({ AudioContext: Ctx, storage: null });
  assert.strictEqual(audio.play("bell"), false, "silent before unlock");
  assert.ok(audio.unlock());
  for (const name of Object.keys(audio.RECIPES)) {
    Ctx.last.currentTime += 5; // past every throttle
    assert.strictEqual(audio.play(name), true, name);
  }
  assert.strictEqual(audio.play("no-such-sound"), false);
});

test("same sound is throttled within one frame", () => {
  const Ctx = fakeContext();
  audio.init({ AudioContext: Ctx, storage: null });
  audio.unlock();
  assert.strictEqual(audio.play("musket"), true);
  assert.strictEqual(audio.play("musket"), false);
  Ctx.last.currentTime += 1;
  assert.strictEqual(audio.play("musket"), true);
});

test("mute and volume are clamped, saved and reloaded", () => {
  const store = memStorage();
  audio.init({ AudioContext: fakeContext(), storage: store });
  assert.strictEqual(audio.getVolume(), 0.7);
  audio.setVolume(3);
  assert.strictEqual(audio.getVolume(), 1);
  audio.setVolume(0.25);
  audio.setMuted(true);
  audio.unlock();
  assert.strictEqual(audio.play("bell"), false, "muted plays nothing");
  audio.init({ storage: store, AudioContext: null });
  assert.strictEqual(audio.getVolume(), 0.25);
  assert.strictEqual(audio.isMuted(), true);
  assert.strictEqual(audio.toggleMute(), false);
});

test("broken storage falls back to defaults", () => {
  const bad = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  audio.init({ storage: bad, AudioContext: null });
  assert.strictEqual(audio.getVolume(), 0.7);
  audio.setVolume(0.5); // must not throw
  assert.strictEqual(audio.loadSettings({ getItem: () => "{not json" }).volume, 0.7);
  assert.strictEqual(audio.clampVolume("x"), 0.7);
});

test("handleEvents and play are safe with no audio support", () => {
  audio.init({ storage: null, AudioContext: null });
  assert.strictEqual(audio.unlock(), false);
  audio.handleEvents([{ type: "fire", towerType: "marines" }, { type: "victory" }]);
});

test("ships of the line and flagships creak as they come on", () => {
  assert.deepStrictEqual(audio.soundsForEvent({ type: "spawn", enemyType: "liner" }), ["creak"]);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "spawn", enemyType: "gunboat" }), []);
});
