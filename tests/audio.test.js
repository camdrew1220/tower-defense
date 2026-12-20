const test = require("node:test");
const assert = require("node:assert");
const audio = require("../js/audio.js");
const music = require("../js/music.js");
const { fakeContext, memStorage } = require("./fakeaudio.js");

test("every game event maps to real sounds", () => {
  const types = ["fire", "hit", "miss", "sunk", "leak", "build", "sell", "waveStart", "victory", "defeat", "upgrade",
    "signal", "signalReady", "burst", "earlyWave", "waveCleared", "launch", "ram", "ignite", "fireshipLost"];
  for (const type of types) {
    const names = audio.soundsForEvent({ type, towerType: "marines" });
    assert.ok(names.length > 0, type);
    for (const n of names) assert.ok(audio.RECIPES[n], type + " -> " + n);
  }
  assert.deepStrictEqual(audio.soundsForEvent({ type: "nonsense" }), []);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "burnEnd", enemyId: 1 }), []);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "fire", towerType: "marines" }), ["musket"]);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "fire", towerType: "unknown" }), ["cannonMid"]);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "fire", towerType: "chainshot" }), ["cannonSharp", "chainWhirr"]);
  for (const n of Object.values(audio.FIRE_SOUNDS)) assert.ok(audio.RECIPES[n], n);
});

