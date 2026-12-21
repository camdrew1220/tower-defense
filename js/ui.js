// ui.js: the battle interface around the canvas. The command bar, the shop,
// the battery panel, the approaching fleet, the sandbox controls, the window
// layout, and mouse and keyboard input. Calls game.js to change state.
// Pictures come from hudart.js, tooltips from tooltips.js, looks from
// css/hud.css; layout sums are controls.hudLayout.
(function () {
  "use strict";
  var EE = window.EE;
  var C = EE.controls;
  var A = EE.hudart, T = EE.tooltips;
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
        battle: $("hud-battle"), place: $("hud-place"), badge: $("hud-sandbox"),
        money: $("hud-money"), lives: $("hud-lives"), wave: $("hud-wave"), pips: $("hud-pips"),
        moneyStat: $("hud-money-stat"), livesStat: $("hud-lives-stat"), waveStat: $("hud-wave-stat"),
        side: $("side"), game: $("screen-game"),
        sandbox: $("sandbox-panel"),
        start: $("btn-start-wave"), pause: $("btn-pause"), speed: $("btn-speed"), signal: $("btn-signal"),
        shop: $("shop"), panel: $("battery-panel"), nextWave: $("next-wave"),
        hint: $("hint"), canvases: [$("game"), $("game3d")], camera: $("btn-camera")
      },
      lastHud: "", lastPanel: "", lastPreview: "", hintText: "", hintUntil: 0,
      sb: { type: "gunboat", count: 5 }
    };
    A.init($("app"));
    T.init();
    ui.els.signal.querySelector(".signal-flags").innerHTML = [0, 1, 2, 3, 4].map(A.flag).join("");
    ui.els.signalText = ui.els.signal.querySelector(".signal-charge");
    ui.els.startMain = ui.els.start.querySelector(".start-main");
    ui.els.startSub = ui.els.start.querySelector(".start-sub");
    ui.els.speedText = ui.els.speed.querySelector(".speed-text");
    buildSandboxPanel(ui);
    bindInput(ui);
    createTip(ui);
    createControlsTip(ui);
    restartTutorial(ui);
    bindBarTips(ui);
    applyLayout(ui);
    window.addEventListener("resize", function () { applyLayout(ui); });
    return ui;
  }

  // ---------- window layout ----------

  // Sizes the battlefield, sidebar and bars for the window (the sums are in
  // controls.hudLayout). The battlefield always keeps its 20:12 shape.
  function applyLayout(ui) {
    var L = C.hudLayout(window.innerWidth, window.innerHeight), g = ui.els.game, st = g.style;
    g.classList.toggle("stacked", L.stacked);
    st.setProperty("--u", L.u.toFixed(3));
    st.setProperty("--bar", L.bar + "px");
    st.setProperty("--side", L.side + "px");
    st.setProperty("--gap", L.gap + "px");
    st.setProperty("--strip", L.strip + "px");
    st.setProperty("--field-w", L.fieldW + "px");
    st.setProperty("--field-h", L.fieldH + "px");
    g.classList.toggle("deep-strip", L.strip > 74 * L.u);
    document.documentElement.style.setProperty("--tip-u", L.u.toFixed(3));
  }

  // ---------- command bar tooltips ----------

  function bindBarTips(ui) {
    var e = ui.els, app = ui.app;
    T.attach(e.moneyStat, function () { return { title: "Prize money", text: app.state.sandbox ? "Unlimited in the sandbox." : "Buys and upgrades batteries. Earned for each ship sunk and each wave cleared." }; }, "below");
    T.attach(e.livesStat, function () { return { title: "Lives", text: app.state.sandbox ? "Endless in the sandbox." : "Lost when a ship slips past the line. At none, the battle is lost." }; }, "below");
    T.attach(e.waveStat, function () { return { title: "Wave", text: "See off all " + app.state.waves.length + " waves to win the battle." }; }, "below");
    T.attach(e.signal, function () {
      var st = C.signalStatus(app.state) || {};
      return { title: "England Expects", key: "S", text: "All batteries fire 50% faster for 10 seconds.",
        note: st.active ? "The signal is flying." : st.ready ? "Ready to hoist." : "Recharging: " + Math.round(st.charge * 100) + "%." };
    }, "below");
    T.attach($("btn-mute"), function () { return { title: $("btn-mute").classList.contains("off") ? "Sound off" : "Sound on", key: "M", text: "Turns music and sound on or off." }; }, "below");
    T.attach(e.camera, function () { return { title: "Reset the view", key: "R" }; }, "below");
    T.attach(e.speed, function () { return { title: "Game speed: " + app.speed + "×", key: "F", text: "Changes between " + app.speeds().join("×, ") + "×." }; }, "below");
    T.attach(e.pause, function () { return { title: app.paused ? "Resume" : "Pause", key: "Space" }; }, "below");
    T.attach(e.start, function () {
      var s = app.state, early = EE.game.canCallEarly(s);
      if (early) return { title: "Next wave, early", key: "Enter", text: "Send the next wave now for bonus prize money.", rows: [["Bonus", "+£" + EE.game.earlyReward(s)]] };
      return { title: s.waveIndex < 0 ? "Start wave" : "Next wave", key: "Enter", text: "Start the next wave.",
        note: !EE.game.hasNextWave(s) ? "This is the final wave." : s.phase === "wave" ? "Ready once every ship of this wave has sailed in." : "" };
    }, "below");
  }

  // Marks a number that has just changed: restarts a short CSS animation.
  function pulse(e, cls) {
    var now = performance.now();
    if (e._pulse && now - e._pulse < 350 && e._pulseCls === cls) return; // busy fights must not flicker
    e._pulse = now; e._pulseCls = cls;
    e.classList.remove("gain", "spend", "loss");
    void e.offsetWidth;
    e.classList.add(cls);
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
    el.querySelector(".controls-tip-close").addEventListener("click", function () { ui.ctip.closed = true; EE.modal.fade(el, false); });
    var box = el.querySelector(".controls-tip-never");
    box.checked = never;
    box.addEventListener("change", function () {
      ui.ctip.never = box.checked;
      try { window.localStorage.setItem(CTIP_KEY, box.checked ? "off" : "on"); } catch (e) { /* no storage */ }
      if (box.checked) { ui.ctip.closed = true; EE.modal.fade(el, false); }
    });
  }

  function updateControlsTip(ui) {
    var c = ui.ctip, app = ui.app, s = app.state;
    if (!c) return;
    var show = !c.never && !c.closed && app.screen === "game" && !app.paused && !app.settingsOpen && s &&
      (s.sandbox ? performance.now() - c.since < 25000 : s.waveIndex < 0 && s.phase === "build");
    if (EE.modal.shown(c.el) !== show) EE.modal.fade(c.el, show, !show && app.screen !== "game");
  }

  // ---------- Nile tutorial tips ----------

  function createTip(ui) {
    var tip = document.createElement("div");
    tip.id = "tutorial-tip";
    tip.className = "paper";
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
    // What the tip points at glows (not the battlefield itself).
    var glow = target && target.id !== "canvas-wrap" ? target : null;
    if (tipUI.glow !== glow) {
      if (tipUI.glow) tipUI.glow.classList.remove("tip-target");
      if (glow) glow.classList.add("tip-target");
      tipUI.glow = glow;
    }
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
    // Under the command bar, keep off the sidebar so the shop stays clickable.
    var sheet = $("side").getBoundingClientRect(), reach = true;
    if (side === "below" && sheet.left > window.innerWidth / 2 && x + w > sheet.left - 8) {
      x = sheet.left - w - 8;
      reach = r.left + r.width / 2 < x + w - 12;
    }
    tipUI.arrow.hidden = !reach;
    // Keep the whole tip on screen (the Upgrade button can sit near the bottom).
    y = Math.max(8, Math.min(window.innerHeight - h - 8, y));
    el.style.left = Math.round(x) + "px";
    el.style.top = Math.round(y) + "px";
    el.dataset.side = side;
    var a = tipUI.arrow.style;
    if (side === "left") { a.left = ""; a.top = Math.round(Math.max(12, Math.min(h - 24, r.top + Math.min(r.height, 60) / 2 - y))) + "px"; }
    else if (side === "below") { a.top = ""; a.left = Math.round(Math.max(12, Math.min(w - 24, r.left + r.width / 2 - x - 8))) + "px"; }
  }

  function buildShop(ui) {
    var types = EE.towers.TOWER_TYPES;
    ui.els.shop.innerHTML = "";
    Object.keys(types).forEach(function (id) {
      var info = C.shopInfo(id);
      var b = el("button", "shop-item" + (types[id].unique ? " grand" : ""));
      b.type = "button";
      b.dataset.type = id;
      b.setAttribute("aria-label", info.name + ", £" + info.cost + ", key " + info.key);
      b.appendChild(A.portraitEl("tower", id, 1));
      var text = el("span", "shop-text");
      text.appendChild(el("span", "shop-name", info.name));
      text.appendChild(el("span", "shop-meta", info.meta));
      b.appendChild(text);
      var right = el("span", "shop-right");
      var cost = el("span", "shop-cost");
      cost.innerHTML = A.art("coin");
      cost.appendChild(el("span", "", "£" + info.cost));
      right.appendChild(cost);
      right.appendChild(el("span", "key", info.key));
      b.appendChild(right);
      var lock = el("span", "shop-lock");
      lock.innerHTML = A.icon("lock");
      b.appendChild(lock);
      T.attach(b, function () {
        var s = ui.app.state, locked = C.isTypeLocked(s, id), poor = s.money < info.cost;
        return { title: info.name, key: info.key, text: info.blurb,
          rows: [["Cost", "£" + info.cost]].concat(info.stats),
          note: locked ? "Unlocked by winning The Nile." : poor ? "£" + (info.cost - s.money) + " more prize money needed." : "", warn: locked || poor };
      });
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
      if (ev.target && ev.key !== "Escape" && (ev.target.tagName === "INPUT" || ev.target.tagName === "SELECT")) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      var app = ui.app;
      if (app.settingsOpen) { if (ev.key === "Escape") EE.screens.openSettings(app, false); return; }
      if (EE.screens.sandboxPickOpen()) { if (ev.key === "Escape") EE.screens.openSandboxPick(false); return; }
      if (app.screen === "title" && (ev.key === "Enter" || ev.key === " ")) {
        if (ev.target.closest && ev.target.closest("button")) return; // the focused button answers
        ev.preventDefault(); app.showScreen("select"); return;
      }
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

  // Which icon stands beside each number (labels from controls.js and sandbox.js).
  var STAT_ICONS = {
    Range: "range", Damage: "damage", "Damage per shot": "damage", Reload: "glass", Splash: "splash", Slows: "slow", "Slows ships": "slow",
    Raiders: "raider", Launch: "glass", "Launches every": "glass", Fireships: "count", Ram: "ram", "Ram damage": "ram", Fire: "fire",
    Spreads: "splash", Boost: "boost", "Damage dealt": "shots", "Ships sunk": "sunk", "Damage a second": "rate"
  };

  // "0.9 tiles" and "1.05 tiles" read better as "0.9" to "1.05 tiles", and
  // "every 5s", "every 3.6s" as "every 5s" to "3.6s": drops the words that both
  // share at the end from the first, and at the start from the second.
  function trimPair(now, next) {
    var a = now.split(" "), b = next.split(" ");
    while (a.length > 1 && b.length > 1 && a[a.length - 1] === b[b.length - 1]) { a.pop(); b.pop(); }
    var ended = a.length, head = 0;
    while (head < a.length - 1 && head < b.length - 1 && a[head] === b[head]) head++;
    return [now.split(" ").slice(0, ended).join(" "), next.split(" ").slice(head).join(" ")];
  }

  // The rows to show: [{ key, label, value, next, note }]. next is the value
  // after an upgrade when that changes it (a row the upgrade adds has no value).
  function panelRows(state, t, info) {
    var now, next;
    if (state.sandbox) {
      var up = C.nextTower(t);
      now = EE.sandbox.towerStats(state, t);
      next = up ? EE.sandbox.towerStats(state, up) : [];
    } else {
      var toRow = function (r) { return { key: r[0], label: r[0], value: r[1] }; };
      now = info.stats.map(toRow);
      next = info.nextStats.map(toRow);
    }
    var rows = now.map(function (r) {
      var n = next.find(function (x) { return x.key === r.key; });
      var pair = n && n.value !== r.value ? trimPair(r.value, n.value) : [r.value, ""];
      return { key: r.key, label: r.label, value: pair[0], note: r.note, next: pair[1] };
    });
    next.forEach(function (n) {
      if (!now.some(function (r) { return r.key === n.key; })) rows.push({ key: n.key, label: n.label, value: "", next: n.value });
    });
    return rows;
  }

  function renderPanel(ui) {
    var state = ui.app.state;
    var t = ui.view.selectedId && state.towers.find(function (x) { return x.id === ui.view.selectedId; });
    var p = ui.els.panel;
    ui.els.side.classList.toggle("has-battery", !!t);
    if (!t) { if (ui.view.selectedId) ui.view.selectedId = null; p.hidden = true; ui.lastPanel = ""; ui.panel = null; return; }
    var info = C.towerInfo(state, t);
    var ended = state.phase === "won" || state.phase === "lost";
    var key = [t.id, info.level, ended, !!state.sandbox].join("|");
    if (key !== ui.lastPanel) {
      var levelled = ui.panel && ui.panel.id === t.id && info.level > ui.panel.level;
      ui.lastPanel = key;
      buildPanel(ui, state, t, info, ended);
      p.classList.remove("levelled");
      if (levelled) { void p.offsetWidth; p.classList.add("levelled"); }
    }
    updatePanel(ui, state, t, info, ended);
  }

  // Builds the panel for a battery and level. What changes while it is open
  // (money, boosts, the log, the aim) is only written into it by updatePanel,
  // so a button is never swapped out from under the pointer.
  function buildPanel(ui, state, t, info, ended) {
    var p = ui.els.panel, P = ui.panel = { id: t.id, level: info.level, values: {}, log: null, modes: {}, key: "" };
    var fires = !info.stats.some(function (r) { return r[0] === "Boost"; });
    p.innerHTML = "";
    p.hidden = false;

    var head = el("div", "panel-head");
    head.appendChild(A.portraitEl("tower", t.type, info.level));
    var title = el("div", "panel-title");
    title.appendChild(el("h3", "", info.name));
    var lv = el("div", "levels");
    for (var i = 1; i <= Math.max(info.maxLevel, info.level); i++) {
      var pip = el("span", "pip" + (i <= info.level ? " on" : ""));
      pip.innerHTML = A.art("star");
      lv.appendChild(pip);
    }
    lv.appendChild(el("span", "level-text", "Level " + info.level));
    title.appendChild(lv);
    head.appendChild(title);
    var close = el("button", "panel-close");
    close.type = "button";
    close.innerHTML = A.icon("close");
    close.setAttribute("aria-label", "Close (Esc)");
    T.attach(close, function () { return { title: "Close", key: "Esc" }; });
    close.addEventListener("click", function () { cancel(ui); });
    head.appendChild(close);
    p.appendChild(head);
    if (info.blurb) p.appendChild(el("p", "blurb", info.blurb));

    var stats = el("dl", "panel-stats");
    panelRows(state, t, info).forEach(function (row) {
      var dt = el("dt", "");
      dt.innerHTML = A.icon(STAT_ICONS[row.label] || "aim");
      dt.appendChild(document.createTextNode(row.label));
      var dd = el("dd", "");
      var v = { now: dd.appendChild(el("span", "now")), next: dd.appendChild(el("span", "next")), note: "" };
      P.values[row.key] = v;
      if (state.sandbox) T.attach(dd, function () { return v.note ? { title: row.label, text: "* With the " + v.note } : null; });
      stats.appendChild(dt); stats.appendChild(dd);
    });
    p.appendChild(stats);

    // Ship's Log: this battery's record (the sandbox lists it above).
    if (!fires) P.boost = p.appendChild(el("p", "boost-note"));
    else if (!state.sandbox) {
      p.appendChild(el("div", "panel-label", "Ship's Log"));
      var log = el("dl", "ships-log");
      P.log = {};
      [["sunk", "Ships sunk"], ["damage", "Damage"], ["shots", "Shots fired"], ["perShot", "Per shot"]].forEach(function (row) {
        var cell = log.appendChild(el("div", ""));
        P.log[row[0]] = cell.appendChild(el("dd", ""));
        cell.appendChild(el("dt", "", row[1]));
      });
      p.appendChild(log);
    }

    if (info.modes.length) {
      p.appendChild(el("div", "panel-label", "Aim at"));
      var modes = el("div", "modes");
      info.modes.forEach(function (m) {
        var b = P.modes[m] = el("button", "mode", MODE_LABELS[m] || m);
        b.type = "button";
        T.attach(b, function () { return { title: "Aim at: " + (MODE_LABELS[m] || m), text: MODE_TIPS[m] || "" }; });
        b.addEventListener("click", function () { C.setTargetMode(state, t, m); });
        modes.appendChild(b);
      });
      p.appendChild(modes);
    }

    var actions = el("div", "panel-actions");
    if (info.maxLevel > 1) {
      var up = P.up = el("button", "upgrade");
      up.type = "button";
      up.innerHTML = (info.upgradable ? A.icon("up") : A.art("star")) + '<span class="up-main"></span><span class="up-cost"></span>';
      up.querySelector(".up-main").textContent = info.upgradable ? "Upgrade" : "Fully upgraded";
      if (info.upgradable) {
        if (state.sandbox) up.lastChild.textContent = "free";
        else { up.lastChild.innerHTML = A.art("coin"); up.lastChild.appendChild(document.createTextNode("£" + info.upgradeCost)); }
      }
      T.attach(up, function () {
        var i2 = C.towerInfo(state, t);
        if (!i2.upgradable) return { title: "Fully upgraded", text: "This battery is at its highest level." };
        return { title: "Upgrade to level " + (i2.level + 1),
          rows: panelRows(state, t, i2).filter(function (r) { return r.next; }).map(function (r) { return [r.label, r.value, r.next]; }),
          note: i2.affordable ? "" : "Not enough prize money.", warn: true };
      });
      up.addEventListener("click", function () {
        if (!ui.app.rules().upgradeTower(state, t.id)) flash(ui, "Not enough prize money.");
      });
      actions.appendChild(up);
    }
    var sell = el("button", "sell");
    sell.type = "button";
    sell.textContent = state.sandbox ? "Sell" : "Sell £" + info.refund;
    sell.disabled = ended;
    T.attach(sell, function () { return { title: "Sell this battery", text: state.sandbox ? "Sandbox: sold batteries refund everything." : "Returns 70% of what you spent.", rows: state.sandbox ? [] : [["You get", "£" + C.towerInfo(state, t).refund]] }; });
    sell.addEventListener("click", function () {
      ui.app.rules().sellTower(state, t.id);
      cancel(ui);
    });
    actions.appendChild(sell);
    p.appendChild(actions);
    T.prune();
  }

  function setText(e, text) { if (e.textContent !== text) e.textContent = text; }

  function updatePanel(ui, state, t, info, ended) {
    var P = ui.panel;
    if (!P) return;
    panelRows(state, t, info).forEach(function (r) {
      var v = P.values[r.key];
      if (!v) return;
      setText(v.now, r.value); setText(v.next, r.next);
      v.note = r.note || "";
      v.now.parentNode.classList.toggle("noted", !!v.note);
    });
    if (P.log) Object.keys(P.log).forEach(function (k) { setText(P.log[k], String(info.log[k])); });
    if (P.boost) {
      var n = boostCount(state, t);
      setText(P.boost, n ? "Boosting " + n + " batter" + (n === 1 ? "y" : "ies") + " in range." : "No batteries in range yet. Build batteries inside its ring.");
    }
    Object.keys(P.modes).forEach(function (m) {
      P.modes[m].classList.toggle("active", m === info.targetMode);
      P.modes[m].setAttribute("aria-pressed", m === info.targetMode ? "true" : "false");
    });
    if (P.up) {
      P.up.disabled = !info.upgradable || !info.affordable || ended;
      P.up.classList.toggle("poor", info.upgradable && !info.affordable);
      P.up.classList.toggle("done", !info.upgradable);
    }
  }

  // ---------- sandbox: Send ships, Clear the sea, Reset map ----------

  function buildSandboxPanel(ui) {
    var box = ui.els.sandbox;
    if (!box || !EE.sandbox) return;
    box.innerHTML = "";
    box.appendChild(el("h2", "", "Send ships"));
    var ships = el("div", "sb-ships");
    Object.keys(EE.enemies.ENEMY_TYPES).forEach(function (type) {
      var def = EE.enemies.ENEMY_TYPES[type];
      var b = el("button", "sb-ship");
      b.type = "button";
      b.dataset.ship = type;
      b.setAttribute("aria-label", def.name);
      T.attach(b, function () { return { title: def.name, text: C.SHIP_NOTES ? C.SHIP_NOTES[type] || "" : "" }; });
      b.appendChild(el("span", "portrait portrait-ship"));
      b.appendChild(el("span", "sb-name", def.name === "Ship of the line" ? "Ship of line" : def.name));
      b.addEventListener("click", function () { ui.sb.type = type; markSandbox(ui); });
      ships.appendChild(b);
    });
    box.appendChild(ships);
    var row = el("div", "sb-row");
    var seg = el("div", "sb-count");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "How many ships");
    EE.sandbox.SHIP_COUNTS.forEach(function (n) {
      var b = el("button", "count-btn", String(n));
      b.type = "button";
      b.dataset.count = n;
      b.setAttribute("role", "radio");
      T.attach(b, function () { return { title: "Send " + n + (n === 1 ? " ship" : " ships") + " at a time" }; });
      b.addEventListener("click", function () { ui.sb.count = n; markSandbox(ui); });
      seg.appendChild(b);
    });
    row.appendChild(seg);
    var send = ui.sb.send = el("button", "crimson sb-send", "Send");
    send.type = "button";
    T.attach(send, function () { return { title: "Send " + ui.sb.count + " × " + EE.enemies.ENEMY_TYPES[ui.sb.type].name, text: "They sail in from the start of the channel." }; });
    send.addEventListener("click", function () {
      var s = ui.app.state;
      if (!s || !s.sandbox) return;
      EE.sandbox.sendShips(s, ui.sb.type, ui.sb.count);
    });
    row.appendChild(send);
    box.appendChild(row);
    var tally = el("dl", "sb-note");
    ui.sb.note = {};
    [["afloat", "Afloat"], ["waiting", "Waiting"], ["sunk", "Sunk"]].forEach(function (r) {
      var cell = tally.appendChild(el("div", ""));
      ui.sb.note[r[0]] = cell.appendChild(el("dd", "", "0"));
      cell.appendChild(el("dt", "", r[1]));
    });
    box.appendChild(tally);
    var tools = el("div", "sb-row sb-tools");
    var clear = el("button", "quiet");
    clear.type = "button";
    clear.innerHTML = A.icon("sweep") + "<span>Clear the sea</span>";
    T.attach(clear, function () { return { title: "Clear the sea", text: "Remove every ship." }; });
    clear.addEventListener("click", function () { if (ui.app.state.sandbox) EE.sandbox.clearSea(ui.app.state); });
    var reset = el("button", "quiet danger");
    reset.type = "button";
    reset.innerHTML = A.icon("reset") + "<span>Reset map</span>";
    T.attach(reset, function () { return { title: "Reset map", text: "Remove every battery." }; });
    reset.addEventListener("click", function () { if (ui.app.state.sandbox) { EE.sandbox.resetMap(ui.app.state); cancel(ui); } });
    tools.appendChild(clear);
    tools.appendChild(reset);
    box.appendChild(tools);
    markSandbox(ui);
  }

  function markSandbox(ui) {
    var box = ui.els.sandbox;
    if (!box) return;
    box.querySelectorAll(".sb-ship").forEach(function (b) {
      var on = b.dataset.ship === ui.sb.type;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    box.querySelectorAll(".sb-count .count-btn").forEach(function (b) {
      var on = Number(b.dataset.count) === ui.sb.count;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
  }

  function updateSandboxPanel(ui) {
    var s = ui.app.state, box = ui.els.sandbox;
    if (!box) return;
    if (box.hidden === !!s.sandbox) box.hidden = !s.sandbox;
    if (!s.sandbox || !ui.sb.note) return;
    if (!ui.sb.pictured) { // the portraits wait until the sandbox is first opened
      ui.sb.pictured = true;
      box.querySelectorAll(".sb-ship").forEach(function (b) { b.replaceChild(A.portraitEl("ship", b.dataset.ship), b.firstChild); });
    }
    setText(ui.sb.note.afloat, String(s.enemies.length));
    setText(ui.sb.note.waiting, String(s.sendQueue.length));
    setText(ui.sb.note.sunk, String(s.shipsSunk));
  }

  // A semaphore's panel says how many batteries it is boosting.
  function boostCount(state, t) {
    if (typeof EE.game.boostLinks !== "function") return 0;
    return EE.game.boostLinks(state).filter(function (l) { return l.from === t; }).length;
  }
  // ---------- next wave ----------

  // The approaching fleet: always the next wave, so the section keeps its
  // place and size while a wave is being fought.
  function renderNextWave(ui) {
    var s = ui.app.state;
    var key = s.battleId + "|" + s.waveIndex + "|" + !!s.sandbox;
    if (key === ui.lastPreview) return;
    ui.lastPreview = key;
    var box = ui.els.nextWave;
    box.innerHTML = "";
    box.hidden = !!s.sandbox;
    if (s.sandbox) return;
    var preview = C.wavePreview(s, EE.enemies, EE.waves);
    var last = s.waveIndex + 2 >= s.waves.length;
    var head = el("div", "fleet-head");
    head.appendChild(el("h2", "", "Approaching fleet"));
    if (preview.length) head.appendChild(el("span", "fleet-wave" + (last ? " last" : ""), (last ? "Final wave " : "Wave ") + (s.waveIndex + 2)));
    box.appendChild(head);
    if (!preview.length) { box.appendChild(el("p", "fleet-none", "No more sails on the horizon. This is the last of them.")); return; }
    var list = el("ul", "wave-list n" + preview.length);
    preview.forEach(function (p) {
      var li = el("li", (p.boss ? "boss" : "") + (p.boss || p.raider || p.lives > 1 ? " danger" : ""));
      li.appendChild(A.portraitEl("ship", p.type));
      li.appendChild(el("span", "count", "×" + p.count));
      var name = p.flotillas ? p.name + "s" : p.name === "Ship of the line" && p.count > 1 ? "Ships of the line" : p.count > 1 ? p.name + "s" : p.name;
      li.appendChild(el("span", "ship-name", name));
      var sub = p.flotillas ? "in " + p.flotillas + " flotilla" + (p.flotillas > 1 ? "s" : "") : p.raider ? "cuts the shallows" : p.lives > 1 ? "costs " + p.lives + " lives" : "";
      if (sub) li.appendChild(el("span", "ship-sub", sub));
      T.attach(li, function () { return { title: p.name, text: p.note, rows: [["Coming", String(p.count)], ["Prize money", "£" + p.reward + " each"], ["Lives if it escapes", String(p.lives)]] }; });
      list.appendChild(li);
    });
    box.appendChild(list);
    T.prune();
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
    b.classList.toggle("charging", !st.active && !st.ready);
    // The bar drains while the signal flies, then fills as it recharges.
    b.style.setProperty("--charge", (st.active ? st.remaining / EE.game.SIGNAL_DURATION : st.charge).toFixed(3));
    b.style.setProperty("--hoist", (st.active || st.ready ? 1 : st.charge).toFixed(3));
    setText(ui.els.signalText, st.active ? "Flying: " + Math.ceil(st.remaining) + "s" : st.ready ? "Ready to hoist" : ended ? "Battle over" : "Recharging " + Math.round(st.charge * 100) + "%");
    var was = ui.signalWas;
    ui.signalWas = st.active ? "active" : st.ready ? "ready" : "charging";
    if (was && was !== ui.signalWas) {
      b.classList.toggle("just-ready", ui.signalWas === "ready");
      b.classList.toggle("just-raised", ui.signalWas === "active");
    }
  }

  function update(ui) {
    var s = ui.app.state, app = ui.app;
    if (!s) return;
    updateControlsTip(ui);
    var early = !!(EE.game.canCallEarly && EE.game.canCallEarly(s));
    var key = [s.battleId, s.sandbox, s.money, s.lives, s.waveIndex, s.phase, early, app.paused, app.speed, ui.view.buildType].join("|");
    if (key !== ui.lastHud) {
      ui.lastHud = key;
      ui.els.battle.textContent = s.map.name || (EE.map.BATTLES[s.battleId] || {}).name || "";
      ui.els.place.textContent = EE.screens.placeAndYear(s.battleId);
      ui.els.badge.hidden = !s.sandbox;
      var was = ui.was;
      ui.was = { money: s.money, lives: s.lives, wave: s.waveIndex };
      if (was && !s.sandbox) {
        if (s.money !== was.money) pulse(ui.els.moneyStat, s.money > was.money ? "gain" : "spend");
        if (s.lives < was.lives) pulse(ui.els.livesStat, "loss");
        if (s.waveIndex !== was.wave) pulse(ui.els.waveStat, "gain");
      }
      ui.els.money.textContent = isFinite(s.money) ? "£" + s.money : "∞";
      ui.els.lives.textContent = isFinite(s.lives) ? s.lives : "∞";
      ui.els.waveStat.hidden = !!s.sandbox;
      ui.els.start.hidden = !!s.sandbox;
      ui.els.game.classList.toggle("sandbox", !!s.sandbox);
      ui.els.livesStat.classList.toggle("low", s.lives <= 5);
      ui.els.wave.textContent = Math.max(0, s.waveIndex + 1) + " / " + s.waves.length;
      ui.els.pips.innerHTML = s.waves.map(function (w, i) { return '<i class="' + (i < s.waveIndex || (i === s.waveIndex && s.phase !== "wave") ? "done" : i === s.waveIndex ? "now" : "") + '"></i>'; }).join("");
      var ended = s.phase === "won" || s.phase === "lost";
      ui.els.start.disabled = !(early || (s.phase === "build" && EE.game.hasNextWave(s))) || app.paused;
      ui.els.startMain.textContent = s.waveIndex < 0 ? "Start wave" : "Next wave";
      ui.els.startSub.textContent = early ? "+£" + EE.game.earlyReward(s) + " early" : !EE.game.hasNextWave(s) ? "Final wave" : s.phase === "wave" ? "Wave sailing in" : "Wave " + (s.waveIndex + 2);
      ui.els.start.classList.toggle("early", early);
      ui.els.pause.classList.toggle("paused", app.paused);
      ui.els.pause.setAttribute("aria-label", (app.paused ? "Resume" : "Pause") + " (Space)");
      ui.els.pause.disabled = ended;
      ui.els.speedText.textContent = app.speed + "×";
      ui.els.speed.setAttribute("aria-label", "Game speed " + app.speed + "× (F)");
      ui.els.speed.classList.toggle("active", app.speed > 1);
      Array.prototype.forEach.call(ui.els.shop.children, function (b) {
        var def = EE.towers.TOWER_TYPES[b.dataset.type];
        var locked = C.isTypeLocked(s, b.dataset.type);
        b.classList.toggle("active", ui.view.buildType === b.dataset.type);
        b.setAttribute("aria-pressed", ui.view.buildType === b.dataset.type ? "true" : "false");
        b.classList.toggle("poor", !locked && s.money < def.cost);
        if (b.classList.toggle("locked", locked)) b.querySelector(".shop-meta").textContent = "Win The Nile to unlock";
        b.disabled = ended;
      });
      ui.els.canvases.forEach(function (cv) { if (cv) cv.classList.toggle("building", !!ui.view.buildType); });
    }
    updateSignal(ui);
    updateSandboxPanel(ui);
    renderPanel(ui);
    renderNextWave(ui);
    updateTip(ui);
    T.tick();
    if (performance.now() > ui.hintUntil) {
      var h = defaultHint(ui);
      if (h !== ui.hintText || ui.els.hint.classList.contains("warn")) {
        ui.hintText = h; ui.els.hint.textContent = h; ui.els.hint.classList.remove("warn");
      }
    }
  }

  function reset(ui) {
    ui.view.buildType = null; ui.view.selectedId = null; ui.view.hover = null;
    ui.was = null; ui.signalWas = ""; ui.panel = null;
    ui.els.signal.classList.remove("just-ready", "just-raised");
    ui.lastHud = ""; ui.lastPanel = ""; ui.lastPreview = ""; ui.hintUntil = 0;
    buildShop(ui);
    markSandbox(ui);
    restartTutorial(ui);
    if (ui.ctip) { ui.ctip.closed = false; ui.ctip.since = performance.now(); }
  }

  var api = { createUI: createUI, update: update, reset: reset, pickBuild: pickBuild, cancel: cancel, restartTutorial: restartTutorial };
  (window.EE = window.EE || {}).ui = api;
})();
