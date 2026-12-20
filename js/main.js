// main.js: boots the game, switches screens and runs the loop. Loaded last.
(function () {
  "use strict";
  var EE = window.EE;
  var STEP = 1 / 60;       // fixed logic step in seconds
  var MAX_FRAME = 0.25;    // never simulate more than this per frame
  var SPEEDS = [1, 2];

  var app = {
    state: null, renderer: null, ui: null,
    screen: "title", settingsOpen: false,
    paused: false, speed: 1, battleId: "nile", sandbox: false,
    resultSaved: false, lastResult: null,

    showScreen: function (name) { EE.screens.show(app, name); },

    startWave: function () {
      if (app.paused || app.screen !== "game" || app.sandbox) return;
      EE.game.startNextWave(app.state);
    },
    setPaused: function (p) {
      var ended = app.state.phase === "won" || app.state.phase === "lost";
      app.paused = !!p && !ended;
      EE.screens.renderOverlay(app);
    },
    togglePause: function () { app.setPaused(!app.paused); },
    // The sandbox adds 4×; a battle offers 1× and 2×.
    speeds: function () { return app.sandbox ? EE.sandbox.SPEEDS : SPEEDS; },
    toggleSpeed: function () {
      var list = app.speeds();
      app.speed = list[(list.indexOf(app.speed) + 1) % list.length];
    },
    // Battle rules (game.js) or sandbox rules (sandbox.js) for building,
    // upgrading, selling and the signal.
    rules: function () { return app.sandbox ? EE.sandbox : EE.game; },

    restart: function () {
      app.state = app.sandbox ? EE.sandbox.createSandbox(app.battleId) : EE.game.createGame(app.battleId, EE.controls.gameOptions());
      app.paused = false;
      app.resultSaved = false;
      app.lastResult = null;
      EE.ui.reset(app.ui);
      EE.screens.renderOverlay(app);
    },
    // Starts a battle by id if the campaign has unlocked it.
    startBattle: function (battleId) {
      if (!EE.map.BATTLES[battleId] || !EE.controls.isUnlocked(battleId)) return false;
      return openMap(battleId, false);
    },
    // Sandbox on any map, locked or not: nothing in it is saved.
    startSandbox: function (battleId) {
      if (!EE.map.BATTLES[battleId] || !EE.sandbox) return false;
      return openMap(battleId, true);
    },
    quitToChart: function () {
      app.paused = false;
      app.showScreen("select");
    }
  };

  // A new map needs a new renderer, because the coastline is drawn once per map.
  function openMap(battleId, sandbox) {
    app.battleId = battleId;
    app.sandbox = sandbox;
    app.renderer = EE.render.createRenderer(document.getElementById("canvas-wrap"), EE.map.createMap(battleId), app.renderer);
    app.speed = 1;
    app.restart();
    app.showScreen("game");
    return true;
  }

  // Saves the battle's result once, when it ends, and keeps what the
  // victory or defeat card needs to show.
  function saveResult(events) {
    if (app.resultSaved || app.sandbox) return; // the sandbox saves nothing
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.type === "victory" || e.type === "defeat") {
        app.resultSaved = true;
        var won = e.type === "victory";
        var nextId = EE.controls.nextBattleId(app.battleId);
        var wasOpen = nextId ? EE.controls.isUnlocked(nextId) : true;
        var stars = EE.controls.recordResult(app.battleId, app.state.lives, won);
        app.lastResult = {
          won: won, stars: won ? stars : 0, nextId: nextId,
          newUnlock: !!nextId && !wasOpen && EE.controls.isUnlocked(nextId),
          battleName: (EE.map.BATTLES[app.battleId] || {}).name || app.battleId
        };
        app.paused = false;
        EE.screens.renderOverlay(app);
        return;
      }
    }
  }

  function boot() {
    app.state = EE.game.createGame(app.battleId, EE.controls.gameOptions());
    app.renderer = EE.render.createRenderer(document.getElementById("canvas-wrap"), app.state.map);
    app.ui = EE.ui.createUI(app);
    window.EE.app = app;
    if (EE.audio) EE.audio.bindControls(null, null); // gesture unlock and the M key
    EE.screens.createScreens(app);
    app.showScreen("title");

    // Leaving the tab mid-wave pauses the battle.
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && app.screen === "game" && app.state.phase === "wave") app.setPaused(true);
    });

    var last = performance.now(), acc = 0, clock = 0;
    function frame(now) {
      var dt = Math.min(MAX_FRAME, (now - last) / 1000);
      last = now;
      if (app.screen === "game") {
        var running = !app.paused && !app.settingsOpen;
        clock += dt;
        var visualDt = running ? dt * app.speed : 0;
        if (running) {
          acc += dt * app.speed;
          var step = app.sandbox ? EE.sandbox.update : EE.game.update;
          while (acc >= STEP) { step(app.state, STEP); acc -= STEP; }
        }
        saveResult(app.state.events);
        EE.render.handleEvents(app.renderer, app.state.events, app.state);
        if (EE.audio) EE.audio.handleEvents(app.state.events);
        app.state.events.length = 0;
        EE.render.draw(app.renderer, app.state, app.ui.view, visualDt, clock);
        EE.ui.update(app.ui);
      } else {
        acc = 0;
      }
      if (EE.audio && EE.audio.tick) EE.audio.tick(app, dt); // music and ambience follow the screen
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
