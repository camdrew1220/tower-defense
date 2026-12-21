// ui.js: the battle interface around the canvas. HUD, the shop, the
// battery panel, the next-wave preview, the pause, speed and signal
// buttons, and mouse and keyboard input. Calls game.js to change state.
(function () {
  "use strict";
  var EE = window.EE;
  var C = EE.controls;
  var MODE_LABELS = { first: "First", last: "Last", strongest: "Strongest", closest: "Closest" };
  var MODE_TIPS = {
    first: "The ship closest to slipping past", last: "The ship furthest from the end",
    strongest: "The ship with the most health left", closest: "The ship nearest this battery"
  };

  function $(id) { return document.getElementById(id); }

  function createUI(app) {
    var ui = {
      app: app,
      view: { buildType: null, hover: null, selectedId: null },
      els: {
        battle: $("hud-battle"), money: $("hud-money"), lives: $("hud-lives"), wave: $("hud-wave"), waveStat: $("hud-wave-stat"),
        sandbox: $("sandbox-panel"),
        start: $("btn-start-wave"), pause: $("btn-pause"), speed: $("btn-speed"), signal: $("btn-signal"),
        shop: $("shop"), panel: $("battery-panel"), nextWave: $("next-wave"),
        hint: $("hint"), canvases: [$("game"), $("game3d")], camera: $("btn-camera")
      },
      lastHud: "", lastPanel: "", lastPreview: "", hintText: "", hintUntil: 0,
      sb: { type: "gunboat", count: 5, lastNote: "" }
    };
    var flags = ui.els.signal.querySelector(".signal-flags");
    flags.innerHTML = '<i></i><i></i><i></i><i></i>';
    buildShop(ui);
    buildSandboxPanel(ui);
    bindInput(ui);
    createTip(ui);
    createControlsTip(ui);
    restartTutorial(ui);
    return ui;
  }

  // ---------- how-to-play note ----------

  // The controls, shown as a battle opens (they used to sit on the title
  // screen). Hidden once the first wave sails, when closed, or for good
  // with "Don't show again" (saved under ee.controlsTip).
  var CTIP_KEY = "ee.controlsTip";
  function createControlsTip(ui) {
    var el = $("controls-tip");
    if (!el) return;
    var never = false;
    try { never = window.localStorage.getItem(CTIP_KEY) === "off"; } catch (e) { /* no storage */ }
    ui.ctip = { el: el, never: never, closed: false, since: 0 };
    el.querySelector(".controls-tip-close").addEventListener("click", function () { ui.ctip.closed = true; el.hidden = true; });
    var box = el.querySelector(".controls-tip-never");
    box.checked = never;
    box.addEventListener("change", function () {
      ui.ctip.never = box.checked;
      try { window.localStorage.setItem(CTIP_KEY, box.checked ? "off" : "on"); } catch (e) { /* no storage */ }
      if (box.checked) { ui.ctip.closed = true; el.hidden = true; }
    });
  }

  function updateControlsTip(ui) {
    var c = ui.ctip, app = ui.app, s = app.state;
    if (!c) return;
    var show = !c.never && !c.closed && app.screen === "game" && !app.paused && !app.settingsOpen && s &&
      (s.sandbox ? performance.now() - c.since < 25000 : s.waveIndex < 0 && s.phase === "build");
    if (c.el.hidden === show) c.el.hidden = !show;
  }

  // ---------- Nile tutorial tips ----------

  function createTip(ui) {
    var tip = document.createElement("div");
    tip.id = "tutorial-tip";
    tip.className = "parchment";
    tip.hidden = true;
    tip.setAttribute("role", "status");
    tip.innerHTML = '<div class="tip-count"></div><p class="tip-text"></p>' +
      '<div class="tip-buttons"><button type="button" class="tip-skip">Skip tips</button></div><span class="tip-arrow"></span>';
    tip.querySelector(".tip-skip").addEventListener("click", function () {
      if (EE.tutorial) EE.tutorial.skip(ui.tut);
      tip.hidden = true;
      if (EE.screens && EE.screens.refreshSettings) EE.screens.refreshSettings();
    });
    document.body.appendChild(tip);
    ui.tip = { el: tip, id: "", text: tip.querySelector(".tip-text"), count: tip.querySelector(".tip-count"), arrow: tip.querySelector(".tip-arrow") };
  }

  function restartTutorial(ui) {
    ui.tut = EE.tutorial && !ui.app.sandbox ? EE.tutorial.create(ui.app.battleId) : null;
    if (ui.tip) { ui.tip.id = ""; ui.tip.el.hidden = true; }
  }

  // The first visible element among a comma-separated list, in that order.
  function findTarget(sel) {
    var parts = sel.split(",");
    for (var i = 0; i < parts.length; i++) {
      var e = document.querySelector(parts[i].trim());
      if (e && e.offsetParent !== null && e.getBoundingClientRect().width > 0) return e;
    }
    return null;
  }

  function updateTip(ui) {
    var app = ui.app, tipUI = ui.tip;
    var step = null;
    if (ui.tut && app.screen === "game" && !app.paused && !app.settingsOpen && EE.tutorial) step = EE.tutorial.current(ui.tut, app.state, ui.view);
    var target = step ? findTarget(step.target) : null;
    if (!step || !target) { tipUI.el.hidden = true; tipUI.id = ""; return; }
    if (tipUI.id !== step.id) {
      tipUI.id = step.id;
      tipUI.text.textContent = step.text;
      tipUI.count.textContent = "Tip " + step.number + " of " + step.total;
      tipUI.el.classList.remove("show"); void tipUI.el.offsetWidth; tipUI.el.classList.add("show");
    }
    tipUI.el.hidden = false;
    placeTip(tipUI, target, step.place);
  }

  // Puts the tip beside its target, with the arrow pointing at it.
  function placeTip(tipUI, target, place) {
    var r = target.getBoundingClientRect(), el = tipUI.el;
    var w = el.offsetWidth, h = el.offsetHeight, gap = 14;
    var x, y, side = place;
    if (place === "left") { x = r.left - w - gap; y = r.top + Math.min(r.height, 60) / 2 - 26; if (x < 8) side = "below"; }
    if (place === "center") { x = r.left + r.width / 2 - w / 2; y = r.top + 18; }
    if (side === "below") { x = r.left + r.width / 2 - w / 2; y = r.bottom + gap; }
    x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
    // Keep the whole tip on screen (the Upgrade button can sit near the bottom).
    y = Math.max(8, Math.min(window.innerHeight - h - 8, y));
    el.style.left = Math.round(x + window.scrollX) + "px";
    el.style.top = Math.round(y + window.scrollY) + "px";
    el.dataset.side = side;
    var a = tipUI.arrow.style;
    if (side === "left") { a.left = ""; a.top = Math.round(Math.max(12, Math.min(h - 24, r.top + Math.min(r.height, 60) / 2 - y))) + "px"; }
    else if (side === "below") { a.top = ""; a.left = Math.round(Math.max(12, Math.min(w - 24, r.left + r.width / 2 - x - 8))) + "px"; }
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
      var info = C.shopInfo(id);
      var b = document.createElement("button");
      b.className = "shop-item";
      b.dataset.type = id;
      b.appendChild(towerIcon(id));
      var text = document.createElement("span");
      text.className = "shop-text";
      text.innerHTML = '<span class="shop-name"></span><span class="shop-meta"></span>';
      text.firstChild.textContent = info.name;
      text.lastChild.textContent = info.meta;
      b.appendChild(text);
      var cost = document.createElement("span");
      cost.className = "shop-right";
      cost.innerHTML = '<span class="shop-cost">£' + info.cost + '</span><span class="shop-key">' + info.key + '</span>';
      b.appendChild(cost);
      b.title = info.name + " (key " + info.key + ")" + (info.blurb ? ": " + info.blurb : "") + "\n" +
        info.stats.map(function (r) { return r[0] + " " + r[1]; }).join(", ");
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
      return "Click a marked tile to build " + def.name + ". Right-click or Esc to cancel.";
    }
    if (s.sandbox) return s.towers.length ? "Send ships from the Sandbox panel. Click a battery to compare its numbers." : "Sandbox: build any battery for free, then send ships at it.";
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
          ui.app.rules().buildTower(state, ui.view.buildType, tile.c, tile.r);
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
      if (app.screen === "select" && ev.key === "Escape") {
        var pick = $("sandbox-pick");
        if (pick && !pick.hidden) EE.screens.openSandboxPick(false); else app.showScreen("title");
        return;
      }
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
    if (!app.rules().useSignal(app.state)) {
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
    var key = [t.id, info.level, info.upgradeCost, info.affordable, info.refund, info.targetMode, state.phase, info.boost, boostCount(state, t)].join("|");
    if (key === ui.lastPanel) { if (state.sandbox) updateSandboxStats(ui, state, t); else updateLog(ui, info.log); return; }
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

    ui.logEls = null;
    ui.sbStats = null;
    if (state.sandbox) {
      // Sandbox: the numbers for comparing batteries, refreshed every frame.
      var sbs = el("dl", "panel-stats sandbox-stats");
      ui.sbStats = { els: {}, key: "" };
      EE.sandbox.towerStats(state, t).forEach(function (row) {
        sbs.appendChild(el("dt", "", row.label));
        ui.sbStats.els[row.key] = sbs.appendChild(el("dd", ""));
      });
      p.appendChild(sbs);
      updateSandboxStats(ui, state, t);
      if (info.stats.some(function (r) { return r[0] === "Boost"; })) logBoosted(ui, p, state, t);
    } else {
    var stats = el("dl", "panel-stats");
    info.stats.forEach(function (row) {
      stats.appendChild(el("dt", "", row[0])); stats.appendChild(el("dd", "", row[1]));
    });
    p.appendChild(stats);
    if (info.blurb) p.appendChild(el("p", "blurb", info.blurb));
    }

    // Ship's Log: this battery's record, refreshed every frame by updateLog.
    if (state.sandbox) { /* shown above */ }
    else if (info.stats.some(function (r) { return r[0] === "Boost"; })) logBoosted(ui, p, state, t);
    else {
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
    }

    if (info.modes.length) {
      p.appendChild(el("div", "panel-label", "Aim at"));
      var modes = el("div", "modes");
      info.modes.forEach(function (m) {
        var b = el("button", "mode" + (m === info.targetMode ? " active" : ""), MODE_LABELS[m] || m);
        b.title = MODE_TIPS[m] || "";
        b.addEventListener("click", function () { C.setTargetMode(state, t, m); ui.lastPanel = ""; });
        modes.appendChild(b);
      });
      p.appendChild(modes);
    }
    if (info.upgradable && info.upgradeChanges.length) {
      var next = el("div", "upgrade-next");
      next.appendChild(el("span", "panel-label", "Level " + (info.level + 1)));
      next.appendChild(el("span", "", info.upgradeChanges.join(" · ")));
      p.appendChild(next);
    }

    var actions = el("div", "panel-actions");
    var ended = state.phase === "won" || state.phase === "lost";
    if (info.maxLevel > 1) {
      var up = el("button", "brass", info.upgradable ? (state.sandbox ? "Upgrade (free)" : "Upgrade £" + info.upgradeCost) : "Fully upgraded");
      up.disabled = !info.upgradable || !info.affordable || ended;
      if (info.upgradable && !info.affordable) up.title = "Not enough prize money";
      up.addEventListener("click", function () {
        if (ui.app.rules().upgradeTower(state, t.id)) ui.lastPanel = "";
        else flash(ui, "Not enough prize money.");
      });
      actions.appendChild(up);
    }
    var sell = el("button", "brass sell", state.sandbox ? "Sell" : "Sell £" + info.refund);
    sell.disabled = ended;
    sell.title = state.sandbox ? "Sandbox: sold batteries refund everything" : "Returns 70% of what you spent";
    sell.addEventListener("click", function () {
      ui.app.rules().sellTower(state, t.id);
      cancel(ui);
    });
    actions.appendChild(sell);
    p.appendChild(actions);
  }

  function updateSandboxStats(ui, state, t) {
    if (!ui.sbStats) return;
    var rows = EE.sandbox.towerStats(state, t);
    var key = rows.map(function (r) { return r.value; }).join("|");
    if (key === ui.sbStats.key) return;
    ui.sbStats.key = key;
    rows.forEach(function (r) {
      var d = ui.sbStats.els[r.key];
      if (!d) return;
      d.textContent = r.value;
      d.title = r.note ? "* With the " + r.note : "";
    });
  }

  // ---------- sandbox: Send ships, Clear the sea, Reset map ----------

  function buildSandboxPanel(ui) {
    var box = ui.els.sandbox;
    if (!box || !EE.sandbox) return;
    box.innerHTML = "";
    box.appendChild(el("div", "panel-label", "Send ships"));
    var ships = el("div", "sb-ships");
    Object.keys(EE.enemies.ENEMY_TYPES).forEach(function (type) {
      var def = EE.enemies.ENEMY_TYPES[type];
      var b = el("button", "sb-ship");
      b.type = "button";
      b.dataset.ship = type;
      b.title = def.name + ": " + (C.SHIP_NOTES ? C.SHIP_NOTES[type] || "" : "");
      b.appendChild(shipIcon(type));
      b.appendChild(el("span", "", def.name === "Ship of the line" ? "Ship of line" : def.name));
      b.addEventListener("click", function () { ui.sb.type = type; markSandbox(ui); });
      ships.appendChild(b);
    });
    box.appendChild(ships);
    var row = el("div", "sb-row");
    var seg = el("div", "seg sb-count");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "How many ships");
    EE.sandbox.SHIP_COUNTS.forEach(function (n) {
      var b = el("button", "seg-btn", String(n));
      b.type = "button";
      b.dataset.count = n;
      b.setAttribute("role", "radio");
      b.addEventListener("click", function () { ui.sb.count = n; markSandbox(ui); });
      seg.appendChild(b);
    });
    row.appendChild(seg);
    var send = el("button", "brass sb-send", "Send");
    send.type = "button";
    send.addEventListener("click", function () {
      var s = ui.app.state;
      if (!s || !s.sandbox) return;
      EE.sandbox.sendShips(s, ui.sb.type, ui.sb.count);
    });
    row.appendChild(send);
    box.appendChild(row);
    var tools = el("div", "sb-row");
    var clear = el("button", "brass small", "Clear the sea");
    clear.type = "button";
    clear.title = "Remove every ship";
    clear.addEventListener("click", function () { if (ui.app.state.sandbox) EE.sandbox.clearSea(ui.app.state); });
    var reset = el("button", "brass small", "Reset map");
    reset.type = "button";
    reset.title = "Remove every battery";
    reset.addEventListener("click", function () { if (ui.app.state.sandbox) { EE.sandbox.resetMap(ui.app.state); cancel(ui); } });
    tools.appendChild(clear);
    tools.appendChild(reset);
    box.appendChild(tools);
    ui.sb.note = box.appendChild(el("p", "sb-note"));
    markSandbox(ui);
  }

  function markSandbox(ui) {
    var box = ui.els.sandbox;
    if (!box) return;
    box.querySelectorAll(".sb-ship").forEach(function (b) { b.classList.toggle("active", b.dataset.ship === ui.sb.type); });
    box.querySelectorAll(".sb-count .seg-btn").forEach(function (b) {
      var on = Number(b.dataset.count) === ui.sb.count;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
  }

  function updateSandboxPanel(ui) {
    var s = ui.app.state, box = ui.els.sandbox;
    if (!box) return;
    box.hidden = !s.sandbox;
    if (!s.sandbox || !ui.sb.note) return;
    var text = "Afloat: " + s.enemies.length + (s.sendQueue.length ? " · waiting: " + s.sendQueue.length : "") + " · sunk: " + s.shipsSunk;
    if (text !== ui.sb.lastNote) { ui.sb.lastNote = text; ui.sb.note.textContent = text; }
  }

  // A semaphore's panel says how many batteries it is boosting.
  function boostCount(state, t) {
    if (typeof EE.game.boostLinks !== "function") return 0;
    return EE.game.boostLinks(state).filter(function (l) { return l.from === t; }).length;
  }
  function logBoosted(ui, p, state, t) {
    var n = boostCount(state, t);
    p.appendChild(el("p", "boost-note", n ? "Boosting " + n + " batter" + (n === 1 ? "y" : "ies") + " in range." :
      "No batteries in range yet. Build batteries inside its ring."));
  }

  // ---------- next wave ----------

  function renderNextWave(ui) {
    var s = ui.app.state;
    var early = !!(EE.game.canCallEarly && EE.game.canCallEarly(s));
    var preview = s.sandbox ? [] : s.phase === "build" || early ? C.wavePreview(s, EE.enemies, EE.waves) : [];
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
    updateControlsTip(ui);
    var early = !!(EE.game.canCallEarly && EE.game.canCallEarly(s));
    var key = [s.battleId, s.sandbox, s.money, s.lives, s.waveIndex, s.phase, early, app.paused, app.speed, ui.view.buildType].join("|");
    if (key !== ui.lastHud) {
      ui.lastHud = key;
      ui.els.battle.textContent = (s.map.name || (EE.map.BATTLES[s.battleId] || {}).name || "") + (s.sandbox ? " · Sandbox" : "");
      ui.els.money.textContent = isFinite(s.money) ? "£" + s.money : "∞";
      ui.els.lives.textContent = isFinite(s.lives) ? s.lives : "∞";
      if (ui.els.waveStat) ui.els.waveStat.hidden = !!s.sandbox;
      ui.els.start.hidden = !!s.sandbox;
      ui.els.shop.parentNode.classList.toggle("sandbox", !!s.sandbox);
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
      ui.els.speed.title = "Game speed: " + app.speeds().join("×, ") + "× (F)";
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
    updateSandboxPanel(ui);
    renderPanel(ui);
    renderNextWave(ui);
    updateTip(ui);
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
    markSandbox(ui);
    restartTutorial(ui);
    if (ui.ctip) { ui.ctip.closed = false; ui.ctip.since = performance.now(); }
  }

  var api = { createUI: createUI, update: update, reset: reset, pickBuild: pickBuild, cancel: cancel, restartTutorial: restartTutorial };
  (window.EE = window.EE || {}).ui = api;
})();
