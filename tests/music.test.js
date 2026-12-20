const test = require("node:test");
const assert = require("node:assert");
const music = require("../js/music.js");
const ambience = require("../js/ambience.js");
const { fakeContext } = require("./fakeaudio.js");

test("ABC notes, octaves, accidentals and key signatures parse", () => {
  const p = music.parseABC("C c c' C, ^F _B =F z2 D/2", "C");
  assert.deepStrictEqual(p.notes.map((n) => n.midi), [60, 72, 84, 48, 66, 70, 65, 62]);
  assert.strictEqual(p.length, 9.5);
  assert.deepStrictEqual(music.parseABC("F c", "D").notes.map((n) => n.midi), [66, 73], "D major sharpens F and C");
  assert.deepStrictEqual(music.parseABC("B =B", "Dm").notes.map((n) => n.midi), [70, 71], "D minor flattens B");
  const broken = music.parseABC("e>e d<d", "C").notes.map((n) => n.len);
  assert.deepStrictEqual(broken, [1.5, 0.5, 0.5, 1.5]);
});

test("every tune's parts are the same length and in a sensible range", () => {
  for (const name of Object.keys(music.TUNES)) {
    const song = music.compile(name);
    assert.ok(song.length > 8, name);
    for (const tr of song.tracks) {
      assert.ok(music.INSTRUMENTS[tr.inst], name + " " + tr.inst);
      const last = tr.notes[tr.notes.length - 1];
      if (!tr.drum) assert.ok(Math.abs(last.beat + last.dur - song.length) < 1.01, name + " " + tr.inst + " ends with the tune");
      for (const n of tr.notes) if (!tr.drum) assert.ok(n.midi >= 28 && n.midi <= 100, name + " note " + n.midi);
    }
  }
  for (const mode of ["menu", "calm", "battle", "victory", "defeat"]) assert.ok(music.TUNES[music.MODE_TUNE[mode]], mode);
});

test("Heart of Oak opens with its pickup and the rising call", () => {
  const notes = music.parseABC(music.TUNES.heartOfOak.voices[1].abc, "D").notes;
  assert.deepStrictEqual(notes.slice(0, 6).map((n) => n.midi), [69, 74, 74, 74, 74, 78]); // A | d2 d d d2 f
  assert.strictEqual(notes[0].len, 1);
});

test("every instrument and drum builds", () => {
  const Ctx = fakeContext();
  const ctx = new Ctx();
  const eng = { ctx, bus: { music: ctx.createGain() }, noiseBuffer: ctx.createBuffer(1, 100) };
  const m = music.create(eng);
  for (const [name, fn] of Object.entries(music.INSTRUMENTS)) {
    for (const kind of ["x", "a", "r"]) fn(m, eng.bus.music, 1, 440, 0.5, 0.5, kind);
    assert.ok(ctx.made.length > 0, name);
  }
});

test("a non-looping tune finishes; a looping one keeps going", () => {
  const Ctx = fakeContext();
  const ctx = new Ctx();
  const eng = { ctx, bus: { music: ctx.createGain() }, noiseBuffer: ctx.createBuffer(1, 100) };
  const m = music.create(eng);
  music.play(m, "defeat");
  const len = music.compile("lament").length * music.compile("lament").spb;
  for (let t = 0; t < len + 3; t += 0.1) { ctx.currentTime = t; music.update(m); }
  assert.ok(m.current.finished);
  music.play(m, "battle");
  const start = m.current.start, mlen = music.compile("march").length * music.compile("march").spb;
  const until = ctx.currentTime + mlen * 2.5;
  for (let t = ctx.currentTime; t < until; t += 0.1) { ctx.currentTime = t; music.update(m); }
  assert.ok(m.current.loop >= 2 && !m.current.finished, "looped " + m.current.loop);
  // After a long sleep it jumps ahead instead of replaying every missed bar.
  const made = ctx.made.length;
  ctx.currentTime += 600;
  music.update(m);
  assert.ok(ctx.made.length - made < 400, "scheduled " + (ctx.made.length - made));
  assert.ok(start < ctx.currentTime);
});

test("ambience scenes build for every battle and change over the battle", () => {
  const Ctx = fakeContext();
  const ctx = new Ctx();
  const eng = { ctx, bus: { ambience: ctx.createGain() }, noiseBuffer: ctx.createBuffer(1, 100) };
  const amb = ambience.create(eng);
  for (const id of ["menu", "nile", "copenhagen", "trafalgar"]) {
    ambience.setScene(amb, id);
    for (let i = 0; i < 400; i++) { ctx.currentTime += 0.1; ambience.update(amb, 0.1, { progress: i / 400 }); }
  }
  assert.strictEqual(amb.id, "trafalgar");
  assert.ok(ambience.PROFILES.trafalgar.wind > ambience.PROFILES.nile.wind, "stronger wind at Trafalgar");
  assert.strictEqual(ambience.nightLevel(0), 0);
  assert.strictEqual(ambience.nightLevel(1), 1);
  assert.ok(ambience.mistLevel(1) < ambience.mistLevel(0), "Copenhagen mist thins");
  ambience.setScene(amb, "unknown"); // falls back to the menu sea
  ambience.update(amb, 0.1, {});
});
