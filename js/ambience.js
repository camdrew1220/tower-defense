// ambience.js: the sound of the sea around each battle, made with Web Audio.
// Steady beds (the swell washing in, wind) plus occasional sounds (a lapping
// wave, creaking timber, distant gulls) that differ per battle: night insects
// as the Nile grows dark, a muffled foghorn-like hush in the Copenhagen mist
// that fades as the mist thins, and a stronger gusting wind at Trafalgar.
// audio.js calls create(engine), setScene(amb, id) and update(amb, dt, info)
// with info.progress (0 at the first wave .. 1 at the last).
(function () {
  "use strict";

  // Levels are 0..1 multipliers; [min, max] are seconds between sounds.
  var PROFILES = {
    menu:       { sea: 0.75, seaTone: 650, swell: 0.11, lap: 0.35, wind: 0.22, windTone: 520, gust: 0.25, gulls: [6, 13], creak: [8, 16], horn: null, insects: 0, hush: 0 },
    nile:       { sea: 0.6, seaTone: 600, swell: 0.1, lap: 0.3, wind: 0.18, windTone: 600, gust: 0.2, gulls: [7, 15], creak: [8, 16], horn: null, insects: 1, hush: 0 },
    copenhagen: { sea: 0.5, seaTone: 420, swell: 0.08, lap: 0.25, wind: 0.14, windTone: 320, gust: 0.15, gulls: [16, 30], creak: [9, 18], horn: [16, 28], insects: 0, hush: 0.6 },
    trafalgar:  { sea: 0.95, seaTone: 750, swell: 0.14, lap: 0.45, wind: 0.5, windTone: 700, gust: 0.6, gulls: [8, 16], creak: [5, 10], horn: null, insects: 0, hush: 0 }
  };

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp01(v) { return Math.max(0, Math.min(1, v)); }

  function create(eng) {
    return { eng: eng, ctx: eng.ctx, out: eng.bus.ambience, id: null, p: null, bed: null, timers: {}, progress: 0, old: [] };
  }

  function noiseSource(amb, t) {
    var src = amb.ctx.createBufferSource();
    src.buffer = amb.eng.noiseBuffer;
    src.loop = true;
    src.start(t, Math.random());
    return src;
  }

  // A slow sine LFO added onto a parameter: value = base + depth * sin.
  function lfo(amb, param, rate, depth, t) {
    var o = amb.ctx.createOscillator(), g = amb.ctx.createGain();
    o.frequency.setValueAtTime(rate, t);
    g.gain.setValueAtTime(depth, t);
    o.connect(g); g.connect(param);
    o.start(t);
    return o;
  }

  // The steady beds for a scene, faded in over two seconds.
  function buildBed(amb, p) {
    var ctx = amb.ctx, t = ctx.currentTime, srcs = [];
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(1, t + 2);
    gain.connect(amb.out);

    // The swell: deep washing noise rising and falling.
    var sea = noiseSource(amb, t), seaF = ctx.createBiquadFilter(), seaG = ctx.createGain();
    seaF.type = "lowpass"; seaF.frequency.setValueAtTime(p.seaTone, t); seaF.Q.setValueAtTime(0.5, t);
    seaG.gain.setValueAtTime(0.16 * p.sea, t);
    sea.connect(seaF); seaF.connect(seaG); seaG.connect(gain);
    srcs.push(sea, lfo(amb, seaG.gain, p.swell, 0.1 * p.sea, t), lfo(amb, seaF.frequency, p.swell, p.seaTone * 0.35, t));

    // Foam hiss on the shore, on a slightly different rhythm.
    var hiss = noiseSource(amb, t), hissF = ctx.createBiquadFilter(), hissG = ctx.createGain();
    hissF.type = "bandpass"; hissF.frequency.setValueAtTime(2200, t); hissF.Q.setValueAtTime(0.6, t);
    hissG.gain.setValueAtTime(0.025 * p.sea, t);
    hiss.connect(hissF); hissF.connect(hissG); hissG.connect(gain);
    srcs.push(hiss, lfo(amb, hissG.gain, p.swell * 1.7, 0.02 * p.sea, t));

    // Wind: band-passed noise whose pitch and strength wander in gusts.
    var wind = noiseSource(amb, t), windF = ctx.createBiquadFilter(), windG = ctx.createGain();
    windF.type = "bandpass"; windF.frequency.setValueAtTime(p.windTone, t); windF.Q.setValueAtTime(1.4, t);
    windG.gain.setValueAtTime(0.07 * p.wind, t);
    wind.connect(windF); windF.connect(windG); windG.connect(gain);
    srcs.push(wind, lfo(amb, windF.frequency, 0.07, p.windTone * 0.4, t), lfo(amb, windG.gain, 0.045, 0.06 * p.wind * p.gust + 0.01, t));

    // Copenhagen's mist: a low, soft drone of distant sea and muffled air.
    var hushG = null;
    if (p.hush) {
      var hush = noiseSource(amb, t), hushF = ctx.createBiquadFilter();
      hushG = ctx.createGain();
      hushF.type = "lowpass"; hushF.frequency.setValueAtTime(180, t); hushF.Q.setValueAtTime(0.4, t);
      hushG.gain.setValueAtTime(0.12 * p.hush, t);
      hush.connect(hushF); hushF.connect(hushG); hushG.connect(gain);
      srcs.push(hush, lfo(amb, hushG.gain, 0.05, 0.04 * p.hush, t));
    }
    return { gain: gain, srcs: srcs, hushG: hushG };
  }

  function fadeOut(amb, bed) {
    var t = amb.ctx.currentTime;
    bed.gain.gain.cancelScheduledValues(t);
    bed.gain.gain.setValueAtTime(bed.gain.gain.value, t);
    bed.gain.gain.linearRampToValueAtTime(0, t + 1.5);
    bed.srcs.forEach(function (s) { try { s.stop(t + 1.6); } catch (err) {} });
    bed.endAt = t + 1.8;
    amb.old.push(bed);
  }

  function setScene(amb, id) {
    var p = PROFILES[id] || PROFILES.menu;
    if (amb.id === id) return;
    amb.id = id; amb.p = p;
    if (amb.bed) fadeOut(amb, amb.bed);
    amb.bed = buildBed(amb, p);
    amb.timers = { gull: rand(2, p.gulls[1]), creak: rand(3, p.creak[1]), lap: rand(1, 4), horn: p.horn ? rand(4, 10) : Infinity, insect: 1 };
  }

  // ---- Occasional sounds, each through its own panner ----

  function voice(amb, pan, level) {
    var ctx = amb.ctx, g = ctx.createGain(), t = ctx.currentTime;
    g.gain.setValueAtTime(level, t);
    if (ctx.createStereoPanner) {
      var sp = ctx.createStereoPanner();
      sp.pan.setValueAtTime(pan, t);
      g.connect(sp); sp.connect(amb.out);
      setTimeout(function () { try { g.disconnect(); sp.disconnect(); } catch (err) {} }, 6000);
    } else {
      g.connect(amb.out);
      setTimeout(function () { try { g.disconnect(); } catch (err) {} }, 6000);
    }
    return g;
  }

  // A distant gull: a falling, slightly rough cry, two or three times.
  function gull(amb, level) {
    var ctx = amb.ctx, out = voice(amb, rand(-0.8, 0.8), level), t = ctx.currentTime + 0.05;
    var cries = 2 + Math.floor(Math.random() * 2), base = rand(1300, 1800);
    for (var i = 0; i < cries; i++) {
      var at = t + i * rand(0.22, 0.32), o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(base * 1.15, at);
      o.frequency.linearRampToValueAtTime(base, at + 0.05);
      o.frequency.exponentialRampToValueAtTime(base * 0.62, at + 0.2);
      f.type = "bandpass"; f.frequency.setValueAtTime(base * 1.3, at); f.Q.setValueAtTime(3, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.05, at + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      o.connect(f); f.connect(g); g.connect(out);
      o.start(at); o.stop(at + 0.25);
    }
  }

  // Timber creaking on a moored ship or a jetty.
  function creak(amb, level) {
    var ctx = amb.ctx, out = voice(amb, rand(-0.6, 0.6), level), t = ctx.currentTime + 0.05;
    var o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), base = rand(55, 85), d = rand(0.6, 1.2);
    o.type = "sawtooth";
    o.frequency.setValueAtTime(base, t);
    o.frequency.linearRampToValueAtTime(base * rand(1.3, 1.7), t + d * 0.6);
    o.frequency.linearRampToValueAtTime(base * 1.1, t + d);
    f.type = "bandpass"; f.frequency.setValueAtTime(rand(500, 900), t); f.Q.setValueAtTime(7, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.15);
    g.gain.linearRampToValueAtTime(0.06, t + d * 0.5);
    g.gain.linearRampToValueAtTime(0.1, t + d * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(f); f.connect(g); g.connect(out);
    o.start(t); o.stop(t + d + 0.05);
  }

  // One wave washing up and drawing back over shingle.
  function lap(amb, level) {
    var ctx = amb.ctx, out = voice(amb, rand(-0.7, 0.7), level), t = ctx.currentTime + 0.05, d = rand(1.4, 2.4);
    var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = amb.eng.noiseBuffer; src.loop = true;
    f.type = "bandpass"; f.Q.setValueAtTime(0.8, t);
    f.frequency.setValueAtTime(400, t);
    f.frequency.linearRampToValueAtTime(1600, t + d * 0.35);
    f.frequency.exponentialRampToValueAtTime(700, t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + d * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(f); f.connect(g); g.connect(out);
    src.start(t, Math.random()); src.stop(t + d + 0.05);
  }

  // A far-off foghorn-like moan, soft and low, swallowed by the mist.
  function horn(amb, level) {
    var ctx = amb.ctx, out = voice(amb, rand(-0.5, 0.5), level), t = ctx.currentTime + 0.05, d = rand(2.2, 3.2);
    var f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = "lowpass"; f.frequency.setValueAtTime(260, t); f.Q.setValueAtTime(0.7, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.8);
    g.gain.setValueAtTime(0.09, t + d - 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    f.connect(g); g.connect(out);
    [1, 1.005, 1.5].forEach(function (k, i) {
      var o = ctx.createOscillator();
      o.type = i === 2 ? "sine" : "sawtooth";
      o.frequency.setValueAtTime(73 * k, t);
      o.frequency.linearRampToValueAtTime(70 * k, t + d);
      o.connect(f); o.start(t); o.stop(t + d + 0.05);
    });
  }

  // Night insects by the Nile: quick high chirps in threes.
  function chirp(amb, level) {
    var ctx = amb.ctx, out = voice(amb, rand(-0.9, 0.9), level), t = ctx.currentTime + 0.05;
    var f = rand(4200, 5200), n = 3 + Math.floor(Math.random() * 2);
    for (var i = 0; i < n; i++) {
      var at = t + i * 0.055, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(f, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.03, at + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
      o.connect(g); g.connect(out);
      o.start(at); o.stop(at + 0.04);
    }
  }

  // How dark the Nile is: dusk from about a third of the way, night by the end.
  function nightLevel(progress) { return clamp01((progress - 0.3) / 0.55); }
  // How thick the Copenhagen mist is: thick at first, thinning as waves go on.
  function mistLevel(progress) { return clamp01(1 - progress * 0.8); }

  function update(amb, dt, info) {
    if (!amb.p) return;
    info = info || {};
    var p = amb.p, ctx = amb.ctx, now = ctx.currentTime;
    var progress = clamp01(info.progress || 0);
    amb.progress = progress;
    dt = Math.min(0.25, Math.max(0, dt || 0));
    var night = p.insects ? nightLevel(progress) : 0;
    var mist = p.hush ? mistLevel(progress) : 0;

    if (amb.bed && amb.bed.hushG) {
      amb.bed.hushG.gain.setTargetAtTime(0.12 * p.hush * (0.35 + 0.65 * mist), now, 2);
    }

    var tm = amb.timers;
    function due(key, range, fn) {
      tm[key] -= dt;
      if (tm[key] <= 0) { fn(); tm[key] = rand(range[0], range[1]); }
    }
    due("lap", [2.5 / (p.lap + 0.2), 6 / (p.lap + 0.2)], function () { lap(amb, 0.6 + p.lap); });
    due("creak", p.creak, function () { creak(amb, 0.7); });
    // Gulls go quiet at night.
    due("gull", p.gulls, function () { if (Math.random() > night * 0.9) gull(amb, 0.8); });
    if (p.horn) due("horn", [p.horn[0] / Math.max(0.3, mist), p.horn[1] / Math.max(0.3, mist)], function () { horn(amb, 0.5 + 0.5 * mist); });
    if (night > 0.05) due("insect", [0.25 / night, 1.2 / night], function () { chirp(amb, 0.3 + 0.7 * night); });

    for (var i = amb.old.length - 1; i >= 0; i--) {
      if (now > amb.old[i].endAt) { try { amb.old[i].gain.disconnect(); } catch (err) {} amb.old.splice(i, 1); }
    }
  }

  var api = {
    PROFILES: PROFILES, create: create, setScene: setScene, update: update,
    nightLevel: nightLevel, mistLevel: mistLevel,
    SOUNDS: { gull: gull, creak: creak, lap: lap, horn: horn, chirp: chirp }
  };
  if (typeof window !== "undefined") { window.EE = window.EE || {}; window.EE.ambience = api; }
  if (typeof module !== "undefined") module.exports = api;
})();
