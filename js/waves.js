// waves.js: wave definitions and spawn schedules. Pure logic.
(function () {
  "use strict";

  // A wave is a list of groups. Each group spawns `count` ships of `type`,
  // `interval` seconds apart, starting `delay` seconds into the wave.
  // Phase 1 has a short starter set for The Nile; phase 2 expands to 15 waves.
  var WAVES = {
    nile: [
      { groups: [{ type: "gunboat", count: 5, interval: 2.0, delay: 0 }] },
      { groups: [{ type: "gunboat", count: 8, interval: 1.6, delay: 0 }] },
      { groups: [{ type: "gunboat", count: 12, interval: 1.2, delay: 0 }] }
    ]
  };

  var WAVE_BONUS_BASE = 20;   // bonus for clearing wave 1
  var WAVE_BONUS_STEP = 5;    // extra bonus per later wave

  // Battles without their own waves yet borrow The Nile's, so every map is playable.
  function getWaves(battleId) { return WAVES[battleId] || WAVES.nile; }

  // Flattens a wave into a time-sorted list of { time, type }.
  function buildSchedule(wave) {
    var list = [];
    wave.groups.forEach(function (g) {
      for (var i = 0; i < g.count; i++) list.push({ time: (g.delay || 0) + i * g.interval, type: g.type });
    });
    list.sort(function (a, b) { return a.time - b.time; });
    return list;
  }

  function waveBonus(waveIndex) { return WAVE_BONUS_BASE + WAVE_BONUS_STEP * waveIndex; }

  // Ship counts by type, for showing what a wave holds.
  function waveSummary(wave) {
    var counts = {};
    wave.groups.forEach(function (g) { counts[g.type] = (counts[g.type] || 0) + g.count; });
    return counts;
  }

  var api = { WAVES: WAVES, getWaves: getWaves, buildSchedule: buildSchedule, waveBonus: waveBonus, waveSummary: waveSummary };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).waves = api;
  if (typeof module !== "undefined") module.exports = api;
})();