test("every sound has a duration, and every recipe builds", () => {
  const Ctx = fakeContext();
  audio.init({ AudioContext: Ctx, storage: null });
  assert.strictEqual(audio.play("bell"), false, "silent before unlock");
  assert.ok(audio.unlock());
  for (const name of Object.keys(audio.RECIPES)) {
    assert.ok(audio.DURATION[name] > 0, name + " duration");
    Ctx.last.currentTime += 5; // past every throttle and voice
    assert.strictEqual(audio.play(name, { x: 3 }), true, name);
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

test("too many copies of one sound at once are dropped", () => {
  const Ctx = fakeContext();
  audio.init({ AudioContext: Ctx, storage: null });
  audio.unlock();
  const max = audio.MAX_VOICES.cannonDeep;
  let played = 0;
  for (let i = 0; i < max + 4; i++) { Ctx.last.currentTime += 0.1; if (audio.play("cannonDeep")) played++; }
  assert.strictEqual(played, max);
  Ctx.last.currentTime += audio.DURATION.cannonDeep;
  assert.strictEqual(audio.play("cannonDeep"), true, "free again once they ring out");
});

test("sounds are panned by where they happen on the map", () => {
  const Ctx = fakeContext();
  audio.init({ AudioContext: Ctx, storage: null });
  audio.unlock();
  const pans = () => Ctx.last.made.filter((n) => n.kind === "pan").map((n) => n.pan.value);
  audio.play("hit", { x: 1 });
  Ctx.last.currentTime += 1;
  audio.play("hit", { x: 19 });
  const p = pans();
  assert.ok(p[0] < -0.5 && p[1] > 0.5, String(p));
});

test("channel volumes and mute are clamped, saved and reloaded", () => {
  const store = memStorage();
  audio.init({ AudioContext: fakeContext(), storage: store });
  assert.deepStrictEqual(audio.CHANNELS, ["master", "music", "sfx", "ambience"]);
  assert.strictEqual(audio.getVolume(), 0.7);
  assert.strictEqual(audio.getVolume("music"), audio.DEFAULTS.music);
  audio.setVolume(3);
  assert.strictEqual(audio.getVolume("master"), 1);
  audio.setVolume(0.25);
  audio.setVolume(0.4, "music");
  audio.setVolume(0.1, "sfx");
  audio.setVolume(-1, "ambience");
  audio.setVolume(0.5, "nonsense"); // ignored
  audio.setMuted(true);
  audio.unlock();
  assert.strictEqual(audio.play("bell"), false, "muted plays nothing");
  audio.init({ storage: store, AudioContext: null });
  assert.strictEqual(audio.getVolume(), 0.25);
  assert.strictEqual(audio.getVolume("music"), 0.4);
  assert.strictEqual(audio.getVolume("sfx"), 0.1);
  assert.strictEqual(audio.getVolume("ambience"), 0);
  assert.strictEqual(audio.isMuted(), true);
  assert.strictEqual(audio.toggleMute(), false);
});

test("version 1 sound settings still load", () => {
  const store = memStorage({ "ee.audio": JSON.stringify({ volume: 0.3, muted: true }) });
  audio.init({ storage: store, AudioContext: null });
  assert.strictEqual(audio.getVolume(), 0.3);
  assert.strictEqual(audio.isMuted(), true);
  assert.strictEqual(audio.getVolume("music"), audio.DEFAULTS.music);
  assert.strictEqual(audio.getVolume("sfx"), audio.DEFAULTS.sfx);
});

test("sound effects channel at zero plays nothing", () => {
  audio.init({ AudioContext: fakeContext(), storage: null });
  audio.unlock();
  audio.setVolume(0, "sfx");
  assert.strictEqual(audio.play("hit"), false);
});

test("broken storage falls back to defaults", () => {
  const bad = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  audio.init({ storage: bad, AudioContext: null });
  assert.strictEqual(audio.getVolume(), 0.7);
  audio.setVolume(0.5); // must not throw
  assert.strictEqual(audio.loadSettings({ getItem: () => "{not json" }).volume, 0.7);
  assert.strictEqual(audio.clampVolume("x"), 0.7);
});

test("handleEvents, tick and play are safe with no audio support", () => {
  audio.init({ storage: null, AudioContext: null });
  assert.strictEqual(audio.unlock(), false);
  audio.handleEvents([{ type: "fire", towerType: "marines", x: 2 }, { type: "victory" }]);
  audio.tick({ screen: "title" }, 0.016);
});

test("ships of the line and flagships creak as they come on", () => {
  assert.deepStrictEqual(audio.soundsForEvent({ type: "spawn", enemyType: "liner" }), ["creak"]);
  assert.deepStrictEqual(audio.soundsForEvent({ type: "spawn", enemyType: "gunboat" }), []);
});

test("music follows the screen and the battle's phase", () => {
  assert.strictEqual(audio.musicMode({ screen: "title" }), "menu");
  assert.strictEqual(audio.musicMode({ screen: "select", state: { phase: "wave" } }), "menu");
  assert.strictEqual(audio.musicMode({ screen: "game", state: { phase: "build" } }), "calm");
  assert.strictEqual(audio.musicMode({ screen: "game", state: { phase: "wave" } }), "battle");
  assert.strictEqual(audio.musicMode({ screen: "game", state: { phase: "won" } }), "victory");
  assert.strictEqual(audio.musicMode({ screen: "game", state: { phase: "lost" } }), "defeat");
  assert.strictEqual(audio.flagshipAfloat({ enemies: [{ type: "gunboat" }] }), false);
  assert.strictEqual(audio.flagshipAfloat({ enemies: [{ type: "flagship", hp: 10 }] }), true);
});

test("tick plays the right tune, builds up for the flagship and crossfades", () => {
  const Ctx = fakeContext();
  const eng = audio.init({ AudioContext: Ctx, storage: null });
  audio.unlock();
  const state = { phase: "build", enemies: [], waves: new Array(10), waveIndex: -1, map: { cols: 20 } };
  const app = { screen: "title", state, battleId: "nile" };
  audio.tick(app, 0.016);
  assert.strictEqual(music.currentTune(eng.music), "anchor");
  app.screen = "game";
  audio.tick(app, 0.016);
  assert.strictEqual(music.currentTune(eng.music), "anchor", "menu to calm keeps the same tune");
  assert.strictEqual(eng.ambience.id, "nile");
  state.phase = "wave"; state.waveIndex = 9;
  Ctx.last.currentTime += 1;
  audio.tick(app, 0.016);
  assert.strictEqual(music.currentTune(eng.music), "march");
  assert.strictEqual(eng.music.fading.length, 1, "old tune fades out");
  assert.strictEqual(eng.music.intensity, 0);
  audio.handleEvents([{ type: "spawn", enemyType: "flagship", boss: true }]);
  audio.tick(app, 0.016);
  assert.strictEqual(eng.music.intensity, 1, "flagship brings in the full band");
  state.phase = "won";
  audio.tick(app, 0.016);
  assert.strictEqual(music.currentTune(eng.music), "heartOfOak");
  // Run the clock: notes get scheduled and nothing throws.
  for (let i = 0; i < 200; i++) { Ctx.last.currentTime += 0.05; audio.tick(app, 0.05); }
  assert.ok(Ctx.last.made.filter((n) => n.kind === "osc").length > 50);
});

test("the signal ready bell rings once when the signal recharges", () => {
  global.window = { EE: { game: { signalStatus: (s) => ({ ready: s.ready }) } } };
  try {
    const Ctx = fakeContext();
    audio.init({ AudioContext: Ctx, storage: null });
    audio.unlock();
    const state = { phase: "wave", enemies: [], ready: false };
    const app = { screen: "game", state, battleId: "nile" };
    const bells = () => Ctx.last.made.filter((n) => n.kind === "osc" && n.frequency.value === 1240).length;
    audio.tick(app, 0.016);
    const before = bells();
    state.ready = true;
    Ctx.last.currentTime += 2;
    audio.tick(app, 0.016);
    assert.ok(bells() > before);
    const after = bells();
    Ctx.last.currentTime += 2;
    audio.tick(app, 0.016);
    assert.strictEqual(bells(), after);
  } finally { delete global.window; }
});
