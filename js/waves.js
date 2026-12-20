// waves.js: wave definitions and spawn schedules. Pure logic.
(function () {
  "use strict";

  // A wave is a list of groups. Each group spawns `count` ships of `type`,
  // `interval` seconds apart, starting `delay` seconds into the wave.
  // A group with `bunch` comes in packs of that many boats, `gap` seconds
  // between packs (used for longboat flotillas).
  function g(type, count, interval, delay) {
    return { type: type, count: count, interval: interval, delay: delay || 0 };
  }
  // `packs` flotillas of `size` longboats, rowing close together.
  function flotilla(packs, size, delay, gap) {
    return { type: "longboat", count: packs * size, interval: 0.35, delay: delay || 0, bunch: size, gap: gap || 4 };
  }

  // 10 waves per battle. Early waves teach, the middle waves bring in new
  // ship types, and wave 10 brings the enemy flagship with escorts.
  var WAVE_LISTS = {
    nile: [
      [g("gunboat", 6, 2.0)],
      [g("gunboat", 6, 1.6), g("cutter", 3, 1.4, 8)],
      [flotilla(2, 5, 0, 5), g("gunboat", 5, 1.6, 6)],
      [g("gunboat", 6, 1.4), g("raider", 3, 3.0, 3)],
      [g("liner", 1, 1), g("gunboat", 6, 1.3, 3), g("cutter", 5, 1.0, 9)],
      [g("cutter", 10, 0.8), flotilla(3, 5, 4, 5)],
      [g("liner", 2, 5.0), g("raider", 4, 2.2, 3), g("gunboat", 8, 1.2, 6)],
      [g("liner", 3, 4.0), g("cutter", 8, 0.8, 6), g("raider", 3, 3.0, 8)],
      [g("gunboat", 12, 0.9), g("liner", 3, 3.5, 4), flotilla(3, 6, 8, 4)],
      [g("gunboat", 8, 1.2), g("cutter", 6, 0.8, 4), g("flagship", 1, 1, 10), g("liner", 2, 4.0, 13), g("raider", 3, 2.0, 16)]
    ],
    copenhagen: [
      [g("gunboat", 8, 1.6)],
      [g("cutter", 8, 1.0), g("gunboat", 4, 1.6, 6)],
      [flotilla(3, 5, 0, 4), g("raider", 3, 2.5, 4)],
      [g("liner", 2, 4.0), g("gunboat", 8, 1.2, 2)],
      [g("raider", 5, 2.0), g("cutter", 10, 0.8, 4)],
      [flotilla(4, 6, 0, 3.5), g("liner", 2, 4.0, 5)],
      [g("liner", 4, 3.0), g("raider", 5, 1.8, 4), g("gunboat", 10, 1.0, 6)],
      [g("cutter", 14, 0.6), g("raider", 6, 1.6, 5), flotilla(2, 6, 10, 4)],
      [g("liner", 6, 2.2), g("raider", 6, 1.6, 6), g("gunboat", 12, 0.8, 10)],
      [g("liner", 3, 3.0), g("raider", 6, 1.5, 4), g("flagship", 1, 1, 12), g("cutter", 10, 0.6, 14), g("gunboat", 10, 0.9, 18)]
    ],
    trafalgar: [
      [g("gunboat", 10, 1.3), g("cutter", 4, 1.0, 6)],
      [g("cutter", 12, 0.8), flotilla(2, 6, 5, 4)],
      [g("liner", 2, 4.0), g("raider", 4, 2.0, 3)],
      [g("gunboat", 16, 0.7), flotilla(3, 6, 3, 4)],
      [g("liner", 4, 3.0), g("raider", 6, 1.6, 4), g("cutter", 10, 0.7, 6)],
      [flotilla(5, 6, 0, 3), g("liner", 4, 3.0, 4), g("raider", 6, 1.4, 8)],
      [g("liner", 6, 2.5), g("gunboat", 16, 0.8, 4)],
      [g("raider", 10, 1.2), g("cutter", 16, 0.5, 6), g("liner", 4, 2.5, 10)],
      [g("liner", 8, 2.0), flotilla(5, 6, 2, 3), g("raider", 8, 1.3, 12)],
      [g("liner", 4, 2.5), g("raider", 8, 1.3, 4), g("flagship", 1, 1, 10), g("cutter", 14, 0.5, 12), g("liner", 4, 2.5, 18), g("raider", 6, 1.3, 22)]
    ]
  };

  // Ships toughen as a battle goes on: health is multiplied by
  // base * (1 + growth * waveIndex). Later battles start tougher and grow faster.
  var SCALING = {
    nile: { base: 0.95, growth: 0.13 },
    copenhagen: { base: 1.05, growth: 0.13 },
    trafalgar: { base: 1.25, growth: 0.30 }
  };

  var WAVES = {};
  Object.keys(WAVE_LISTS).forEach(function (id) {
    var sc = SCALING[id] || { base: 1, growth: 0 };
    WAVES[id] = WAVE_LISTS[id].map(function (groups, i) {
      return { groups: groups, hpScale: Math.round(sc.base * (1 + sc.growth * i) * 100) / 100 };
    });
  });

  var WAVE_BONUS_BASE = 20;   // bonus for clearing wave 1
  var WAVE_BONUS_STEP = 5;    // extra bonus per later wave

  // Battles without their own waves yet borrow The Nile's, so every map is playable.
  function getWaves(battleId) { return WAVES[battleId] || WAVES.nile; }

  // Flattens a wave into a time-sorted list of { time, type, hpScale }.
  function buildSchedule(wave) {
    var list = [], scale = wave.hpScale || 1;
    wave.groups.forEach(function (gr) {
      var t = gr.delay || 0;
      for (var i = 0; i < gr.count; i++) {
        if (i > 0) t += gr.bunch && i % gr.bunch === 0 ? gr.gap : gr.interval;
        list.push({ time: t, type: gr.type, hpScale: scale });
      }
    });
    list.sort(function (a, b) { return a.time - b.time; });
    return list;
  }

  function waveBonus(waveIndex) { return WAVE_BONUS_BASE + WAVE_BONUS_STEP * waveIndex; }

  // Extra prize money for sending the next wave while ships of this one
  // (waveIndex) are still sailing.
  var EARLY_BONUS_BASE = 10, EARLY_BONUS_STEP = 3;
  function earlyBonus(waveIndex) { return EARLY_BONUS_BASE + EARLY_BONUS_STEP * waveIndex; }

  // Ship counts by type, for showing what a wave holds.
  function waveSummary(wave) {
    var counts = {};
    wave.groups.forEach(function (gr) { counts[gr.type] = (counts[gr.type] || 0) + gr.count; });
    return counts;
  }

  // Next-wave preview: one entry per ship type, in the order they first
  // appear. flotillas is the number of longboat packs, if any.
  function wavePreview(wave) {
    var byType = {}, order = [];
    buildSchedule(wave).forEach(function (s) {
      if (!byType[s.type]) { byType[s.type] = { type: s.type, count: 0, flotillas: 0 }; order.push(byType[s.type]); }
      byType[s.type].count++;
    });
    wave.groups.forEach(function (gr) {
      if (gr.bunch) byType[gr.type].flotillas += Math.ceil(gr.count / gr.bunch);
    });
    return order;
  }

  function hasBoss(wave) {
    return wave.groups.some(function (gr) { return gr.type === "flagship"; });
  }

  var api = { WAVES: WAVES, SCALING: SCALING, getWaves: getWaves, buildSchedule: buildSchedule,
    waveBonus: waveBonus, earlyBonus: earlyBonus, waveSummary: waveSummary, wavePreview: wavePreview, hasBoss: hasBoss };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).waves = api;
  if (typeof module !== "undefined") module.exports = api;
})();
