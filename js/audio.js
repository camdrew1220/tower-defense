// audio.js: every sound effect, made with the Web Audio API (no sound files).
// main.js passes each frame's game events to EE.audio.handleEvents(); the
// settings screen calls setVolume(0..1) / setMuted(bool), menus play("click").
// Volume and mute are saved in localStorage under "ee.audio". Loads in Node for tests
// (no AudioContext there, so play() does nothing unless one is injected).
(function () {
  "use strict";

  var STORAGE_KEY = "ee.audio";
  var DEFAULT_VOLUME = 0.7;

  // Which sound each battery fires with. Unknown batteries get a mid cannon.
  var FIRE_SOUNDS = {
    marines: "musket",
    carronade: "cannonDeep",
    chainshot: "cannonSharp",
    chain: "cannonSharp",
    longgun: "cannonDeep",
    "long-gun": "cannonDeep",
    long: "cannonDeep",
    victory: "broadside"
  };

  // Smallest gap (seconds) between two plays of the same sound, so a dozen
  // batteries firing in one frame don't stack into one deafening blast.
  var MIN_GAP = {
    musket: 0.04, cannonDeep: 0.09, cannonSharp: 0.07, cannonMid: 0.08, broadside: 0.3,
    hit: 0.05, splash: 0.06, splashBig: 0.12, creak: 0.35, bell: 0.5,
    whistle: 0.2, click: 0.03, coins: 0.1, upgrade: 0.1, signal: 1, leak: 0.2, fanfare: 1, drum: 1
  };

  // Map one game event to the sounds it makes (names from RECIPES).
  function soundsForEvent(e) {
    switch (e && e.type) {
      case "fire": return [FIRE_SOUNDS[e.towerType] || "cannonMid"];
      case "hit": return ["hit"];
      case "miss": return ["splash"];
      case "sunk": return ["creak", "splashBig"];
      case "leak": return ["leak"];
      case "build": return ["whistle"];
      case "sell": return ["coins"];
      case "earlyWave": return ["coins"];
      case "upgrade": return ["upgrade"];
      case "signal": return ["signal"];
      case "burst": return ["splash"];
      case "spawn": return e.enemyType === "liner" || e.enemyType === "flagship" ? ["creak"] : [];
      case "waveStart": return ["bell"];
      case "victory": return ["fanfare"];
      case "defeat": return ["drum"];
      default: return [];
    }
  }

  function clampVolume(v) {
    v = Number(v);
    if (!isFinite(v)) return DEFAULT_VOLUME;
    return Math.max(0, Math.min(1, v));
  }

  function defaultStorage() {
    try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (err) { return null; }
  }

  function loadSettings(storage) {
    var s = { volume: DEFAULT_VOLUME, muted: false };
    try {
      var raw = storage && storage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        s.volume = clampVolume(parsed.volume);
        s.muted = !!parsed.muted;
      }
    } catch (err) { /* bad or blocked storage: keep defaults */ }
    return s;
  }

  function saveSettings(storage, s) {
    try { if (storage) storage.setItem(STORAGE_KEY, JSON.stringify({ volume: s.volume, muted: s.muted })); }
    catch (err) { /* private mode or full: settings just won't persist */ }
  }

  // ---- Synth helpers. Each recipe takes (a, t) where a is the engine and
  // t the start time, and connects its nodes to a.out. ----

  function env(param, t, peak, attack, decay) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  function noise(a, t, dur, filterType, freq, q, peak, attack, decay) {
    var src = a.ctx.createBufferSource();
    src.buffer = a.noiseBuffer;
    var f = a.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.setValueAtTime(freq, t);
    f.Q.setValueAtTime(q, t);
    var g = a.ctx.createGain();
    env(g.gain, t, peak, attack, decay);
    src.connect(f); f.connect(g); g.connect(a.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur);
    return f;
  }

  function tone(a, t, wave, f0, f1, peak, attack, decay) {
    var o = a.ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    var g = a.ctx.createGain();
    env(g.gain, t, peak, attack, decay);
    o.connect(g); g.connect(a.out);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
    return o;
  }

  function cannon(a, t, size) {
    // size 1 = big deep gun, 0 = small sharp gun
    var low = 35 + (1 - size) * 45;
    tone(a, t, "sine", 110 + (1 - size) * 120, low, 0.9, 0.005, 0.35 + size * 0.7);
    noise(a, t, 1.6, "lowpass", 350 + (1 - size) * 1400, 0.7, 0.8, 0.004, 0.25 + size * 0.9);
    noise(a, t, 0.1, "highpass", 2500, 0.7, 0.25 + (1 - size) * 0.25, 0.001, 0.05);
  }

  var RECIPES = {
    cannonDeep: function (a, t) { cannon(a, t, 1); },
    cannonSharp: function (a, t) { cannon(a, t, 0); },
    cannonMid: function (a, t) { cannon(a, t, 0.5); },
    broadside: function (a, t) {
      // Five guns in quick succession, through a quieter bus so the rolling
      // broadside doesn't drown out every other battery.
      var bus = a.ctx.createGain(), out = a.out;
      bus.gain.setValueAtTime(0.55, t); bus.connect(out);
      a.out = bus;
      try { for (var i = 0; i < 5; i++) cannon(a, t + i * 0.07 + Math.random() * 0.03, 0.85); }
      finally { a.out = out; }
    },
    musket: function (a, t) {
      noise(a, t, 0.15, "highpass", 1200 + Math.random() * 500, 0.8, 0.6, 0.001, 0.07);
      noise(a, t, 0.3, "bandpass", 500, 1, 0.15, 0.002, 0.15);
    },
    hit: function (a, t) {
      tone(a, t, "triangle", 160, 60, 0.35, 0.002, 0.12);
      noise(a, t, 0.15, "bandpass", 900, 2, 0.2, 0.001, 0.08);
    },
    splash: function (a, t) {
      var f = noise(a, t, 0.7, "bandpass", 1400, 1.2, 0.35, 0.02, 0.45);
      f.frequency.exponentialRampToValueAtTime(350, t + 0.5);
    },
    splashBig: function (a, t) {
      var f = noise(a, t + 0.15, 1.6, "lowpass", 2200, 0.8, 0.6, 0.06, 1.2);
      f.frequency.exponentialRampToValueAtTime(250, t + 1.4);
    },
    creak: function (a, t) {
      // Creaking timber: a rasping sawtooth that bends in pitch, through a
      // narrow filter, pulsed by a slow tremolo.
      var o = a.ctx.createOscillator();
      o.type = "sawtooth";
      var base = 70 + Math.random() * 40;
      o.frequency.setValueAtTime(base, t);
      o.frequency.linearRampToValueAtTime(base * 1.6, t + 0.35);
      o.frequency.linearRampToValueAtTime(base * 1.1, t + 0.8);
      var f = a.ctx.createBiquadFilter();
      f.type = "bandpass"; f.frequency.setValueAtTime(700, t); f.Q.setValueAtTime(6, t);
      var g = a.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.55, t + 0.1);
      g.gain.linearRampToValueAtTime(0.25, t + 0.4);
      g.gain.linearRampToValueAtTime(0.48, t + 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(f); f.connect(g); g.connect(a.out);
      o.start(t); o.stop(t + 0.95);
    },
    bell: function (a, t) {
      // Ship's bell, struck twice: inharmonic partials with long decays.
      var partials = [[0.5, 0.25, 2.6], [1, 0.4, 2.2], [1.19, 0.12, 1.4], [1.56, 0.1, 1.1], [2, 0.12, 1.0], [2.74, 0.06, 0.6], [3.76, 0.04, 0.4]];
      [0, 0.45].forEach(function (off) {
        partials.forEach(function (p) {
          tone(a, t + off, "sine", 620 * p[0], 620 * p[0], p[1] * 0.7, 0.003, p[2]);
        });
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
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
      g.gain.setValueAtTime(0.12, t + 0.7);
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

  // ---- Engine ----

  function createAudio(opts) {
    opts = opts || {};
    var storage = opts.storage !== undefined ? opts.storage : defaultStorage();
    var settings = loadSettings(storage);
    var a = {
      ctx: null, out: null, master: null, noiseBuffer: null,
      settings: settings, storage: storage, lastPlayed: {},
      AudioCtor: opts.AudioContext || (typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext)) || null
    };
    return a;
  }

  // Browsers only allow sound after a user gesture: call this from one.
  function unlock(a) {
    if (!a.AudioCtor) return false;
    try {
      if (!a.ctx) {
        a.ctx = new a.AudioCtor();
        a.master = a.ctx.createGain();
        var comp = a.ctx.createDynamicsCompressor();
        a.master.connect(comp); comp.connect(a.ctx.destination);
        a.out = a.master;
        var len = Math.floor(a.ctx.sampleRate * 1.5);
        a.noiseBuffer = a.ctx.createBuffer(1, len, a.ctx.sampleRate);
        var data = a.noiseBuffer.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        applyVolume(a);
      }
      if (a.ctx.state === "suspended" && a.ctx.resume) a.ctx.resume();
      return true;
    } catch (err) { a.AudioCtor = null; return false; }
  }

  function applyVolume(a) {
    if (!a.master) return;
    var v = a.settings.muted ? 0 : a.settings.volume;
    a.master.gain.setValueAtTime(v * v, a.ctx.currentTime); // squared: feels more even
  }

  function play(a, name) {
    var recipe = RECIPES[name];
    if (!recipe || !a.ctx || a.settings.muted || a.settings.volume <= 0) return false;
    if (a.ctx.state === "suspended") return false;
    var now = a.ctx.currentTime;
    var gap = MIN_GAP[name] || 0.05;
    if (a.lastPlayed[name] !== undefined && now - a.lastPlayed[name] < gap) return false;
    a.lastPlayed[name] = now;
    try { recipe(a, now + 0.01); } catch (err) { return false; }
    return true;
  }

  function handleEvents(a, events) {
    for (var i = 0; i < events.length; i++) {
      var names = soundsForEvent(events[i]);
      for (var j = 0; j < names.length; j++) play(a, names[j]);
    }
  }

  function setVolume(a, v) { a.settings.volume = clampVolume(v); applyVolume(a); saveSettings(a.storage, a.settings); }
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
    RECIPES: RECIPES, FIRE_SOUNDS: FIRE_SOUNDS, STORAGE_KEY: STORAGE_KEY,
    soundsForEvent: soundsForEvent, clampVolume: clampVolume,
    loadSettings: loadSettings, saveSettings: saveSettings,
    init: function (opts) { engine = createAudio(opts); changed(); return engine; },
    unlock: function () { return unlock(engine); },
    play: function (name) { return play(engine, name); },
    handleEvents: function (events) { handleEvents(engine, events); },
    setVolume: function (v) { setVolume(engine, v); changed(); },
    getVolume: function () { return engine.settings.volume; },
    setMuted: function (m) { setMuted(engine, m); changed(); },
    isMuted: function () { return engine.settings.muted; },
    toggleMute: function () { api.setMuted(!engine.settings.muted); return engine.settings.muted; },
    onChange: function (fn) { listeners.push(fn); },
    bindControls: bindControls
  };
  if (typeof window !== "undefined") { window.EE = window.EE || {}; window.EE.audio = api; }
  if (typeof module !== "undefined") module.exports = api;
})();
