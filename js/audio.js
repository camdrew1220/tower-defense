// audio.js: the sound engine and every sound effect, made with the Web Audio
// API (no sound files). Three channels (music, sound effects, ambience) feed a
// master bus with a gentle shared reverb. Music lives in music.js, ambience in
// ambience.js; this file owns the context, the buses and the settings.
//
// main.js calls EE.audio.handleEvents(events) with each frame's game events and
// EE.audio.tick(app, dt) every frame, which picks the music and ambience from
// app.screen, app.battleId and the game state. Settings: setVolume(v, channel),
// getVolume(channel), setMuted, isMuted, toggleMute, onChange. Saved in
// localStorage "ee.audio". Loads in Node for tests (an AudioContext can be injected).
(function () {
  "use strict";

  var STORAGE_KEY = "ee.audio";
  var CHANNELS = ["master", "music", "sfx", "ambience"];
  var DEFAULTS = { master: 0.7, music: 0.55, sfx: 0.8, ambience: 0.6 };
  var DEFAULT_VOLUME = DEFAULTS.master;
  var MAP_COLS = 20;

  var music = typeof module !== "undefined" ? require("./music.js") : null;
  var ambience = typeof module !== "undefined" ? require("./ambience.js") : null;
  function musicApi() { return music || (typeof window !== "undefined" && window.EE && window.EE.music) || null; }
  function ambienceApi() { return ambience || (typeof window !== "undefined" && window.EE && window.EE.ambience) || null; }

  // Which sounds each battery fires with. Unknown batteries get a mid cannon.
  var FIRE_SOUNDS = {
    marines: "musket",
    carronade: "cannonDeep",
    chainshot: "cannonSharp",
    chain: "cannonSharp",
    longgun: "cannonLong",
    "long-gun": "cannonLong",
    long: "cannonLong",
    victory: "broadside"
  };
  var CHAIN_TYPES = { chainshot: 1, chain: 1 };

  // Smallest gap (seconds) between two starts of the same sound, and most
  // copies of it that may sound at once, so big fights don't become noise.
  var MIN_GAP = {
    musket: 0.04, cannonDeep: 0.09, cannonSharp: 0.07, cannonMid: 0.08, cannonLong: 0.1, broadside: 0.3,
    chainWhirr: 0.1, hit: 0.05, sailRip: 0.08, splash: 0.06, splashBig: 0.12, burst: 0.08, creak: 0.35,
    bell: 0.5, whistle: 0.2, click: 0.03, coins: 0.1, upgrade: 0.1, signal: 1, signalReady: 1, leak: 0.2,
    fanfare: 1, drum: 1, launch: 0.25, ram: 0.12, ignite: 0.15, fizzle: 0.15
  };
  var MAX_VOICES = {
    musket: 5, cannonDeep: 4, cannonSharp: 4, cannonMid: 4, cannonLong: 3, broadside: 2, chainWhirr: 3,
    hit: 4, sailRip: 3, splash: 4, splashBig: 3, burst: 3, creak: 2, ignite: 3, ram: 3, fizzle: 3, launch: 2
  };
  // How long each sound rings (seconds), for voice counting and clean-up.
  var DURATION = {
    musket: 0.35, cannonDeep: 1.9, cannonSharp: 1.2, cannonMid: 1.5, cannonLong: 2.1, broadside: 2.3,
    chainWhirr: 0.8, hit: 0.35, sailRip: 0.45, splash: 0.8, splashBig: 1.9, burst: 1.2, creak: 1,
    bell: 3.3, whistle: 0.95, click: 0.1, coins: 0.35, upgrade: 0.45, signal: 1, signalReady: 1.6,
    leak: 0.75, fanfare: 2.6, drum: 2.8, launch: 1.4, ram: 1.4, ignite: 1.6, fizzle: 1
  };
  // Reverb send per sound (0 dry .. 1 very wet). Cannons ring across the water.
  var WET = {
    cannonDeep: 0.45, cannonSharp: 0.35, cannonMid: 0.4, cannonLong: 0.55, broadside: 0.5, musket: 0.25,
    bell: 0.5, splashBig: 0.3, creak: 0.3, signal: 0.35, signalReady: 0.4, fanfare: 0.4, drum: 0.5
  };
  // Sounds tied to the game world get pitch variation; interface sounds don't.
  var STEADY = { click: 1, coins: 1, upgrade: 1, signal: 1, signalReady: 1, fanfare: 1, drum: 1, bell: 1 };

  // Map one game event to the sounds it makes (names from RECIPES).
  function soundsForEvent(e) {
    switch (e && e.type) {
      case "fire":
        if (CHAIN_TYPES[e.towerType]) return ["cannonSharp", "chainWhirr"];
        return [FIRE_SOUNDS[e.towerType] || "cannonMid"];
      case "hit": return CHAIN_TYPES[e.towerType] ? ["sailRip"] : ["hit"];
      case "miss": return ["splash"];
      case "burst": return CHAIN_TYPES[e.towerType] ? ["sailRip"] : ["burst"];
      case "sunk": return ["creak", "splashBig"];
      case "leak": return ["cannonLong", "leak"]; // the fort's alarm gun
      case "build": return ["whistle"];
      case "sell": return ["coins"];
      case "earlyWave": return ["coins"];
      case "waveCleared": return ["coins"];
      case "upgrade": return ["upgrade"];
      case "signal": return ["signal"];
      case "signalReady": return ["signalReady"];
      case "spawn": return e.enemyType === "liner" || e.enemyType === "flagship" || e.boss ? ["creak"] : [];
      case "waveStart": return ["bell"];
      case "launch": return ["launch"];
      case "ram": return ["ram"];
      case "ignite": return ["ignite"];
      case "fireshipLost": return ["fizzle"];
      // Victory and defeat have their own music (music.js); these are short
      // stings for when music is turned down.
      case "victory": return ["fanfare"];
      case "defeat": return ["drum"];
      default: return [];
    }
  }

  // ---- Settings ----

  function clampVolume(v, fallback) {
    v = Number(v);
    if (!isFinite(v)) return fallback === undefined ? DEFAULT_VOLUME : fallback;
    return Math.max(0, Math.min(1, v));
  }

  function channelKey(ch) {
    if (ch === undefined || ch === null || ch === "master" || ch === "volume") return "volume";
    return CHANNELS.indexOf(ch) > 0 ? ch : null;
  }

  function defaultStorage() {
    try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (err) { return null; }
  }

  // Version 1 saved { volume, muted }; version 2 adds a level per channel.
  function loadSettings(storage) {
    var s = { volume: DEFAULTS.master, muted: false, music: DEFAULTS.music, sfx: DEFAULTS.sfx, ambience: DEFAULTS.ambience };
    try {
      var raw = storage && storage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw) || {};
        s.volume = clampVolume(parsed.volume, DEFAULTS.master);
        s.muted = !!parsed.muted;
        s.music = clampVolume(parsed.music, DEFAULTS.music);
        s.sfx = clampVolume(parsed.sfx, DEFAULTS.sfx);
        s.ambience = clampVolume(parsed.ambience, DEFAULTS.ambience);
      }
    } catch (err) { /* bad or blocked storage: keep defaults */ }
    return s;
  }

  function saveSettings(storage, s) {
    try {
      if (storage) storage.setItem(STORAGE_KEY, JSON.stringify({ volume: s.volume, muted: s.muted, music: s.music, sfx: s.sfx, ambience: s.ambience }));
    } catch (err) { /* private mode or full: settings just won't persist */ }
  }

  // ---- Synth helpers. Each recipe takes (a, t): a is the engine, t the start
  // time; it connects its nodes to a.out and scales pitch by a.pitch. ----

  function env(param, t, peak, attack, decay) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  function noise(a, t, dur, filterType, freq, q, peak, attack, decay) {
    var p = a.pitch || 1;
    var src = a.ctx.createBufferSource();
    src.buffer = a.noiseBuffer;
    if (src.playbackRate) src.playbackRate.setValueAtTime(p, t);
    var f = a.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq * p, t);
    f.Q.setValueAtTime(q, t);
    var g = a.ctx.createGain();
    env(g.gain, t, peak, attack, decay);
    src.connect(f); f.connect(g); g.connect(a.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur);
    return f;
  }

  function tone(a, t, wave, f0, f1, peak, attack, decay) {
    var p = a.pitch || 1;
    var o = a.ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(f0 * p, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1 * p, t + attack + decay);
    var g = a.ctx.createGain();
    env(g.gain, t, peak, attack, decay);
    o.connect(g); g.connect(a.out);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
    return o;
  }

  // A layered gun: a low thump you feel, a boom of filtered noise, a sharp
  // crack on top and a rumbling tail. size 1 = big deep gun, 0 = small sharp gun.
  function cannon(a, t, size) {
    var low = 32 + (1 - size) * 45;
    tone(a, t, "sine", 95 + (1 - size) * 110, low, 0.95, 0.004, 0.3 + size * 0.6);       // thump
    tone(a, t, "triangle", 60 + (1 - size) * 60, 28, 0.35 + size * 0.2, 0.01, 0.5 + size * 0.5); // sub body
    noise(a, t, 1.8, "lowpass", 300 + (1 - size) * 1300, 0.7, 0.8, 0.004, 0.25 + size * 0.85); // boom
    noise(a, t, 0.12, "highpass", 2400, 0.7, 0.3 + (1 - size) * 0.25, 0.001, 0.05);           // crack
    noise(a, t, 0.08, "bandpass", 4200, 1.5, 0.18, 0.001, 0.03);                                 // snap of the flint
    var tail = noise(a, t + 0.05, 2, "lowpass", 220, 0.6, 0.25 + size * 0.15, 0.08, 0.7 + size * 0.8);
    tail.frequency.exponentialRampToValueAtTime(90, t + 1.5);                                    // rolling echo
  }

  function brass(a, t, freq, dur, level) {
    var o = a.ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(freq, t);
    var f = a.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(freq * 1.5, t);
    f.frequency.linearRampToValueAtTime(freq * 5, t + 0.06);
    f.frequency.linearRampToValueAtTime(freq * 3, t + dur);
    var g = a.ctx.createGain();
    var peak = 0.18 * (level || 1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.04);
    g.gain.setValueAtTime(peak * 0.8, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
    o.connect(f); f.connect(g); g.connect(a.out);
    o.start(t); o.stop(t + dur + 0.2);
  }

  // Crackling flames: many tiny random clicks of band-passed noise.
  function crackle(a, t, dur, count, level) {
    for (var i = 0; i < count; i++) {
      var at = t + Math.random() * dur;
      noise(a, at, 0.05, "bandpass", 1500 + Math.random() * 3000, 3, level * (0.4 + Math.random() * 0.6), 0.001, 0.015 + Math.random() * 0.02);
    }
  }

  function creakAt(a, t, level) {
    var p = a.pitch || 1;
    var o = a.ctx.createOscillator();
    o.type = "sawtooth";
    var base = (70 + Math.random() * 40) * p;
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * 1.6, t + 0.35);
    o.frequency.linearRampToValueAtTime(base * 1.1, t + 0.8);
    var f = a.ctx.createBiquadFilter();
    f.type = "bandpass"; f.frequency.setValueAtTime(700, t); f.Q.setValueAtTime(6, t);
    var g = a.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.55 * level, t + 0.1);
    g.gain.linearRampToValueAtTime(0.25 * level, t + 0.4);
    g.gain.linearRampToValueAtTime(0.48 * level, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(f); f.connect(g); g.connect(a.out);
    o.start(t); o.stop(t + 0.95);
  }

  var RECIPES = {
    cannonDeep: function (a, t) { cannon(a, t, 1); },
    cannonSharp: function (a, t) { cannon(a, t, 0); },
    cannonMid: function (a, t) { cannon(a, t, 0.5); },
    cannonLong: function (a, t) {
      // The long gun: a deep boom with a whistle of shot leaving the barrel.
      cannon(a, t, 0.9);
      var w = noise(a, t + 0.05, 0.7, "bandpass", 2600, 8, 0.07, 0.05, 0.5);
      w.frequency.exponentialRampToValueAtTime(900, t + 0.6);
    },
    broadside: function (a, t) {
      // Five guns in quick succession through a quieter bus, so the rolling
      // broadside doesn't drown out every other battery.
      var bus = a.ctx.createGain(), out = a.out;
      bus.gain.setValueAtTime(0.5, t); bus.connect(out);
      a.out = bus;
      try { for (var i = 0; i < 5; i++) cannon(a, t + i * 0.07 + Math.random() * 0.03, 0.85); }
      finally { a.out = out; }
    },
    musket: function (a, t) {
      // A volley of muskets: a sharp crack, a few ragged shots after, smoke puff.
      noise(a, t, 0.15, "highpass", 1200 + Math.random() * 500, 0.8, 0.6, 0.001, 0.07);
      noise(a, t + 0.025 + Math.random() * 0.02, 0.12, "highpass", 1500, 0.8, 0.3, 0.001, 0.05);
      noise(a, t, 0.3, "bandpass", 500, 1, 0.18, 0.002, 0.15);
      tone(a, t, "sine", 180, 70, 0.2, 0.002, 0.06);
    },
    chainWhirr: function (a, t) {
      // Chain shot spinning through the air: a whirring, wobbling hum.
      var o = a.ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(160 * (a.pitch || 1), t);
      o.frequency.exponentialRampToValueAtTime(90, t + 0.7);
      var f = a.ctx.createBiquadFilter();
      f.type = "bandpass"; f.frequency.setValueAtTime(900, t); f.Q.setValueAtTime(3, t);
      var g = a.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      var lfo = a.ctx.createOscillator();
      lfo.frequency.setValueAtTime(22, t);
      lfo.frequency.linearRampToValueAtTime(12, t + 0.7);
      var depth = a.ctx.createGain(); depth.gain.setValueAtTime(0.1, t);
      lfo.connect(depth); depth.connect(g.gain);
      g.gain.linearRampToValueAtTime(0.14, t + 0.1);
      g.gain.linearRampToValueAtTime(0.0001, t + 0.75);
      o.connect(f); f.connect(g); g.connect(a.out);
      o.start(t); lfo.start(t); o.stop(t + 0.8); lfo.stop(t + 0.8);
    },
    hit: function (a, t) {
      // Shot striking timber: a woody thud and a splintering crunch.
      tone(a, t, "triangle", 160, 60, 0.4, 0.002, 0.12);
      noise(a, t, 0.15, "bandpass", 900, 2, 0.22, 0.001, 0.08);
      crackle(a, t + 0.01, 0.12, 4, 0.12);
    },
    sailRip: function (a, t) {
      // Canvas tearing: a rasping, falling band of noise.
      var f = noise(a, t, 0.45, "bandpass", 3000, 2.5, 0.45, 0.01, 0.3);
      f.frequency.exponentialRampToValueAtTime(1200, t + 0.35);
      crackle(a, t, 0.25, 6, 0.15);
    },
    splash: function (a, t) {
      var f = noise(a, t, 0.7, "bandpass", 1400, 1.2, 0.35, 0.02, 0.45);
      f.frequency.exponentialRampToValueAtTime(350, t + 0.5);
      tone(a, t, "sine", 300, 120, 0.08, 0.005, 0.08); // the plop
    },
    splashBig: function (a, t) {
      var f = noise(a, t + 0.15, 1.6, "lowpass", 2200, 0.8, 0.6, 0.06, 1.2);
      f.frequency.exponentialRampToValueAtTime(250, t + 1.4);
      // Bubbles as she goes under.
      for (var i = 0; i < 6; i++) {
        var bt = t + 0.6 + i * 0.13 + Math.random() * 0.08, bf = 250 + Math.random() * 300;
        tone(a, bt, "sine", bf, bf * 1.8, 0.05, 0.005, 0.06);
      }
    },
    burst: function (a, t) {
      // Carronade grape bursting among the ships: thud plus a spray of splashes.
      tone(a, t, "sine", 120, 45, 0.5, 0.003, 0.25);
      for (var i = 0; i < 3; i++) {
        var f = noise(a, t + 0.04 + i * 0.05, 0.6, "bandpass", 1600, 1.2, 0.18, 0.01, 0.35);
        f.frequency.exponentialRampToValueAtTime(400, t + 0.5);
      }
    },
    creak: function (a, t) { creakAt(a, t, 1); },
    bell: function (a, t) {
      // Ship's bell, struck twice: inharmonic partials with long decays.
      var partials = [[0.5, 0.25, 2.6], [1, 0.4, 2.2], [1.19, 0.12, 1.4], [1.56, 0.1, 1.1], [2, 0.12, 1.0], [2.74, 0.06, 0.6], [3.76, 0.04, 0.4]];
      [0, 0.45].forEach(function (off) {
        partials.forEach(function (p) {
          tone(a, t + off, "sine", 620 * p[0], 620 * p[0], p[1] * 0.7, 0.003, p[2]);
        });
      });
    },
    signalReady: function (a, t) {
      // A small bell ding-ding: the signal can be raised again.
      var partials = [[1, 0.3, 1.2], [2, 0.1, 0.7], [2.74, 0.05, 0.4]];
      [0, 0.22].forEach(function (off) {
        partials.forEach(function (p) { tone(a, t + off, "sine", 1240 * p[0], 1240 * p[0], p[1] * 0.6, 0.002, p[2]); });
      });
    },
    whistle: function (a, t) {
      // Bosun's call: a rising pipe, a warble at the top, then a fall.
      var o = a.ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(1500, t);
      o.frequency.exponentialRampToValueAtTime(2300, t + 0.25);
      o.frequency.setValueAtTime(2300, t + 0.55);
      o.frequency.exponentialRampToValueAtTime(1700, t + 0.8);
      var lfo = a.ctx.createOscillator();
      lfo.frequency.setValueAtTime(14, t);
      var depth = a.ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(90, t + 0.3);
      depth.gain.linearRampToValueAtTime(0, t + 0.55);
      lfo.connect(depth); depth.connect(o.frequency);
      var g = a.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.05);
      g.gain.setValueAtTime(0.1, t + 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      o.connect(g); g.connect(a.out);
      o.start(t); lfo.start(t); o.stop(t + 0.9); lfo.stop(t + 0.9);
    },
    click: function (a, t) {
      tone(a, t, "triangle", 1200, 700, 0.12, 0.001, 0.04);
    },
    upgrade: function (a, t) {
      tone(a, t, "triangle", 784, 784, 0.15, 0.003, 0.12);
      tone(a, t + 0.1, "triangle", 1047, 1047, 0.15, 0.003, 0.25);
      noise(a, t, 0.1, "bandpass", 1800, 2, 0.06, 0.001, 0.05); // hammer tap
    },
    signal: function (a, t) {
      // "England Expects": a quick rising brass call as the flags go up.
      brass(a, t, 523, 0.12); brass(a, t + 0.14, 659, 0.12); brass(a, t + 0.28, 784, 0.5);
    },
    coins: function (a, t) {
      tone(a, t, "triangle", 1900, 1900, 0.15, 0.002, 0.15);
      tone(a, t + 0.07, "triangle", 2500, 2500, 0.12, 0.002, 0.2);
    },
    leak: function (a, t) {
      tone(a, t, "triangle", 330, 220, 0.25, 0.01, 0.35);
      tone(a, t + 0.18, "triangle", 262, 165, 0.25, 0.01, 0.45);
    },
    launch: function (a, t) {
      // A fireship slipping its moorings: timber creak and flames catching.
      creakAt(a, t, 0.6);
      var f = noise(a, t + 0.15, 1.2, "bandpass", 500, 1, 0.5, 0.25, 0.8);
      f.frequency.exponentialRampToValueAtTime(1800, t + 0.9);
      crackle(a, t + 0.2, 1, 10, 0.22);
    },
    ram: function (a, t) {
      // A fireship crashing home: a heavy crunch and a whoosh of fire.
      tone(a, t, "sine", 110, 40, 0.6, 0.003, 0.3);
      noise(a, t, 0.25, "bandpass", 700, 1.5, 0.35, 0.002, 0.15);
      var f = noise(a, t + 0.05, 1.3, "lowpass", 400, 0.8, 0.45, 0.15, 0.9);
      f.frequency.exponentialRampToValueAtTime(3000, t + 0.5);
      crackle(a, t + 0.1, 1, 14, 0.15);
    },
    ignite: function (a, t) {
      // Flames catching hold: a rising roar with crackles.
      var f = noise(a, t, 1.5, "bandpass", 300, 0.9, 0.6, 0.3, 1);
      f.frequency.exponentialRampToValueAtTime(1600, t + 0.8);
      crackle(a, t + 0.1, 1.2, 12, 0.2);
    },
    fizzle: function (a, t) {
      // A fireship lost: burning timber hissing into the sea.
      var f = noise(a, t, 1, "highpass", 3000, 0.7, 0.22, 0.02, 0.8);
      f.frequency.exponentialRampToValueAtTime(1200, t + 0.8);
      tone(a, t, "sine", 260, 110, 0.08, 0.01, 0.2);
    },
    fanfare: function (a, t) {
      // A short brass call: G C E G, then a held C chord.
      var notes = [[392, 0, 0.18], [523, 0.2, 0.18], [659, 0.4, 0.18], [784, 0.6, 0.35], [659, 0.98, 0.15], [784, 1.15, 1.2]];
      notes.forEach(function (n) { brass(a, t + n[1], n[0], n[2]); });
      brass(a, t + 1.15, 523, 1.2, 0.5);
      brass(a, t + 1.15, 392, 1.2, 0.4);
    },
    drum: function (a, t) {
      // Slow, low muffled drum: four beats, the last one heavier.
      [0, 0.6, 1.2, 1.95].forEach(function (off, i) {
        var big = i === 3 ? 1.4 : 1;
        tone(a, t + off, "sine", 90, 42, 0.8 * big, 0.005, 0.5 * big);
        noise(a, t + off, 0.4, "lowpass", 300, 0.8, 0.35 * big, 0.003, 0.2);
      });
    }
  };

  // A reverb impulse: decaying stereo noise, darker as it fades, like sound
  // carrying over open water to the shore and back.
  function makeImpulse(ctx, seconds) {
    var rate = ctx.sampleRate, len = Math.max(1, Math.floor(rate * seconds));
    var buf = ctx.createBuffer(2, len, rate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch), last = 0;
      for (var i = 0; i < len; i++) {
        var k = i / len, decay = Math.pow(1 - k, 2.6);
        var smooth = 0.25 + 0.7 * k; // later reflections lose their treble
        last = last * smooth + (Math.random() * 2 - 1) * (1 - smooth);
        d[i] = last * decay * (i < rate * 0.012 ? i / (rate * 0.012) : 1);
      }
    }
    return buf;
  }

  // ---- Engine ----

  function createAudio(opts) {
    opts = opts || {};
    var storage = opts.storage !== undefined ? opts.storage : defaultStorage();
    return {
      ctx: null, out: null, master: null, bus: null, reverb: null, noiseBuffer: null,
      settings: loadSettings(storage), storage: storage, lastPlayed: {}, voices: {},
      duck: 1, pitch: 1, mapCols: MAP_COLS,
      music: null, ambience: null, mode: null, ambienceId: null,
      signalWasReady: null, lastState: null, flagshipSeen: false,
      AudioCtor: opts.AudioContext || (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) || null
    };
  }

  // Browsers only allow sound after a user gesture: call this from one.
  function unlock(a) {
    if (!a.AudioCtor) return false;
    try {
      if (!a.ctx) {
        var ctx = a.ctx = new a.AudioCtor();
        a.master = ctx.createGain();
        var comp = ctx.createDynamicsCompressor();
        if (comp.threshold) { comp.threshold.setValueAtTime(-14, 0); comp.ratio.setValueAtTime(6, 0); }
        a.master.connect(comp); comp.connect(ctx.destination);
        a.bus = {};
        ["music", "sfx", "ambience"].forEach(function (ch) { a.bus[ch] = ctx.createGain(); a.bus[ch].connect(a.master); });
        // Shared reverb: each bus has a send into it. Sound effects send per voice.
        a.reverb = ctx.createGain();
        var conv = ctx.createConvolver();
        conv.buffer = makeImpulse(ctx, 2.4);
        var wet = ctx.createGain(); wet.gain.setValueAtTime(0.6, 0);
        a.reverb.connect(conv); conv.connect(wet); wet.connect(a.master);
        a.send = {};
        ["music", "ambience"].forEach(function (ch) {
          a.send[ch] = ctx.createGain(); a.send[ch].gain.setValueAtTime(ch === "music" ? 0.22 : 0.3, 0);
          a.bus[ch].connect(a.send[ch]); a.send[ch].connect(a.reverb);
        });
        a.sfxReverb = ctx.createGain(); a.sfxReverb.connect(a.reverb);
        a.out = a.bus.sfx;
        var len = Math.floor(ctx.sampleRate * 1.5);
        a.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
        var data = a.noiseBuffer.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        applyVolume(a);
        var M = musicApi(), A = ambienceApi();
        if (M) a.music = M.create(a);
        if (A) a.ambience = A.create(a);
      }
      if (a.ctx.state === "suspended" && a.ctx.resume) {
        var r = a.ctx.resume();
        if (r && r.catch) r.catch(function () {});
      }
      return true;
    } catch (err) { a.AudioCtor = null; a.ctx = null; return false; }
  }

  function setGain(a, node, v) {
    var t = a.ctx.currentTime;
    if (node.gain.cancelScheduledValues) node.gain.cancelScheduledValues(t);
    node.gain.setValueAtTime(node.gain.value, t);
    node.gain.linearRampToValueAtTime(v, t + 0.08);
  }

  function applyVolume(a) {
    if (!a.master) return;
    var s = a.settings, sq = function (v) { return v * v; }; // squared: sliders feel even
    setGain(a, a.master, s.muted ? 0 : sq(s.volume));
    setGain(a, a.bus.music, sq(s.music) * a.duck);
    setGain(a, a.bus.sfx, sq(s.sfx));
    setGain(a, a.bus.ambience, sq(s.ambience) * (0.5 + 0.5 * a.duck));
  }

  function panFor(a, x) {
    if (typeof x !== "number" || !isFinite(x)) return 0;
    return Math.max(-0.85, Math.min(0.85, (x / a.mapCols) * 2 - 1));
  }

  // Plays one sound effect. opts: { x } in tiles for stereo position, { gain }.
  function play(a, name, opts) {
    var recipe = RECIPES[name];
    opts = opts || {};
    if (!recipe || !a.ctx || a.settings.muted || a.settings.volume <= 0 || a.settings.sfx <= 0) return false;
    if (a.ctx.state === "suspended") return false;
    var now = a.ctx.currentTime;
    var gap = MIN_GAP[name] || 0.05;
    if (a.lastPlayed[name] !== undefined && now - a.lastPlayed[name] < gap) return false;
    var live = (a.voices[name] || []).filter(function (end) { return end > now; });
    if (live.length >= (MAX_VOICES[name] || 3)) { a.voices[name] = live; return false; }
    a.lastPlayed[name] = now;
    var dur = DURATION[name] || 1.5;
    live.push(now + dur);
    a.voices[name] = live;

    var ctx = a.ctx, input = ctx.createGain(), tail = input;
    input.gain.setValueAtTime(opts.gain || 1, now);
    var pan = panFor(a, opts.x);
    if (pan && ctx.createStereoPanner) {
      var p = ctx.createStereoPanner();
      p.pan.setValueAtTime(pan, now);
      input.connect(p); tail = p;
    }
    tail.connect(a.bus.sfx);
    var wet = null;
    if (WET[name] !== 0) {
      wet = ctx.createGain(); wet.gain.setValueAtTime(WET[name] || 0.15, now);
      tail.connect(wet); wet.connect(a.sfxReverb);
    }
    var out = a.out;
    a.out = input;
    a.pitch = STEADY[name] ? 1 : 0.94 + Math.random() * 0.12; // slight variation per shot
    try { recipe(a, now + 0.01); } catch (err) { return false; }
    finally { a.out = out; a.pitch = 1; }
    // Free the voice's own nodes once it has rung out.
    if (typeof setTimeout === "function") {
      setTimeout(function () {
        try { input.disconnect(); if (tail !== input) tail.disconnect(); if (wet) wet.disconnect(); } catch (err) {}
      }, (dur + 0.6) * 1000);
    }
    return true;
  }

  function handleEvents(a, events) {
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      var names = soundsForEvent(e);
      for (var j = 0; j < names.length; j++) {
        // With music playing, the victory and defeat tunes replace the stings.
        if ((names[j] === "fanfare" || names[j] === "drum") && a.music && a.settings.music > 0) continue;
        play(a, names[j], { x: e.x });
      }
      if (a.music && musicApi() && e.type === "spawn" && (e.boss || e.enemyType === "flagship")) {
        a.flagshipSeen = true;
      }
    }
  }

  // ---- Music and ambience follow the screen and the battle ----

  // Which tune fits now: menu on the title and chart, calm between waves,
  // the march during a wave, victory or defeat when a battle ends.
  function musicMode(app) {
    if (!app || app.screen !== "game" || !app.state) return "menu";
    var ph = app.state.phase;
    if (ph === "won") return "victory";
    if (ph === "lost") return "defeat";
    if (ph === "wave") return "battle";
    // The sandbox has no waves: the march plays while sent ships are afloat.
    if (app.state.sandbox && app.state.enemies && app.state.enemies.length) return "battle";
    return "calm";
  }

  function flagshipAfloat(state) {
    var list = (state && state.enemies) || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if ((e.boss || e.type === "flagship") && !e.dead && !(e.hp <= 0)) return true;
    }
    return false;
  }

  function ambienceFor(app) {
    if (!app || app.screen !== "game") return "menu";
    return app.battleId || "nile";
  }

  function tick(a, app, dt) {
    if (!a.ctx) return;
    var state = app && app.state;
    if (state && state.map && state.map.cols) a.mapCols = state.map.cols;

    // A new battle (fresh state) starts from scratch.
    if (state !== a.lastState) { a.lastState = state; a.flagshipSeen = false; a.signalWasReady = null; }

    // Pausing (or the settings over a battle) lowers music and ambience.
    var duck = app && app.screen === "game" && (app.paused || app.settingsOpen) && state && state.phase !== "won" && state.phase !== "lost" ? 0.45 : 1;
    if (duck !== a.duck) { a.duck = duck; applyVolume(a); }

    var mode = musicMode(app);
    var M = musicApi();
    if (a.music && M) {
      if (mode !== a.mode) {
        a.mode = mode;
        M.play(a.music, mode);
      }
      var boss = mode === "battle" && (a.flagshipSeen || flagshipAfloat(state)) ? 1 : 0;
      M.setIntensity(a.music, boss);
      M.update(a.music, dt);
    } else a.mode = mode;

    var A = ambienceApi();
    if (a.ambience && A) {
      var id = ambienceFor(app);
      if (id !== a.ambienceId) { a.ambienceId = id; A.setScene(a.ambience, id); }
      var progress = state && state.waves && state.waves.length ? Math.max(0, state.waveIndex) / Math.max(1, state.waves.length - 1) : 0;
      A.update(a.ambience, dt, { progress: progress, running: !(app && app.paused) });
    }

    // The signal recharged: a small bell. Only during a battle.
    var G = typeof window !== "undefined" && window.EE && window.EE.game;
    if (state && G && G.signalStatus && app.screen === "game") {
      var ready = !!G.signalStatus(state).ready;
      if (a.signalWasReady === false && ready) play(a, "signalReady");
      a.signalWasReady = ready;
    }
  }

  function setVolume(a, v, channel) {
    var key = channelKey(channel);
    if (!key) return;
    a.settings[key] = clampVolume(v, a.settings[key]);
    applyVolume(a); saveSettings(a.storage, a.settings);
  }
  function getVolume(a, channel) {
    var key = channelKey(channel);
    return key ? a.settings[key] : 0;
  }
  function setMuted(a, m) { a.settings.muted = !!m; applyVolume(a); saveSettings(a.storage, a.settings); }

  // ---- Public api: one shared engine. init() swaps it (tests inject a fake
  // AudioContext and storage). Every call is safe before unlock(). ----

  var engine = createAudio();
  var listeners = [];
  function changed() { listeners.forEach(function (fn) { try { fn(engine.settings); } catch (err) {} }); }

  // Wire a mute button and a volume slider (either may be null), and let the
  // first click or key press anywhere unlock audio, and M toggle mute.
  var gestureBound = false;
  function bindControls(muteBtn, slider) {
    function refresh() {
      if (muteBtn) {
        muteBtn.textContent = engine.settings.muted ? "Sound off" : "Sound on";
        muteBtn.setAttribute("aria-pressed", engine.settings.muted ? "true" : "false");
      }
      if (slider) slider.value = String(Math.round(engine.settings.volume * 100));
    }
    if (!gestureBound) {
      gestureBound = true;
      document.addEventListener("pointerdown", function () { api.unlock(); }, true);
      document.addEventListener("keydown", function (ev) {
        api.unlock();
        var tag = ev.target && ev.target.tagName;
        if ((ev.key === "m" || ev.key === "M") && !ev.ctrlKey && !ev.metaKey && tag !== "INPUT" && tag !== "TEXTAREA") api.toggleMute();
      }, true);
      // Silence everything (and save the CPU) while the tab is hidden.
      document.addEventListener("visibilitychange", function () {
        var c = engine.ctx;
        if (!c) return;
        try { if (document.hidden) { if (c.suspend) c.suspend(); } else if (c.resume) c.resume(); } catch (err) {}
      });
    }
    if (muteBtn) muteBtn.addEventListener("click", function () { api.toggleMute(); muteBtn.blur(); });
    if (slider) slider.addEventListener("input", function () {
      api.setVolume(Number(slider.value) / 100);
      if (engine.settings.muted && engine.settings.volume > 0) api.setMuted(false);
    });
    listeners.push(refresh);
    refresh();
  }

  var api = {
    RECIPES: RECIPES, FIRE_SOUNDS: FIRE_SOUNDS, STORAGE_KEY: STORAGE_KEY, CHANNELS: CHANNELS, DEFAULTS: DEFAULTS,
    MAX_VOICES: MAX_VOICES, DURATION: DURATION,
    soundsForEvent: soundsForEvent, clampVolume: clampVolume, musicMode: musicMode, flagshipAfloat: flagshipAfloat,
    loadSettings: loadSettings, saveSettings: saveSettings,
    init: function (opts) { engine = createAudio(opts); changed(); return engine; },
    engine: function () { return engine; },
    unlock: function () { return unlock(engine); },
    play: function (name, opts) { return play(engine, name, opts); },
    handleEvents: function (events) { handleEvents(engine, events); },
    tick: function (app, dt) { try { tick(engine, app, dt || 0); } catch (err) { /* sound must never stop the game */ } },
    onScreen: function () { /* tick() follows app.screen; kept so screens.js may call it */ },
    setVolume: function (v, channel) { setVolume(engine, v, channel); changed(); },
    getVolume: function (channel) { return getVolume(engine, channel); },
    setMuted: function (m) { setMuted(engine, m); changed(); },
    isMuted: function () { return engine.settings.muted; },
    toggleMute: function () { api.setMuted(!engine.settings.muted); return engine.settings.muted; },
    onChange: function (fn) { listeners.push(fn); },
    bindControls: bindControls
  };
  if (typeof window !== "undefined") { window.EE = window.EE || {}; window.EE.audio = api; }
  if (typeof module !== "undefined") module.exports = api;
})();
