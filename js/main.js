// main.js: boots the game and runs the loop. Loaded last.
(function () {
  "use strict";
  var EE = window.EE;
  var STEP = 1 / 60;       // fixed logic step in seconds
  var MAX_FRAME = 0.25;    // never simulate more than this per frame

  // Battery types the campaign has unlocked (HMS Victory after The Nile).
  function newGame(battleId) {
    var unlocked = EE.save && EE.save.isVictoryUnlocked() ? ["victory"] : [];
    return EE.game.createGame(battleId, { unlocked: unlocked });
  }

  var app = {
    state: null, renderer: null, ui: null,
    paused: false, speed: 1, battleId: "nile",
    startWave: function () { if (!app.paused) EE.game.startNextWave(app.state); },
    togglePause: function () {
      if (app.state.phase === "won" || app.state.phase === "lost") return;
      app.paused = !app.paused;
    },
    restart: function () {
      app.state = newGame(app.battleId);
      app.paused = false;
      app.resultSaved = false;
      EE.ui.reset(app.ui);
    },
    // Starts a battle by id if the campaign has unlocked it. A new map
    // needs a new renderer, because the coastline is drawn once per map.
    startBattle: function (battleId) {
      if (!EE.map.BATTLES[battleId] || !EE.save.isUnlocked(battleId)) return false;
      app.battleId = battleId;
      app.renderer = EE.render.createRenderer(document.getElementById("game"), EE.map.createMap(battleId));
      app.restart();
      return true;
    },
    resultSaved: false
  };

  // Saves the battle's result once, when it ends. recordResult keeps the
  // best, so a second call from the interface does no harm.
  function saveResult(events) {
    if (app.resultSaved) return;
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.type === "victory" || e.type === "defeat") {
        app.resultSaved = true;
        EE.save.recordResult(app.battleId, app.state.lives, e.type === "victory");
        return;
      }
    }
  }

  function boot() {
    app.state = newGame(app.battleId);
    app.renderer = EE.render.createRenderer(document.getElementById("game"), app.state.map);
    app.ui = EE.ui.createUI(app);
    window.EE.app = app;
    if (EE.audio) EE.audio.bindControls(null, null); // gesture unlock + M key; settings UI calls the api

    var last = performance.now(), acc = 0, clock = 0;
    function frame(now) {
      var dt = Math.min(MAX_FRAME, (now - last) / 1000);
      last = now;
      clock += dt;
      var visualDt = app.paused ? 0 : dt * app.speed;
      if (!app.paused) {
        acc += dt * app.speed;
        while (acc >= STEP) { EE.game.update(app.state, STEP); acc -= STEP; }
      }
      saveResult(app.state.events);
      EE.render.handleEvents(app.renderer, app.state.events, app.state);
      if (EE.audio) EE.audio.handleEvents(app.state.events);
      app.state.events.length = 0;
      EE.render.draw(app.renderer, app.state, app.ui.view, visualDt, clock);
      EE.ui.update(app.ui);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
