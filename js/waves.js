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

  // 15 waves per battle. The last wave of each brings the enemy flagship.
  var WAVE_LISTS = {
    nile: [
      [g("gunboat", 6, 2.0)],
      [g("gunboat", 9, 1.5)],
      [g("cutter", 6, 1.2), g("gunboat", 4, 2.0, 5)],
      [flotilla(2, 5, 0, 5), g("gunboat", 5, 1.6, 6)],
      [g("gunboat", 6, 1.4), g("raider", 3, 3.0, 3)],
      [g("liner", 1, 1), g("gunboat", 6, 1.3, 3), g("cutter", 4, 1.0, 9)],
      [g("cutter", 12, 0.8), flotilla(2, 5, 4, 5)],
      [g("liner", 2, 5.0), flotilla(3, 6, 2, 4)],
      [g("raider", 5, 2.2), g("gunboat", 8, 1.2, 2)],
      [g("liner", 3, 4.0), g("cutter", 8, 0.8, 6), g("raider", 2, 3.0, 8)],
      [g("gunboat", 14, 0.9), flotilla(3, 6, 5, 4)],
      [g("raider", 6, 1.8), g("liner", 3, 3.5, 4), g("cutter", 6, 0.8, 10)],
      [g("cutter", 14, 0.7), g("raider", 4, 2.0, 4), g("gunboat", 10, 1.0, 6)],
      [g("liner", 5, 3.0), flotilla(4, 6, 3, 4), g("gunboat", 10, 1.0, 10)],
      [g("gunboat", 8, 1.2), g("cutter", 6, 0.8, 4), g("flagship", 1, 1, 10), g("liner", 2, 4.0, 13), g("raider", 3, 2.0, 16)]
    ],
    copenhagen: [
      [g("gunboat", 8, 1.6)],
      [g("cutter", 8, 1.0), g("gunboat", 4, 1.6, 6)],
      [flotilla(3, 5, 0, 4), g("gunboat", 6, 1.4, 4)],
      [g("raider", 4, 2.5), g("gunboat", 8, 1.2, 2)],
      [g("liner", 2, 4.0), g("cutter", 8, 0.8, 4)],
      [g("gunboat", 12, 0.9), g("raider", 4, 2.0, 6)],
      [flotilla(4, 6, 0, 3.5), g("liner", 2, 4.0, 5)],
      [g("cutter", 16, 0.6), g("raider", 5, 1.8, 5)],
      [g("liner", 4, 3.0), g("gunboat", 10, 1.0, 4)],
      [g("raider", 8, 1.5), flotilla(3, 6, 4, 4)],
      [g("liner", 5, 2.5), g("cutter", 12, 0.6, 6)],
      [g("gunboat", 18, 0.7), g("raider", 6, 1.5, 4), flotilla(2, 6, 10, 4)],
      [g("liner", 6, 2.2), g("raider", 6, 1.6, 6), g("cutter", 10, 0.6, 10)],
      [flotilla(6, 6, 0, 3), g("liner", 5, 2.5, 6), g("gunboat", 12, 0.8, 10)],
      [g("liner", 3, 3.0), g("raider", 6, 1.5, 4), g("flagship", 1, 1, 12), g("cutter", 10, 0.6, 14), g("gunboat", 10, 0.9, 18)]
    ],
    trafalgar: [
      [g("gunboat", 10, 1.3), g("cutter", 4, 1.0, 6)],
      [g("cutter", 12, 0.8), flotilla(2, 6, 5, 4)],
      [g("liner", 2, 4.0), g("gunboat", 10, 1.1, 3)],
      [g("raider", 6, 2.0), flotilla(3, 6, 3, 4)],
      [g("liner", 3, 3.5), g("cutter", 12, 0.7, 5)],
      [g("gunboat", 18, 0.7), g("raider", 6, 1.6, 4)],
      [flotilla(5, 6, 0, 3), g("liner", 4, 3.0, 4)],
      [g("raider", 10, 1.3), g("cutter", 12, 0.6, 6)],
      [g("liner", 6, 2.5), g("gunboat", 14, 0.8, 4)],
      [g("cutter", 20, 0.5), flotilla(4, 6, 4, 3), g("raider", 6, 1.5, 8)],
      [g("liner", 8, 2.2), g("raider", 8, 1.4, 6)],
      [g("gunboat", 24, 0.6), g("liner", 5, 2.5, 4), flotilla(4, 6, 10, 3)],
      [g("raider", 12, 1.1), g("liner", 6, 2.2, 5), g("cutter", 16, 0.5, 10)],
      [g("liner", 10, 1.8), flotilla(6, 6, 2, 3), g("gunboat", 16, 0.7, 12)],
      [g("liner", 4, 2.5), g("raider", 8, 1.3, 4), g("flagship", 1, 1, 10), g("cutter", 14, 0.5, 12), g("liner", 4, 2.5, 18), g("raider", 6, 1.3, 22)]
    ]
  };

  // Ships toughen as a battle goes on: health is multiplied by
  // base * (1 + growth * waveIndex). Later battles start tougher and grow faster.
  var SCALING = {
    nile: { base: 1.0, growth: 0.16 },
    copenhagen: { base: 1.05, growth: 0.17 },
    trafalgar: { base: 1.25, growth: 0.29 }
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
