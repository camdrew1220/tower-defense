// save.js: campaign progress (best stars per battle, unlocking) kept in
// localStorage. Pure logic apart from the storage object, which tests can
// replace. Every storage call is wrapped in try/catch: private browsing or
// a full disk just means progress lasts for this visit only.
(function () {
  "use strict";
  var isNode = typeof module !== "undefined";
  var mapApi = isNode ? require("./map.js") : window.EE.map;

  var KEY = "ee.progress";
  var START_LIVES = 20;

  // 3 stars: no lives lost. 2: ten or more left. 1: won. 0: not won.
  function starsFor(livesLeft, won) {
    if (won === false || livesLeft <= 0) return 0;
    if (livesLeft >= START_LIVES) return 3;
    if (livesLeft >= 10) return 2;
    return 1;
  }

  function defaultStorage() {
    try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { return null; }
  }

  // A store keeps progress in memory and mirrors it to storage when it can.
  function createStore(storage) {
    var progress = { battles: {} };
    try {
      var raw = storage && storage.getItem(KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed.battles === "object" && parsed.battles) progress = parsed;
    } catch (e) { /* unreadable save: start fresh */ }

    function persist() {
      try { if (storage) storage.setItem(KEY, JSON.stringify(progress)); } catch (e) { /* ignore */ }
    }

    function getStars(battleId) {
      var b = progress.battles[battleId];
      var s = b ? Number(b.stars) : 0;
      return s >= 0 && s <= 3 ? Math.floor(s) : 0;
    }

    function isWon(battleId) { return getStars(battleId) > 0; }

    function isUnlocked(battleId) {
      var def = mapApi.BATTLES[battleId];
      if (!def) return false;
      return !def.unlockedBy || isWon(def.unlockedBy);
    }

    // Records a finished battle, keeping the best result. Returns the stars
    // this attempt earned (0 for a defeat).
    function recordResult(battleId, livesLeft, won) {
      var stars = starsFor(livesLeft, won);
      var b = progress.battles[battleId] || { stars: 0, bestLives: 0, plays: 0 };
      b.plays = (b.plays || 0) + 1;
      if (stars > (b.stars || 0)) b.stars = stars;
      if (won !== false && livesLeft > (b.bestLives || 0)) b.bestLives = livesLeft;
      progress.battles[battleId] = b;
      persist();
      return stars;
    }

    // HMS Victory joins the fleet once The Nile is won.
    function isVictoryUnlocked() { return isWon("nile"); }

    function totalStars() {
      return mapApi.BATTLE_ORDER.reduce(function (n, id) { return n + getStars(id); }, 0);
    }

    function reset() {
      progress = { battles: {} };
      try { if (storage) storage.removeItem(KEY); } catch (e) { /* ignore */ }
    }

    return {
      getStars: getStars, isWon: isWon, isUnlocked: isUnlocked, recordResult: recordResult,
      isVictoryUnlocked: isVictoryUnlocked, totalStars: totalStars, reset: reset,
      getProgress: function () { return JSON.parse(JSON.stringify(progress)); }
    };
  }

  // The default store uses the browser's localStorage (none in Node).
  var store = createStore(defaultStorage());
  var api = { KEY: KEY, starsFor: starsFor, createStore: createStore };
  Object.keys(store).forEach(function (k) { api[k] = store[k]; });

  if (typeof window !== "undefined") (window.EE = window.EE || {}).save = api;
  if (typeof module !== "undefined") module.exports = api;
})();
