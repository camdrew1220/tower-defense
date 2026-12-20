// tutorial.js: the first-time tips on The Nile. Pure rules (which tip shows
// and when it is done) plus a small saved flag, so Node can test it; ui.js
// draws the parchment tip and points it at the element named by `target`.
// Saved in localStorage "ee.tutorial" as { done: bool, enabled: bool }.
(function () {
  "use strict";
  var isNode = typeof module !== "undefined";
  var gameApi = isNode ? require("./game.js") : window.EE.game;
  var towersApi = isNode ? require("./towers.js") : window.EE.towers;

  var KEY = "ee.tutorial";
  var BATTLE = "nile";

  function signalReady(state) {
    return typeof gameApi.signalStatus === "function" && gameApi.signalStatus(state).ready;
  }
  function signalUsed(state) { return state.signal && (state.signal.active > 0 || state.signal.recharge > 0); }
  function cheapestUpgrade(state) {
    var best = null;
    if (typeof towersApi.upgradeCost !== "function") return null;
    state.towers.forEach(function (t) {
      var c = towersApi.upgradeCost(t);
      if (c !== null && c !== undefined && (best === null || c < best)) best = c;
    });
    return best;
  }

  // Each tip: shows once `ready` is true, and is finished once `done` is true
  // (a tip that is already done when its turn comes is skipped silently).
  // `target` is a CSS selector for what the tip points at.
  var STEPS = [
    {
      id: "shop", target: "#shop .shop-item", place: "left",
      text: "Prize money buys shore batteries. Pick the Royal Marines from the shop (or press 1).",
      ready: function () { return true; },
      done: function (s, v) { return !!v.buildType || s.towers.length > 0; }
    },
    {
      id: "build", target: "#canvas-wrap", place: "center",
      text: "Click a marked tile beside the channel to build. Batteries fire at ships in their range ring.",
      ready: function () { return true; },
      done: function (s) { return s.towers.length > 0; }
    },
    {
      id: "start", target: "#btn-start-wave", place: "below",
      text: "Ready? Start the first wave. Each ship that slips past the line costs a life.",
      ready: function (s) { return s.phase === "build"; },
      done: function (s) { return s.waveIndex >= 0; }
    },
    {
      id: "upgrade", target: "#battery-panel .panel-actions button, #canvas-wrap", place: "left",
      text: "You can afford an upgrade. Click one of your batteries, then press Upgrade to make it stronger.",
      ready: function (s) {
        var c = cheapestUpgrade(s);
        return s.waveIndex >= 0 && c !== null && s.money >= c;
      },
      done: function (s) { return s.towers.some(function (t) { return (t.level || 1) >= 2; }); }
    },
    {
      id: "signal", target: "#btn-signal", place: "below",
      text: "Raise the signal! \u201cEngland Expects\u201d makes every battery fire 50% faster for 10 seconds (key S).",
      ready: function (s) { return s.phase === "wave" && s.waveIndex >= 1 && signalReady(s); },
      done: function (s) { return signalUsed(s); }
    }
  ];

  function defaultStorage() {
    try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { return null; }
  }

  function load(storage) {
    var st = { done: false, enabled: true };
    try {
      var raw = storage && storage.getItem(KEY);
      var p = raw ? JSON.parse(raw) : null;
      if (p && typeof p === "object") { st.done = !!p.done; st.enabled = p.enabled !== false; }
    } catch (e) { /* unreadable: show the tips */ }
    return st;
  }

  // A tutorial for one battle. storage defaults to localStorage.
  function create(battleId, storage) {
    if (storage === undefined) storage = defaultStorage();
    var saved = load(storage);
    return {
      storage: storage, saved: saved, battleId: battleId,
      active: battleId === BATTLE && saved.enabled && !saved.done,
      index: 0
    };
  }

  function persist(tut) {
    try { if (tut.storage) tut.storage.setItem(KEY, JSON.stringify(tut.saved)); } catch (e) { /* private mode */ }
  }

  function finish(tut) {
    tut.active = false;
    tut.saved.done = true;
    persist(tut);
  }

  // The tip to show now, or null. Moves past tips that are finished.
  function current(tut, state, view) {
    if (!tut || !tut.active) return null;
    view = view || {};
    while (tut.index < STEPS.length && STEPS[tut.index].done(state, view)) tut.index++;
    if (tut.index >= STEPS.length) { finish(tut); return null; }
    if (state.phase === "won" || state.phase === "lost") return null;
    var step = STEPS[tut.index];
    return step.ready(state, view) ? { id: step.id, text: step.text, target: step.target, place: step.place,
      number: tut.index + 1, total: STEPS.length } : null;
  }

  function skip(tut) { if (tut) finish(tut); }

  // Settings: "Show tutorial tips". Turning it on again replays them.
  function isEnabled(storage) {
    if (storage === undefined) storage = defaultStorage();
    var s = load(storage);
    return s.enabled && !s.done;
  }
  function setEnabled(on, storage) {
    if (storage === undefined) storage = defaultStorage();
    var tut = { storage: storage, saved: { enabled: !!on, done: !on } };
    persist(tut);
  }

  var api = {
    KEY: KEY, BATTLE: BATTLE, STEPS: STEPS,
    create: create, current: current, skip: skip, isEnabled: isEnabled, setEnabled: setEnabled
  };
  if (isNode) module.exports = api;
  else window.EE.tutorial = api;
})();
