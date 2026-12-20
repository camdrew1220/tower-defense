// main.js: boots the game and runs the loop. Loaded last.
(function () {
  "use strict";
  var EE = window.EE;
  var STEP = 1 / 60;       // fixed logic step in seconds
  var MAX_FRAME = 0.25;    // never simulate more than this per frame

  var app = {
    state: null, renderer: null, ui: null,
    paused: false, speed: 1, battleId: "nile",
    startWave: function () { if (!app.paused) EE.game.startNextWave(app.state); },
    togglePause: function () {
      if (app.state.phase === "won" || app.state.phase === "lost") return;
      app.paused = !app.paused;
    },
    restart: function () {
      app.state = EE.game.createGame(app.battleId);
      app.paused = false;
      EE.ui.reset(app.ui);
    }
  };

  function boot() {
    app.state = EE.game.createGame(app.battleId);
    app.renderer = EE.render.createRenderer(document.getElementById("game"), app.state.map);
    app.ui = EE.ui.createUI(app);
    window.EE.app = app;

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
      EE.render.handleEvents(app.renderer, app.state.events, app.state);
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
