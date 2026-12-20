// ui.js: the HTML interface around the canvas (HUD, shop, battery panel,
// messages) and mouse/keyboard input. Calls game.js to change state.
(function () {
  "use strict";
  var EE = window.EE;

  function $(id) { return document.getElementById(id); }

  function createUI(app) {
    var ui = {
      app: app,
      view: { buildType: null, hover: null, selectedId: null },
      els: {
        money: $("hud-money"), lives: $("hud-lives"), wave: $("hud-wave"),
        start: $("btn-start-wave"), pause: $("btn-pause"),
        shop: $("shop"), panel: $("battery-panel"), nextWave: $("next-wave"),
        hint: $("hint"), overlay: $("overlay"), overlayTitle: $("overlay-title"),
        overlayText: $("overlay-text"), overlayBtn: $("overlay-btn"), canvas: $("game")
      },
      lastHud: ""
    };
    buildShop(ui);
    bindInput(ui);
    return ui;
  }

  function buildShop(ui) {
    var types = EE.towers.TOWER_TYPES;
    Object.keys(types).forEach(function (id) {
      var t = types[id];
      var b = document.createElement("button");
      b.className = "shop-item";
      b.dataset.type = id;
      b.innerHTML = '<span class="shop-key">' + t.key + '</span>' +
        '<span class="shop-name">' + t.name + '</span>' +
        '<span class="shop-cost">£' + t.cost + '</span>';
      b.title = t.name + " (" + t.key + "): range " + t.range + ", damage " + t.damage;
      b.addEventListener("click", function () { pickBuild(ui, id); });
      ui.els.shop.appendChild(b);
    });
  }

  function pickBuild(ui, type) {
    ui.view.buildType = ui.view.buildType === type ? null : type;
    ui.view.selectedId = null;
    renderPanel(ui);
    setHint(ui, ui.view.buildType ? "Click a dotted tile beside the channel to build. Right-click or Esc to cancel." : "");
  }

  function setHint(ui, text) { ui.els.hint.textContent = text || defaultHint(ui); }

  function defaultHint(ui) {
    var s = ui.app.state;
    if (s.phase === "build" && s.waveIndex < 0) return "Build a battery, then press Start wave.";
    return "Pick a battery from the shop, or click a battery to inspect it.";
  }

  function tileFromEvent(ui, ev) {
    var rect = ui.els.canvas.getBoundingClientRect();
    var map = ui.app.state.map;
    var x = (ev.clientX - rect.left) / rect.width * map.cols;
    var y = (ev.clientY - rect.top) / rect.height * map.rows;
    var c = Math.floor(x), r = Math.floor(y);
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return null;
    return { c: c, r: r };
  }

  function bindInput(ui) {
    var cv = ui.els.canvas;
    cv.addEventListener("mousemove", function (ev) { ui.view.hover = tileFromEvent(ui, ev); });
    cv.addEventListener("mouseleave", function () { ui.view.hover = null; });
    cv.addEventListener("contextmenu", function (ev) { ev.preventDefault(); cancel(ui); });
    cv.addEventListener("click", function (ev) {
      var tile = tileFromEvent(ui, ev);
      if (!tile) return;
      var state = ui.app.state;
      if (ui.view.buildType) {
        var check = EE.game.canBuild(state, ui.view.buildType, tile.c, tile.r);
        if (check.ok) {
          EE.game.buildTower(state, ui.view.buildType, tile.c, tile.r);
          // Keep the battery picked while the player can afford another.
          if (state.money < EE.towers.TOWER_TYPES[ui.view.buildType].cost) pickBuild(ui, null);
        } else {
          setHint(ui, check.reason + ".");
        }
        return;
      }
      var t = EE.game.towerAt(state, tile.c, tile.r);
      ui.view.selectedId = t ? t.id : null;
      renderPanel(ui);
    });

    ui.els.start.addEventListener("click", function () { ui.app.startWave(); });
    ui.els.pause.addEventListener("click", function () { ui.app.togglePause(); });
    ui.els.overlayBtn.addEventListener("click", function () { ui.app.restart(); });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === " ") { ev.preventDefault(); ui.app.togglePause(); return; }
      if (ev.key === "Escape") { cancel(ui); return; }
      var types = EE.towers.TOWER_TYPES;
      Object.keys(types).forEach(function (id) { if (types[id].key === ev.key) pickBuild(ui, id); });
    });
  }

  function cancel(ui) {
    ui.view.buildType = null;
    ui.view.selectedId = null;
    renderPanel(ui);
    setHint(ui, "");
  }

  function renderPanel(ui) {
    var state = ui.app.state;
    var t = ui.view.selectedId && state.towers.find(function (x) { return x.id === ui.view.selectedId; });
    var p = ui.els.panel;
    p.innerHTML = "";
    if (!t) { p.hidden = true; return; }
    p.hidden = false;
    var def = EE.towers.TOWER_TYPES[t.type];
    var refund = Math.floor(t.spent * EE.game.SELL_REFUND);
    var h = document.createElement("h3"); h.textContent = def.name; p.appendChild(h);
    var stats = document.createElement("p");
    stats.textContent = "Range " + t.range + " · Damage " + t.damage + " · Reload " + t.reload + "s";
    p.appendChild(stats);
    var sell = document.createElement("button");
    sell.className = "brass";
    sell.textContent = "Sell for £" + refund;
    sell.addEventListener("click", function () {
      EE.game.sellTower(state, t.id);
      ui.view.selectedId = null;
      renderPanel(ui);
    });
    p.appendChild(sell);
  }

  // Called every frame; only touches the DOM when something changed.
  function update(ui) {
    var s = ui.app.state;
    var key = [s.money, s.lives, s.waveIndex, s.phase, ui.app.paused, ui.view.buildType].join("|");
    if (key === ui.lastHud) return;
    ui.lastHud = key;
    ui.els.money.textContent = "£" + s.money;
    ui.els.lives.textContent = s.lives;
    ui.els.wave.textContent = Math.max(0, s.waveIndex + 1) + " / " + s.waves.length;
    ui.els.start.disabled = s.phase !== "build" || !EE.game.hasNextWave(s);
    ui.els.start.textContent = s.waveIndex < 0 ? "Start wave" : "Next wave";
    ui.els.pause.textContent = ui.app.paused ? "Resume" : "Pause";
    ui.els.pause.disabled = s.phase === "won" || s.phase === "lost";
    Array.prototype.forEach.call(ui.els.shop.children, function (b) {
      var def = EE.towers.TOWER_TYPES[b.dataset.type];
      b.classList.toggle("active", ui.view.buildType === b.dataset.type);
      b.classList.toggle("poor", s.money < def.cost);
    });
    renderNextWave(ui);
    if (!ui.view.buildType) setHint(ui, "");
    renderOverlay(ui);
  }

  function renderNextWave(ui) {
    var s = ui.app.state;
    var el = ui.els.nextWave;
    if (s.phase !== "build" || !EE.game.hasNextWave(s)) { el.textContent = ""; return; }
    var counts = EE.waves.waveSummary(s.waves[s.waveIndex + 1]);
    var parts = Object.keys(counts).map(function (k) { return counts[k] + " × " + EE.enemies.ENEMY_TYPES[k].name; });
    el.textContent = "Next wave: " + parts.join(", ");
  }

  function renderOverlay(ui) {
    var s = ui.app.state, o = ui.els;
    if (s.phase === "won") {
      o.overlay.hidden = false;
      o.overlayTitle.textContent = "Victory!";
      o.overlayText.textContent = "The enemy fleet is broken with " + s.lives + " lives to spare. " + s.shipsSunk + " ships sunk.";
      o.overlayBtn.hidden = false;
    } else if (s.phase === "lost") {
      o.overlay.hidden = false;
      o.overlayTitle.textContent = "Defeat";
      o.overlayText.textContent = "Too many ships slipped past the line. " + s.shipsSunk + " ships sunk.";
      o.overlayBtn.hidden = false;
    } else if (ui.app.paused) {
      o.overlay.hidden = false;
      o.overlayTitle.textContent = "Paused";
      o.overlayText.textContent = "Press Space or Resume to carry on.";
      o.overlayBtn.hidden = true;
    } else {
      o.overlay.hidden = true;
    }
  }

  function reset(ui) {
    ui.view.buildType = null; ui.view.selectedId = null; ui.lastHud = "";
    renderPanel(ui);
  }

  var api = { createUI: createUI, update: update, reset: reset, renderPanel: renderPanel };
  if (typeof window !== "undefined") (window.EE = window.EE || {}).ui = api;
  if (typeof module !== "undefined") module.exports = api;
})();
