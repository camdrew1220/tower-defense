// ui.js: the battle interface around the canvas. HUD, the shop, the
// battery panel, the next-wave preview, the pause, speed and signal
// buttons, and mouse and keyboard input. Calls game.js to change state.
(function () {
  "use strict";
  var EE = window.EE;
  var C = EE.controls;
  var MODE_LABELS = { first: "First", last: "Last", strongest: "Strongest", closest: "Closest" };

  function $(id) { return document.getElementById(id); }

  function createUI(app) {
    var ui = {
      app: app,
      view: { buildType: null, hover: null, selectedId: null },
      els: {
        battle: $("hud-battle"), money: $("hud-money"), lives: $("hud-lives"), wave: $("hud-wave"),
        start: $("btn-start-wave"), pause: $("btn-pause"), speed: $("btn-speed"), signal: $("btn-signal"),
        shop: $("shop"), panel: $("battery-panel"), nextWave: $("next-wave"),
        hint: $("hint"), canvases: [$("game"), $("game3d")], camera: $("btn-camera")
      },
      lastHud: "", lastPanel: "", lastPreview: "", hintText: "", hintUntil: 0
    };
    var flags = ui.els.signal.querySelector(".signal-flags");
    flags.innerHTML = '<i></i><i></i><i></i><i></i>';
    buildShop(ui);
    bindInput(ui);
    return ui;
  }

  // A small canvas drawn with the same artwork as the battle.
  function iconCanvas(size) {
    var cv = document.createElement("canvas");
    var dpr = window.devicePixelRatio || 1;
    cv.width = size * dpr; cv.height = size * dpr;
    cv.style.width = size + "px"; cv.style.height = size + "px";
    var g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { cv: cv, g: g };
  }

  function towerIcon(type) {
    var ic = iconCanvas(40), TS = EE.render.TILE_SIZE;
    ic.g.scale(40 / TS, 40 / TS);
    try { EE.render.drawTower(ic.g, { type: type, x: 0.5, y: 0.5, angle: -Math.PI / 2, id: 1, level: 1 }, 0, false); } catch (e) { /* no art yet */ }
    return ic.cv;
  }

  function shipIcon(type) {
    var ic = iconCanvas(30), TS = EE.render.TILE_SIZE;
    var def = EE.enemies.ENEMY_TYPES[type] || { size: 0.8 };
    var scale = Math.min(1, 1.0 / Math.max(0.5, def.size || 0.8)) * 0.6;
    ic.g.translate(15, 15); ic.g.scale(scale, scale); ic.g.rotate(-Math.PI / 4);
    try { EE.render.drawShip(ic.g, type, 0, 0, 0, 0, 1); } catch (e) { /* no art yet */ }
    return ic.cv;
  }

  function buildShop(ui) {
    var types = EE.towers.TOWER_TYPES;
    ui.els.shop.innerHTML = "";
    Object.keys(types).forEach(function (id) {
      var t = types[id];
      var b = document.createElement("button");
      b.className = "shop-item";
      b.dataset.type = id;
      b.appendChild(towerIcon(id));
      var text = document.createElement("span");
      text.className = "shop-text";
      text.innerHTML = '<span class="shop-name">' + t.name + '</span>' +
        '<span class="shop-meta">' + (t.hitsRaiders === false ? "Cannot hit Raiders" : "Hits Raiders") + '</span>';
      b.appendChild(text);
      var cost = document.createElement("span");
      cost.className = "shop-right";
      cost.innerHTML = '<span class="shop-cost">£' + t.cost + '</span><span class="shop-key">' + t.key + '</span>';
      b.appendChild(cost);
      b.title = t.name + " (key " + t.key + ")" + (t.blurb ? ": " + t.blurb : "") +
        "\nRange " + t.range + (t.damage !== undefined ? ", damage " + t.damage : "") + (t.reload ? ", reload " + t.reload + "s" : "");
      b.addEventListener("click", function () { pickBuild(ui, id); });
      ui.els.shop.appendChild(b);
    });
  }

  function flash(ui, text) {
    ui.hintText = text;
    ui.hintUntil = performance.now() + 2500;
    ui.els.hint.textContent = text;
    ui.els.hint.classList.add("warn");
  }

  function pickBuild(ui, type) {
    var state = ui.app.state;
    if (type && (state.phase === "won" || state.phase === "lost")) return;
    if (type && C.isTypeLocked(state, type)) {
      flash(ui, EE.towers.TOWER_TYPES[type].name + " is unlocked by winning The Nile.");
      return;
    }
    ui.view.buildType = ui.view.buildType === type ? null : type;
    ui.view.selectedId = null;
    ui.lastPanel = "";
  }

  function defaultHint(ui) {
    var s = ui.app.state;
    if (ui.view.buildType) {
      var def = EE.towers.TOWER_TYPES[ui.view.buildType];
      return "Click a dotted tile to build " + def.name + ". Right-click or Esc to cancel.";
    }
    if (s.phase === "build" && s.waveIndex < 0) return "Build a battery, then press Start wave.";
    if (s.phase === "build") return "Between waves: build, upgrade, then send the next wave.";
    return "Click a battery to see its range, upgrade it or change its aim.";
  }

  // The tile under the pointer, from whichever renderer (2D or 3D) is running.
  function tileFromEvent(ui, ev) {
    if (!ui.app.renderer) return null;
    return EE.render.pickTile(ui.app.renderer, ev.clientX, ev.clientY);
  }

  function inBattle(ui) { return ui.app.screen === "game" && !ui.app.settingsOpen; }

  function bindInput(ui) {
    ui.els.canvases.forEach(function (cv) { if (cv) bindCanvas(ui, cv); });
    if (ui.els.camera) ui.els.camera.addEventListener("click", function () { if (ui.app.renderer) EE.render.resetCamera(ui.app.renderer); });
    bindButtons(ui);
  }

  function bindCanvas(ui, cv) {
    cv.addEventListener("mousemove", function (ev) { ui.view.hover = tileFromEvent(ui, ev); });
    cv.addEventListener("mouseleave", function () { ui.view.hover = null; });
    // Right-click cancels; in 3D a right-drag turns the camera instead.
    cv.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
    cv.addEventListener("mouseup", function (ev) {
      if (ev.button === 2 && !(ui.app.renderer && EE.render.rightDragged(ui.app.renderer))) cancel(ui);
    });
    cv.addEventListener("click", function (ev) {
      var tile = tileFromEvent(ui, ev);
      if (!tile || ui.app.paused) return;
      var state = ui.app.state;
      if (ui.view.buildType) {
        var check = EE.game.canBuild(state, ui.view.buildType, tile.c, tile.r);
        if (check.ok) {
          EE.game.buildTower(state, ui.view.buildType, tile.c, tile.r);
          // Keep the battery picked while the player can afford another one.
          if (ui.view.buildType === "victory" || state.money < EE.towers.TOWER_TYPES[ui.view.buildType].cost) pickBuild(ui, null);
        } else {
          var t0 = EE.game.towerAt(state, tile.c, tile.r);
          if (t0) { ui.view.buildType = null; ui.view.selectedId = t0.id; ui.lastPanel = ""; return; }
          flash(ui, check.reason + ".");
        }
        return;
      }
      var t = EE.game.towerAt(state, tile.c, tile.r);
      ui.view.selectedId = t ? t.id : null;
      ui.lastPanel = "";
    });
  }

  function bindButtons(ui) {
    ui.els.start.addEventListener("click", function () { ui.app.startWave(); });
    ui.els.pause.addEventListener("click", function () { ui.app.togglePause(); });
    ui.els.speed.addEventListener("click", function () { ui.app.toggleSpeed(); });
    ui.els.signal.addEventListener("click", function () { useSignal(ui); });

    document.addEventListener("keydown", function (ev) {
      if (ev.target && (ev.target.tagName === "INPUT" || ev.target.tagName === "SELECT")) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      var app = ui.app;
      if (app.settingsOpen) { if (ev.key === "Escape") EE.screens.openSettings(app, false); return; }
      if (app.screen === "title" && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); app.showScreen("select"); return; }
      if (app.screen === "select" && ev.key === "Escape") { app.showScreen("title"); return; }
      if (!inBattle(ui)) return;
      var a = C.keyAction(ev.key);
      if (!a) return;
      var ended = app.state.phase === "won" || app.state.phase === "lost";
      switch (a.action) {
        case "pause": ev.preventDefault(); app.togglePause(); break;
        case "cancel":
          if (ui.view.buildType || ui.view.selectedId) cancel(ui);
          else if (!ended) app.togglePause();
          break;
        case "signal": if (!app.paused) useSignal(ui); break;
        case "speed": app.toggleSpeed(); break;
        case "wave": if (!app.paused) app.startWave(); break;
        case "pick": if (!app.paused && !ended) pickBuild(ui, a.type); break;
        case "camera": if (app.renderer) EE.render.resetCamera(app.renderer); break;
      }
    });
  }

  function useSignal(ui) {
    var app = ui.app;
    if (app.paused || typeof EE.game.useSignal !== "function") return;
    if (!EE.game.useSignal(app.state)) {
      var st = C.signalStatus(app.state);
      if (st && st.active) flash(ui, "The signal is already flying.");
      else if (st) flash(ui, "The signal is recharging (" + Math.round(st.charge * 100) + "%).");
    }
  }

  function cancel(ui) {
    ui.view.buildType = null;
    ui.view.selectedId = null;
    ui.lastPanel = "";
  }

  // ---------- battery panel ----------

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function updateLog(ui, log) {
    if (!ui.logEls || !log) return;
    var key = [log.sunk, log.damage, log.shots].join("|");
    if (key === ui.lastLog) return;
    ui.lastLog = key;
    Object.keys(ui.logEls).forEach(function (k) { ui.logEls[k].textContent = String(log[k]); });
  }

  function renderPanel(ui) {
    var state = ui.app.state;
    var t = ui.view.selectedId && state.towers.find(function (x) { return x.id === ui.view.selectedId; });
    var p = ui.els.panel;
    if (!t) { if (ui.view.selectedId) ui.view.selectedId = null; p.hidden = true; ui.lastPanel = ""; return; }
    var info = C.towerInfo(state, t);
    var key = [t.id, info.level, info.upgradeCost, info.affordable, info.refund, info.targetMode, state.phase].join("|");
    if (key === ui.lastPanel) { updateLog(ui, info.log); return; }
    ui.lastPanel = key;
    p.innerHTML = "";
    p.hidden = false;

    var head = el("div", "panel-head");
    head.appendChild(towerIcon(t.type));
    var title = el("div", "panel-title");
    title.appendChild(el("h3", "", info.name));
    var lv = el("div", "levels");
    for (var i = 1; i <= Math.max(info.maxLevel, info.level); i++) lv.appendChild(el("span", "pip" + (i <= info.level ? " on" : "")));
    lv.appendChild(el("span", "level-text", "Level " + info.level));
    title.appendChild(lv);
    head.appendChild(title);
    var close = el("button", "panel-close", "×");
    close.title = "Close (Esc)";
    close.addEventListener("click", function () { cancel(ui); });
    head.appendChild(close);
    p.appendChild(head);

    var stats = el("dl", "panel-stats");
    [["Range", info.range], ["Damage", info.damage], ["Reload", info.reload + "s"], ["Raiders", info.hitsRaiders ? "Yes" : "No"]].forEach(function (row) {
      if (row[1] === undefined || row[1] === "undefineds") return;
      stats.appendChild(el("dt", "", row[0])); stats.appendChild(el("dd", "", String(row[1])));
    });
    p.appendChild(stats);
    if (info.blurb) p.appendChild(el("p", "blurb", info.blurb));

    // Ship's Log: this battery's record, refreshed every frame by updateLog.
    p.appendChild(el("div", "panel-label", "Ship's Log"));
    var log = el("dl", "ships-log");
    ui.logEls = {};
    [["sunk", "Ships sunk"], ["damage", "Damage"], ["shots", "Shots fired"], ["perShot", "Per shot"]].forEach(function (row) {
      log.appendChild(el("dt", "", row[1]));
      ui.logEls[row[0]] = log.appendChild(el("dd", ""));
    });
    p.appendChild(log);
    ui.lastLog = "";
    updateLog(ui, info.log);

    p.appendChild(el("div", "panel-label", "Aim at"));
    var modes = el("div", "modes");
    info.modes.forEach(function (m) {
      var b = el("button", "mode" + (m === info.targetMode ? " active" : ""), MODE_LABELS[m] || m);
      b.addEventListener("click", function () { C.setTargetMode(state, t, m); ui.lastPanel = ""; });
      modes.appendChild(b);
    });
    p.appendChild(modes);

    var actions = el("div", "panel-actions");
    var ended = state.phase === "won" || state.phase === "lost";
    if (info.maxLevel > 1) {
      var up = el("button", "brass", info.upgradable ? "Upgrade £" + info.upgradeCost : "Fully upgraded");
      up.disabled = !info.upgradable || !info.affordable || ended;
      if (info.upgradable && !info.affordable) up.title = "Not enough prize money";
      up.addEventListener("click", function () {
        if (EE.game.upgradeTower(state, t.id)) ui.lastPanel = "";
        else flash(ui, "Not enough prize money.");
      });
      actions.appendChild(up);
    }
    var sell = el("button", "brass sell", "Sell £" + info.refund);
    sell.disabled = ended;
    sell.title = "Returns 70% of what you spent";
    sell.addEventListener("click", function () {
      EE.game.sellTower(state, t.id);
      cancel(ui);
    });
    actions.appendChild(sell);
    p.appendChild(actions);
  }

  // ---------- next wave ----------

  function renderNextWave(ui) {
    var s = ui.app.state;
    var early = !!(EE.game.canCallEarly && EE.game.canCallEarly(s));
    var preview = s.phase === "build" || early ? C.wavePreview(s, EE.enemies, EE.waves) : [];
    var key = s.waveIndex + "|" + s.phase + "|" + early + "|" + preview.length;
    if (key === ui.lastPreview) return;
    ui.lastPreview = key;
    var box = ui.els.nextWave;
    box.innerHTML = "";
    if (!preview.length) { box.hidden = true; return; }
    box.hidden = false;
    var last = s.waveIndex + 2 === s.waves.length;
    box.appendChild(el("div", "panel-label", (last ? "Final wave " : "Next: wave ") + (s.waveIndex + 2) +
      (preview.some(function (p) { return p.boss; }) ? ": the flagship!" : "")));
    var list = el("ul", "wave-list");
    preview.forEach(function (p) {
      var li = el("li", p.boss ? "boss" : "");
      li.title = p.name + ": " + p.note;
      li.appendChild(shipIcon(p.type));
      li.appendChild(el("span", "count", p.count + "×"));
      li.appendChild(el("span", "", p.flotillas ? p.name + "s in " + p.flotillas + " flotilla" + (p.flotillas > 1 ? "s" : "") : p.name));
      list.appendChild(li);
    });
    box.appendChild(list);
  }

  // ---------- every frame ----------

  function updateSignal(ui) {
    var b = ui.els.signal;
    var st = C.signalStatus(ui.app.state);
    if (!st) { b.hidden = true; return; }
    b.hidden = false;
    var ended = ui.app.state.phase === "won" || ui.app.state.phase === "lost";
    b.disabled = !st.ready || st.active || ended || ui.app.paused;
    b.classList.toggle("active", st.active);
    b.classList.toggle("ready", st.ready && !st.active);
    b.style.setProperty("--charge", st.active ? 1 : st.charge);
    b.querySelector(".signal-charge").textContent = st.active ? Math.ceil(st.remaining) + "s" : (st.ready ? "S" : Math.round(st.charge * 100) + "%");
  }

  function update(ui) {
    var s = ui.app.state, app = ui.app;
    if (!s) return;
    var early = !!(EE.game.canCallEarly && EE.game.canCallEarly(s));
    var key = [s.battleId, s.money, s.lives, s.waveIndex, s.phase, early, app.paused, app.speed, ui.view.buildType].join("|");
    if (key !== ui.lastHud) {
      ui.lastHud = key;
      ui.els.battle.textContent = s.map.name || (EE.map.BATTLES[s.battleId] || {}).name || "";
      ui.els.money.textContent = "£" + s.money;
      ui.els.lives.textContent = s.lives;
      ui.els.lives.classList.toggle("low", s.lives <= 5);
      ui.els.wave.textContent = Math.max(0, s.waveIndex + 1) + " / " + s.waves.length;
      var ended = s.phase === "won" || s.phase === "lost";
      ui.els.start.disabled = !(early || (s.phase === "build" && EE.game.hasNextWave(s))) || app.paused;
      ui.els.start.textContent = s.waveIndex < 0 ? "Start wave" : early ? "Next wave +£" + EE.game.earlyReward(s) : "Next wave";
      ui.els.start.title = early ? "Send the next wave now for bonus prize money (Enter)" : "Start the next wave (Enter)";
      ui.els.pause.textContent = app.paused ? "Resume" : "Pause";
      ui.els.pause.disabled = ended;
      ui.els.speed.textContent = app.speed + "×";
      ui.els.speed.classList.toggle("active", app.speed > 1);
      Array.prototype.forEach.call(ui.els.shop.children, function (b) {
        var def = EE.towers.TOWER_TYPES[b.dataset.type];
        var locked = C.isTypeLocked(s, b.dataset.type);
        b.classList.toggle("active", ui.view.buildType === b.dataset.type);
        b.classList.toggle("poor", s.money < def.cost);
        b.classList.toggle("locked", locked);
        b.disabled = ended;
      });
      ui.els.canvases.forEach(function (cv) { if (cv) cv.classList.toggle("building", !!ui.view.buildType); });
    }
    updateSignal(ui);
    renderPanel(ui);
    renderNextWave(ui);
    if (performance.now() > ui.hintUntil) {
      var h = defaultHint(ui);
      if (h !== ui.hintText || ui.els.hint.classList.contains("warn")) {
        ui.hintText = h; ui.els.hint.textContent = h; ui.els.hint.classList.remove("warn");
      }
    }
  }

  function reset(ui) {
    ui.view.buildType = null; ui.view.selectedId = null; ui.view.hover = null;
    ui.lastHud = ""; ui.lastPanel = ""; ui.lastPreview = ""; ui.hintUntil = 0;
    buildShop(ui);
  }

  var api = { createUI: createUI, update: update, reset: reset, pickBuild: pickBuild, cancel: cancel };
  (window.EE = window.EE || {}).ui = api;
})();
