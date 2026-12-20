// music.js: original period-flavoured music, played live with Web Audio.
// Fife, fiddle, low strings, bass, horn, snare and bass drum are small synth
// recipes; tunes are written in a subset of ABC notation (the folk-music text
// format) so they read like sheet music. audio.js owns the context and calls
// create(engine), play(m, mode), setIntensity(m, 0..1) and update(m) each frame.
//
// Modes: menu and calm play "The Anchor Watch" (original, 6/8), battle plays
// "The Channel March" (original, 2/4) whose horns, fiddle and extra drums come
// in when the enemy flagship appears, victory plays "Heart of Oak" (William
// Boyce, 1759, public domain) and defeat a slow drum with a low horn (original).
(function () {
  "use strict";

  var LOOKAHEAD = 0.35; // seconds of notes scheduled ahead of the clock
  var FADE = 2.5;       // crossfade between tunes, seconds

  // ---- ABC subset: notes A-G a-g with ' and , octaves, ^ _ = accidentals,
  // z rest, lengths like 2, 3/2, /2, broken rhythm > <, bar lines ignored. ----

  var LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var KEYS = {
    C: {}, Am: {},
    G: { F: 1 }, Em: { F: 1 },
    D: { F: 1, C: 1 }, Bm: { F: 1, C: 1 },
    Dm: { B: -1 }, F: { B: -1 },
    Gm: { B: -1, E: -1 }
  };

  function parseABC(text, key) {
    var acc = KEYS[key || "C"] || {};
    var out = [], t = 0, i = 0, s = String(text), pendingBroken = 0;
    while (i < s.length) {
      var ch = s[i];
      if (ch === ">" || ch === "<") {
        // Previous note gets longer (>) or shorter (<); the next one the opposite.
        var prev = out[out.length - 1];
        if (prev) {
          var f = ch === ">" ? 0.5 : -0.5;
          t -= prev.len; prev.len *= 1 + f; t += prev.len;
          pendingBroken = -f;
        }
        i++; continue;
      }
      var m = /^(\^|_|=)?([A-Ga-gz])([',]*)(\d*)(\/?)(\d*)/.exec(s.slice(i));
      if (!m) { i++; continue; }
      i += m[0].length;
      var len = m[4] ? Number(m[4]) : 1;
      if (m[5]) len /= m[6] ? Number(m[6]) : 2;
      if (pendingBroken) { len *= 1 + pendingBroken; pendingBroken = 0; }
      var midi = null;
      if (m[2] !== "z") {
        var up = m[2].toUpperCase();
        midi = 60 + LETTER[up] + (m[2] === up ? 0 : 12);
        for (var k = 0; k < m[3].length; k++) midi += m[3][k] === "'" ? 12 : -12;
        if (m[1] === "^") midi += 1;
        else if (m[1] === "_") midi -= 1;
        else if (!m[1]) midi += acc[up] || 0;
      }
      out.push({ t: t, len: len, midi: midi });
      t += len;
    }
    return { notes: out.filter(function (n) { return n.midi !== null; }), length: t };
  }

  function freq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  // ---- Tunes. unit: length of one ABC unit in beats (quarter notes). ----

  var TUNES = {
    // Original. A gentle 6/8 air in D minor for menus and between waves.
    anchor: {
      bpm: 78, unit: 0.5, key: "Dm", loop: true,
      voices: [
        { inst: "fiddle", gain: 0.55, abc:
          "A,DD F2E | D2A, D3 | FGA A2G | F2D E3 | A,DD F2E | D2C D2F | GFE CDE | D6 |" +
          "A2A d2c | A2G F3 | G2G A2G | F2D E3 | A2A d2e | f2e d2A | GFE CDE | D6 |" },
        { inst: "fife", gain: 0.3, transpose: 12, abc:
          "z6 | z6 | z6 | z6 | z6 | z6 | z6 | z6 |" +
          "A2A d2c | A2G F3 | G2G A2G | F2D E3 | A2A d2e | f2e d2A | GFE CDE | D6 |" },
        { inst: "strings", gain: 0.5, abc:
          "D,6 | D,6 | F,6 | A,,6 | D,6 | D,3 C,3 | C,3 A,,3 | D,6 |" +
          "F,6 | D,6 | C,6 | A,,6 | F,6 | D,6 | C,3 A,,3 | D,6 |" },
        { inst: "strings", gain: 0.35, abc:
          "A,6 | F,6 | A,6 | E,6 | A,6 | F,3 E,3 | G,3 E,3 | F,6 |" +
          "A,6 | A,6 | G,6 | E,6 | A,6 | A,6 | G,3 E,3 | F,6 |" }
      ],
      drums: [
        { drum: "bassdrum", step: 3, gain: 0.25, pattern: "x." }
      ]
    },

    // Original. A driving 2/4 march in D minor for the waves. Layer 1 (horn,
    // fiddle and drum rolls) swells in when the enemy flagship appears.
    march: {
      bpm: 120, unit: 0.5, key: "Dm", loop: true,
      voices: [
        { inst: "fife", gain: 0.55, abc:
          "A,DDE | F2D2 | AGFE | D2A,2 | A,DDE | FGA2 | BAGE | F2D2 |" +
          "Addc | d2A2 | BAGF | E2A,2 | DFAd | cABG | AFE^C | D2z2 |" },
        { inst: "bass", gain: 0.6, abc:
          "D,2A,,2 | D,2A,,2 | A,,2E,2 | D,2A,,2 | D,2A,,2 | F,2C,2 | G,,2D,2 | D,2A,,2 |" +
          "D,2A,,2 | D,2A,,2 | G,,2D,2 | A,,2E,2 | D,2A,,2 | F,2G,2 | A,,2E,2 | D,2z2 |" },
        { inst: "strings", gain: 0.3, abc:
          "F,4 | F,4 | E,4 | F,4 | F,4 | A,4 | G,4 | F,4 | A,4 | A,4 | G,4 | E,4 | F,4 | A,2G,2 | E,4 | F,2z2 |" },
        { inst: "horn", gain: 0.5, layer: 1, abc:
          "D,4 | F,4 | E,4 | D,4 | D,4 | C,4 | D,4 | D,4 | F,4 | F,4 | D,4 | ^C,4 | D,4 | C,2D,2 | ^C,4 | D,2z2 |" },
        { inst: "fiddle", gain: 0.35, layer: 1, transpose: -12, abc:
          "A,DDE | F2D2 | AGFE | D2A,2 | A,DDE | FGA2 | BAGE | F2D2 |" +
          "Addc | d2A2 | BAGF | E2A,2 | DFAd | cABG | AFE^C | D2z2 |" }
      ],
      drums: [
        { drum: "snare", step: 0.5, gain: 0.5, pattern: "a.xxx.x.x.xxx.x.x.xxx.x.x.xxr.r." },
        { drum: "bassdrum", step: 1, gain: 0.55, pattern: "x...x...x...x.x." },
        { drum: "snare", step: 0.5, gain: 0.35, layer: 1, pattern: "rrrrx.xxrrrrx.xr" },
        { drum: "bassdrum", step: 1, gain: 0.45, layer: 1, pattern: ".x.x.x.x" }
      ]
    },

    // "Heart of Oak", William Boyce (1759), public domain. Melody as printed
    // in Aird's Selection of Airs (1796), with a fife and fiddle on the tune,
    // bass, horns on the harmony and a marching snare.
    heartOfOak: {
      bpm: 104, unit: 0.5, key: "D", loop: false,
      voices: [
        { inst: "fife", gain: 0.5, transpose: 12, abc:
          "A | d2dd d2fe | d2cB A2zA | B2Bc d2de | f2ge f2zA | d2FG A2Bc | d2FG A2ze | f2ed a2cd | e2eE A2e>e |" +
          "e2cd e2f>f | f2de f2zf | edcf dBz2 | d<dA2 F<DzA | Bcde f2ed | a2Ac d2z" },
        { inst: "fiddle", gain: 0.4, abc:
          "A | d2dd d2fe | d2cB A2zA | B2Bc d2de | f2ge f2zA | d2FG A2Bc | d2FG A2ze | f2ed a2cd | e2eE A2e>e |" +
          "e2cd e2f>f | f2de f2zf | edcf dBz2 | d<dA2 F<DzA | Bcde f2ed | a2Ac d2z" },
        { inst: "bass", gain: 0.6, abc:
          "z | D,4D,4 | D,4A,,4 | G,,4D,4 | D,4A,,4 | D,4G,4 | D,4A,,4 | D,4A,,4 | A,,4A,,4 |" +
          "A,,4D,4 | D,4D,4 | A,,4G,,4 | D,4A,,4 | G,,4D,4 | A,,4D,3" },
        { inst: "horn", gain: 0.35, abc:
          "z | F,4F,4 | F,4E,4 | D,4F,4 | A,4A,4 | F,4G,4 | F,4E,4 | F,4E,4 | E,4^C,4 |" +
          "E,4F,4 | A,4F,4 | E,4D,4 | F,4E,4 | D,4F,4 | E,4F,3" }
      ],
      drums: [
        { drum: "snare", step: 0.5, gain: 0.45, offset: 1, pattern: "a.x.x.xxa.x.x.r." },
        { drum: "bassdrum", step: 2, gain: 0.5, offset: 1, pattern: "x.x." }
      ]
    },

    // Original. Defeat: a slow muffled drum and a low, sad horn.
    lament: {
      bpm: 58, unit: 1, key: "Dm", loop: false,
      voices: [
        { inst: "horn", gain: 0.6, abc: "z4 | D,2F,E, | D,3z | A,,2C,D, | A,,4 | F,2E,D, | C,2A,,2 | D,4 |" },
        { inst: "strings", gain: 0.45, abc: "D,,4 | D,,4 | D,,4 | F,,4 | E,,4 | D,,4 | A,,,4 | D,,4 |" }
      ],
      drums: [
        { drum: "muffled", step: 1, gain: 0.7, pattern: "x.xxx.x.x.xxx.x.x.xxx.x.x.xxx.x.a..." }
      ]
    }
  };

  var MODE_TUNE = { menu: "anchor", calm: "anchor", battle: "march", victory: "heartOfOak", defeat: "lament" };

  // Parse each tune once: notes per voice and drum hits, all in beats.
  var compiled = {};
  function compile(name) {
    if (compiled[name]) return compiled[name];
    var tune = TUNES[name];
    var tracks = [], length = 0;
    tune.voices.forEach(function (v) {
      var p = parseABC(v.abc, tune.key);
      var notes = p.notes.map(function (n) {
        return { beat: n.t * tune.unit, dur: n.len * tune.unit, midi: n.midi + (v.transpose || 0) };
      });
      length = Math.max(length, p.length * tune.unit);
      tracks.push({ inst: v.inst, gain: v.gain || 0.5, layer: v.layer || 0, notes: notes });
    });
    (tune.drums || []).forEach(function (d) {
      var hits = [], step = d.step * tune.unit, off = (d.offset || 0) * tune.unit;
      for (var b = off, i = 0; b < length - 1e-6; b += step, i++) {
        var c = d.pattern[i % d.pattern.length];
        if (c !== ".") hits.push({ beat: b, dur: step, kind: c });
      }
      tracks.push({ inst: d.drum, gain: d.gain || 0.5, layer: d.layer || 0, notes: hits, drum: true });
    });
    compiled[name] = { name: name, tune: tune, tracks: tracks, length: length, spb: 60 / tune.bpm };
    return compiled[name];
  }

  // ---- Instruments: (m, out, t, f, dur, level) ----

  function vibrato(ctx, osc, t, f, rate, depth, delay) {
    var lfo = ctx.createOscillator(), g = ctx.createGain();
    lfo.frequency.setValueAtTime(rate, t);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(f * depth, t + delay);
    lfo.connect(g); g.connect(osc.frequency);
    return lfo;
  }

  function adsr(g, t, level, attack, dur, release) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    g.gain.setValueAtTime(level * 0.85, t + Math.max(attack, dur - release * 0.5));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
  }

  var INSTRUMENTS = {
    fife: function (m, out, t, f, dur, level) {
      var ctx = m.ctx, o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o.type = "triangle"; o.frequency.setValueAtTime(f, t);
      o2.type = "sine"; o2.frequency.setValueAtTime(f * 2, t);
      var g2 = ctx.createGain(); g2.gain.setValueAtTime(0.18, t);
      var lfo = vibrato(ctx, o, t, f, 5.5, 0.006, Math.min(0.25, dur));
      o.connect(g); o2.connect(g2); g2.connect(g); g.connect(out);
      adsr(g, t, 0.16 * level, 0.025, dur * 0.92, 0.05);
      // A breath of air on the attack.
      var n = ctx.createBufferSource(); n.buffer = m.eng.noiseBuffer;
      var bf = ctx.createBiquadFilter(); bf.type = "bandpass"; bf.frequency.setValueAtTime(f * 2, t); bf.Q.setValueAtTime(4, t);
      var ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(0.05 * level, t + 0.02); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      n.connect(bf); bf.connect(ng); ng.connect(out);
      var end = t + dur + 0.1;
      o.start(t); o2.start(t); lfo.start(t); n.start(t, Math.random()); o.stop(end); o2.stop(end); lfo.stop(end); n.stop(t + 0.12);
    },
    fiddle: function (m, out, t, f, dur, level) {
      var ctx = m.ctx, o = ctx.createOscillator(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = "sawtooth"; o.frequency.setValueAtTime(f, t);
      flt.type = "lowpass"; flt.frequency.setValueAtTime(Math.min(6000, f * 4), t); flt.Q.setValueAtTime(1.2, t);
      var lfo = vibrato(ctx, o, t, f, 6, 0.007, Math.min(0.3, dur));
      o.connect(flt); flt.connect(g); g.connect(out);
      adsr(g, t, 0.09 * level, 0.05, dur, 0.12);
      o.start(t); lfo.start(t); o.stop(t + dur + 0.2); lfo.stop(t + dur + 0.2);
    },
    strings: function (m, out, t, f, dur, level) {
      var ctx = m.ctx, flt = ctx.createBiquadFilter(), g = ctx.createGain();
      flt.type = "lowpass"; flt.frequency.setValueAtTime(900, t); flt.Q.setValueAtTime(0.7, t);
      flt.connect(g); g.connect(out);
      var oscs = [-7, 7].map(function (cents) {
        var o = ctx.createOscillator();
        o.type = "sawtooth"; o.frequency.setValueAtTime(f, t); o.detune.setValueAtTime(cents, t);
        o.connect(flt); o.start(t); o.stop(t + dur + 0.5);
        return o;
      });
      adsr(g, t, 0.07 * level, Math.min(0.35, dur * 0.3), dur, 0.35);
      return oscs;
    },
    bass: function (m, out, t, f, dur, level) {
      var ctx = m.ctx, o = ctx.createOscillator(), o2 = ctx.createOscillator(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = "triangle"; o.frequency.setValueAtTime(f, t);
      o2.type = "sawtooth"; o2.frequency.setValueAtTime(f, t);
      flt.type = "lowpass"; flt.frequency.setValueAtTime(700, t); flt.frequency.exponentialRampToValueAtTime(250, t + dur);
      o.connect(g); o2.connect(flt); flt.connect(g); g.connect(out);
      adsr(g, t, 0.14 * level, 0.02, dur * 0.85, 0.1);
      o.start(t); o2.start(t); o.stop(t + dur + 0.15); o2.stop(t + dur + 0.15);
    },
    horn: function (m, out, t, f, dur, level) {
      var ctx = m.ctx, o = ctx.createOscillator(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = "sawtooth"; o.frequency.setValueAtTime(f, t);
      flt.type = "lowpass"; flt.frequency.setValueAtTime(f * 1.2, t);
      flt.frequency.linearRampToValueAtTime(f * 3, t + 0.15); flt.frequency.linearRampToValueAtTime(f * 2.2, t + dur);
      var lfo = vibrato(ctx, o, t, f, 4.5, 0.004, Math.min(0.5, dur));
      o.connect(flt); flt.connect(g); g.connect(out);
      adsr(g, t, 0.13 * level, 0.12, dur, 0.4);
      o.start(t); lfo.start(t); o.stop(t + dur + 0.5); lfo.stop(t + dur + 0.5);
    },
    snare: function (m, out, t, f, dur, level, kind) {
      var hits = kind === "r" ? 3 : 1, gap = dur / 3;
      for (var i = 0; i < hits; i++) {
        var at = t + i * gap, lv = (kind === "a" ? 1.3 : kind === "r" ? 0.55 + i * 0.15 : kind === "g" ? 0.4 : 1) * level;
        snareHit(m, out, at, lv);
      }
    },
    bassdrum: function (m, out, t, f, dur, level) {
      var ctx = m.ctx, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.3);
      o.connect(g); g.connect(out);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * level, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.start(t); o.stop(t + 0.5);
    },
    // A slack, cloth-covered drum for the defeat: low and dull.
    muffled: function (m, out, t, f, dur, level, kind) {
      var ctx = m.ctx, big = kind === "a" ? 1.5 : 1;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(80, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.5);
      o.connect(g); g.connect(out);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.45 * level * big, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6 * big);
      o.start(t); o.stop(t + 0.7 * big);
      var n = ctx.createBufferSource(); n.buffer = m.eng.noiseBuffer;
      var flt = ctx.createBiquadFilter(); flt.type = "lowpass"; flt.frequency.setValueAtTime(350, t);
      var ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.25 * level * big, t + 0.005); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      n.connect(flt); flt.connect(ng); ng.connect(out); n.start(t, Math.random()); n.stop(t + 0.3);
    }
  };

  function snareHit(m, out, t, level) {
    var ctx = m.ctx;
    var n = ctx.createBufferSource(); n.buffer = m.eng.noiseBuffer;
    var hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.setValueAtTime(1800, t);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * level, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    n.connect(hp); hp.connect(g); g.connect(out); n.start(t, Math.random()); n.stop(t + 0.15);
    var o = ctx.createOscillator(), og = ctx.createGain();
    o.type = "triangle"; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.05);
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.12 * level, t + 0.002); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.09);
  }

  // ---- Player ----

  function create(eng) {
    // A make-up gain so the band sits at a sensible level beside the guns.
    var trim = eng.ctx.createGain();
    trim.gain.setValueAtTime(2.2, 0);
    trim.connect(eng.bus.music);
    return { eng: eng, ctx: eng.ctx, out: trim, current: null, fading: [], intensity: 0 };
  }

  function stopPlayer(m, p, fade) {
    var t = m.ctx.currentTime;
    p.stopped = true;
    p.gain.gain.cancelScheduledValues(t);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t);
    p.gain.gain.linearRampToValueAtTime(0, t + fade);
    p.endAt = t + fade + 0.6;
    m.fading.push(p);
  }

  // Start the tune for a mode, crossfading from whatever is playing. A mode
  // that maps to the tune already playing (menu to calm) leaves it running.
  function play(m, mode) {
    var name = MODE_TUNE[mode] || mode;
    if (!TUNES[name]) name = null;
    if (m.current && m.current.song.name === name) return m.current;
    var ending = name === "heartOfOak" || name === "lament";
    var fade = ending ? 0.8 : FADE;
    if (m.current) stopPlayer(m, m.current, fade);
    m.current = null;
    if (!name) return null;
    var ctx = m.ctx, t = ctx.currentTime;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(1, t + (ending ? 0.3 : FADE));
    gain.connect(m.out);
    var layer = ctx.createGain();
    layer.gain.setValueAtTime(m.intensity, t);
    layer.connect(gain);
    var song = compile(name);
    m.current = {
      song: song, gain: gain, layer: layer, layerLevel: m.intensity,
      start: t + (ending ? 0.5 : 0.15), loop: 0, idx: song.tracks.map(function () { return 0; }), stopped: false
    };
    return m.current;
  }

  function setIntensity(m, v) {
    v = Math.max(0, Math.min(1, v || 0));
    m.intensity = v;
    var p = m.current;
    if (p && p.layerLevel !== v) {
      var t = m.ctx.currentTime;
      p.layer.gain.cancelScheduledValues(t);
      p.layer.gain.setValueAtTime(p.layer.gain.value, t);
      p.layer.gain.linearRampToValueAtTime(v, t + (v > p.layerLevel ? 4 : 2)); // swell in over a few bars
      p.layerLevel = v;
    }
  }

  // Schedule every note that starts before now + LOOKAHEAD.
  function schedule(m, p, horizon) {
    var song = p.song, spb = p.song.spb, loopLen = song.length * spb;
    for (;;) {
      var base = p.start + p.loop * loopLen, pending = false;
      for (var i = 0; i < song.tracks.length; i++) {
        var tr = song.tracks[i];
        while (p.idx[i] < tr.notes.length) {
          var n = tr.notes[p.idx[i]];
          var at = base + n.beat * spb;
          if (at >= horizon) { pending = true; break; }
          p.idx[i]++;
          if (at < m.ctx.currentTime - 0.05) continue; // fell behind (tab was hidden): skip
          var out = tr.layer ? p.layer : p.gain;
          try { INSTRUMENTS[tr.inst](m, out, at, tr.drum ? 0 : freq(n.midi), n.dur * spb, tr.gain, n.kind); } catch (err) { /* keep playing */ }
        }
      }
      if (pending) return;
      // Every track is done with this pass.
      if (!song.tune.loop) { if (base + loopLen < m.ctx.currentTime) p.finished = true; return; }
      if (base + loopLen >= horizon) return;
      p.loop++;
      p.idx = p.idx.map(function () { return 0; });
    }
  }

  function update(m) {
    var now = m.ctx.currentTime;
    if (m.current) {
      // If the page slept for a long while, jump the tune forward instead of
      // racing through every missed bar.
      var p = m.current, loopLen = p.song.length * p.song.spb;
      if (p.song.tune.loop && now - (p.start + (p.loop + 1) * loopLen) > 1) {
        p.loop = Math.floor((now - p.start) / loopLen);
        p.idx = p.idx.map(function () { return 0; });
      }
      schedule(m, p, now + LOOKAHEAD);
    }
    for (var i = m.fading.length - 1; i >= 0; i--) {
      var f = m.fading[i];
      if (now > f.endAt) { try { f.gain.disconnect(); } catch (err) {} m.fading.splice(i, 1); }
    }
  }

  function currentTune(m) { return m && m.current ? m.current.song.name : null; }

  var api = {
    TUNES: TUNES, MODE_TUNE: MODE_TUNE, INSTRUMENTS: INSTRUMENTS,
    parseABC: parseABC, compile: compile, freq: freq,
    create: create, play: play, setIntensity: setIntensity, update: update, currentTune: currentTune
  };
  if (typeof window !== "undefined") { window.EE = window.EE || {}; window.EE.music = api; }
  if (typeof module !== "undefined") module.exports = api;
})();
