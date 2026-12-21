// screens.js: the menus around the battle. Title, the sea-chart battle
// select, settings, the pause menu and the victory and defeat cards.
// Browser only; buttons use data-action and are handled in one place.
(function () {
  "use strict";
  var EE = window.EE;
  function $(id) { return document.getElementById(id); }

  // ---------- signal flags (decoration) ----------

  // A few flags of Popham's code, drawn with CSS: colours and a pattern.
  var FLAG_STYLES = [
    ["#c8282d", "#f4ecd6", "cross"], ["#1f3a7a", "#f4ecd6", "border"], ["#e8c547", "#1f3a7a", "diag"],
    ["#f4ecd6", "#c8282d", "quarter"], ["#1f3a7a", "#e8c547", "stripe"], ["#c8282d", "#e8c547", "diag"],
    ["#f4ecd6", "#1f3a7a", "cross"], ["#e8c547", "#c8282d", "border"], ["#1f3a7a", "#f4ecd6", "quarter"]
  ];

  // The title's hoist: cloth flags hanging from a sagging rope, drawn as SVG
  // so they stay crisp at any size. Each flag sways on its own.
  function buildTitleHoist(el) {
    var n = +el.dataset.hoist || 14, W = 640, Hh = 64, sag = 16, fw = 30, fh = 22;
    function ropeY(x) { var u = x / W; return 8 + sag * 4 * u * (1 - u); }
    var svg = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" preserveAspectRatio="xMidYMin meet" xmlns="http://www.w3.org/2000/svg">' +
      '<defs>' +
      '<clipPath id="hoist-cloth"><path d="M0 0H' + fw + 'C' + (fw - 1.5) + ' 6 ' + (fw + 1.2) + ' 13 ' + (fw - 0.6) + ' ' + fh + 'C' + (fw * 0.66) + ' ' + (fh + 1.8) + ' ' + (fw * 0.33) + ' ' + (fh - 1.6) + ' 0 ' + (fh + 0.6) + 'Z"/></clipPath>' +
      '<linearGradient id="hoist-folds" x1="0" x2="1" y1="0" y2="0.25">' +
      '<stop offset="0" stop-color="#fff" stop-opacity="0.22"/><stop offset="0.22" stop-color="#000" stop-opacity="0.18"/>' +
      '<stop offset="0.48" stop-color="#fff" stop-opacity="0.16"/><stop offset="0.72" stop-color="#000" stop-opacity="0.22"/>' +
      '<stop offset="1" stop-color="#fff" stop-opacity="0.1"/></linearGradient>' +
      '<linearGradient id="hoist-shade" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff2cc" stop-opacity="0.18"/><stop offset="1" stop-color="#000" stop-opacity="0.3"/></linearGradient>' +
      '</defs>';
    // The rope: a dark core with a lighter twist laid over it.
    var d = "M0 " + ropeY(0);
    for (var x = 16; x <= W; x += 16) d += " L" + x + " " + ropeY(x).toFixed(2);
    svg += '<path d="' + d + '" fill="none" stroke="#2a1d10" stroke-width="2.6" stroke-linecap="round"/>';
    svg += '<path d="' + d + '" fill="none" stroke="#c9a978" stroke-width="1.3" stroke-dasharray="2.4 2.2" stroke-opacity="0.75"/>';
    for (var i = 0; i < n; i++) {
      var f = FLAG_STYLES[(i * 4 + 3) % FLAG_STYLES.length], a = f[0], b = f[1];
      var cx = W * (i + 0.5) / n, top = ropeY(cx) + 1, x0 = cx - fw / 2;
      var p = "";
      if (f[2] === "cross") p = '<rect x="' + (fw * 0.38) + '" width="' + (fw * 0.24) + '" height="' + fh + '" fill="' + b + '"/><rect y="' + (fh * 0.37) + '" width="' + fw + '" height="' + (fh * 0.26) + '" fill="' + b + '"/>';
      else if (f[2] === "border") p = '<rect width="' + fw + '" height="' + fh + '" fill="' + b + '"/><rect x="' + (fw * 0.22) + '" y="' + (fh * 0.24) + '" width="' + (fw * 0.56) + '" height="' + (fh * 0.52) + '" fill="' + a + '"/>';
      else if (f[2] === "diag") p = '<path d="M' + fw + ' 0V' + fh + 'H0Z" fill="' + b + '"/>';
      else if (f[2] === "quarter") p = '<rect x="' + (fw / 2) + '" width="' + (fw / 2) + '" height="' + (fh / 2) + '" fill="' + b + '"/><rect y="' + (fh / 2) + '" width="' + (fw / 2) + '" height="' + (fh / 2 + 2) + '" fill="' + b + '"/>';
      else p = '<rect x="' + (fw * 0.34) + '" width="' + (fw * 0.32) + '" height="' + (fh + 2) + '" fill="' + b + '"/>';
      svg += '<g transform="translate(' + x0.toFixed(1) + ' ' + top.toFixed(1) + ')"><g class="hoist-flag" style="animation-delay:' + (-(i * 0.37) % 3).toFixed(2) + 's;animation-duration:' + (2.6 + (i % 4) * 0.35).toFixed(2) + 's">' +
        '<g clip-path="url(#hoist-cloth)"><rect width="' + fw + '" height="' + (fh + 2) + '" fill="' + a + '"/>' + p +
        '<rect width="' + fw + '" height="' + (fh + 2) + '" fill="url(#hoist-folds)"/><rect width="' + fw + '" height="' + (fh + 2) + '" fill="url(#hoist-shade)"/></g>' +
        '<line x1="3" y1="-1.5" x2="3" y2="1" stroke="#2a1d10" stroke-width="1.2"/><line x1="' + (fw - 3) + '" y1="-1.5" x2="' + (fw - 3) + '" y2="1" stroke="#2a1d10" stroke-width="1.2"/>' +
        '</g></g>';
    }
    el.innerHTML = svg + "</svg>";
  }

  function starsHTML(n, max) {
    var s = "";
    for (var i = 0; i < (max || 3); i++) s += '<span class="star' + (i < n ? " on" : "") + '">' + (EE.hudart ? EE.hudart.art("star") : "★") + "</span>";
    return s;
  }

  // ---------- settings ----------

  function audio() { return EE.audio || null; }

  var CHANNEL_ICONS = { master: "bell", music: "lyre", sfx: "cannon", ambience: "surf" };
  var CHANNEL_LABELS = { master: "Master", music: "Music", sfx: "Sound effects", ambience: "Ambience" };

  function channels() {
    var a = audio();
    return a && Array.isArray(a.CHANNELS) && a.CHANNELS.length ? a.CHANNELS : ["master"];
  }

  // One slider per audio channel (just "Volume" before the channels exist).
  function buildVolumeRows() {
    var box = $("set-volumes");
    box.innerHTML = "";
    channels().forEach(function (ch) {
      var row = document.createElement("label");
      row.className = "set-row slider-row";
      row.innerHTML = EE.hudart.icon(CHANNEL_ICONS[ch] || "bell") +
        '<span class="set-label"></span><input type="range" class="slider" min="0" max="100" step="1"><output></output>';
      var label = channels().length > 1 ? (CHANNEL_LABELS[ch] || ch) : "Volume";
      row.querySelector(".set-label").textContent = label;
      var input = row.querySelector("input");
      input.dataset.channel = ch;
      input.setAttribute("aria-label", label + " volume");
      input.addEventListener("input", function () {
        var a = audio(), v = Number(this.value) / 100;
        if (a && a.setVolume) a.setVolume(v, ch === "master" ? undefined : ch);
        if (a && a.setMuted && v > 0 && a.isMuted && a.isMuted()) a.setMuted(false);
        refreshSettings();
      });
      box.appendChild(row);
    });
  }

  function refreshSettings() {
    var a = audio(), mute = $("set-mute");
    Array.prototype.forEach.call($("set-volumes").querySelectorAll("input"), function (input) {
      var ch = input.dataset.channel;
      var v = a && a.getVolume ? a.getVolume(ch === "master" ? undefined : ch) : 0.7;
      if (typeof v !== "number" || isNaN(v)) v = 0.7;
      input.value = Math.round(v * 100);
      input.style.setProperty("--v", v); // how far the gold runs
      input.nextElementSibling.textContent = Math.round(v * 100) + "%";
      input.disabled = !a;
    });
    mute.checked = !!(a && a.isMuted && a.isMuted());
    mute.disabled = !a;
    $("set-volumes").classList.toggle("muted", mute.checked);
    $("set-note").textContent = a ? "Settings are saved for next time." : "Sound is not fitted to this ship yet.";
    var mb = $("btn-mute");
    if (mb) { mb.classList.toggle("off", !!(a && a.isMuted && a.isMuted())); mb.disabled = !a; }

    // Graphics: only the 3D view has a quality setting.
    var has3d = !!(EE.render && EE.render.want3d && EE.render.want3d());
    var q = EE.render3d ? EE.render3d.loadQuality() : "high";
    Array.prototype.forEach.call(document.querySelectorAll("[data-quality]"), function (b) {
      var on = b.dataset.quality === q;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1; // one stop for Tab; the arrows move between them
      b.disabled = !has3d;
    });
    $("set-quality-note").textContent = has3d
      ? (q === "high" ? "Shadows and soft light. Choose Low on slower computers." : "No shadows, fewer details: smoother on slower computers.")
      : "This computer can't show the 3D view, so the flat chart view is used.";
    var tut = $("set-tutorial");
    tut.checked = !!(EE.tutorial && EE.tutorial.isEnabled());
    tut.disabled = !EE.tutorial;
  }

  function setQuality(app, q) {
    if (!EE.render3d) return;
    EE.render3d.saveQuality(q);
    // Rebuild the battle's 3D view at once; the battle itself carries on.
    if (app.renderer && app.renderer.kind === "3d" && app.state) {
      app.renderer = EE.render.createRenderer(document.getElementById("canvas-wrap"), app.state.map, app.renderer);
    }
    if (EE.title3d && EE.title3d.setQuality) EE.title3d.setQuality(q);
    refreshSettings();
  }

  // ---------- end of battle and pause ----------

  function placeAndYear(id) {
    var b = EE.controls.battleList().find(function (x) { return x.id === id; });
    return b ? b.place.charAt(0).toUpperCase() + b.place.slice(1) + ", " + b.year : "";
  }

  function renderEnd(app) {
    var r = app.lastResult, s = app.state;
    if (!r) return;
    $("end-office").textContent = r.won ? "Dispatch from the Admiralty" : "Report to the Admiralty";
    $("end-where").textContent = r.battleName + " \u00b7 " + placeAndYear(app.battleId);
    var won = r.won;
    $("end-title").textContent = won ? "Victory!" : "Defeat";
    $("end-card").classList.toggle("won", won);
    $("end-card").classList.toggle("lost", !won);
    $("end-stars").innerHTML = won ? starsHTML(r.stars) : "";
    $("end-text").textContent = won
      ? "The enemy fleet is broken at " + r.battleName + ". " + s.shipsSunk + " ships sunk, " + s.lives + " of " + EE.game.START_LIVES + " lives left."
      : "Too many ships slipped past the line at " + r.battleName + ". " + s.shipsSunk + " ships sunk by wave " + Math.max(1, s.waveIndex + 1) + " of " + s.waves.length + ".";
    var next = r.nextId && EE.controls.battleList().find(function (b) { return b.id === r.nextId; });
    var canNext = !!(won && next && next.unlocked);
    $("btn-next-battle").hidden = !canNext;
    $("end-unlock").textContent = canNext && r.newUnlock ? "New orders: " + next.name + " is unlocked." : (won && !next ? "Every battle won. England's thanks!" : "");
  }

  function renderOverlay(app) {
    var phase = app.state && app.state.phase;
    var ended = phase === "won" || phase === "lost";
    var show = app.screen === "game" && (ended || app.paused);
    EE.modal.fade($("overlay"), show, app.screen !== "game");
    if (!show) return; // the card keeps its words while it fades
    $("pause-menu").hidden = ended;
    $("end-card").hidden = !ended;
    if (!ended) $("pause-where").textContent = ((EE.map.BATTLES[app.battleId] || {}).name || "") + (app.sandbox ? " \u00b7 Sandbox" : " \u00b7 " + placeAndYear(app.battleId));
    if (ended) renderEnd(app);
  }

  // ---------- switching screens ----------

  function show(app, name) {
    app.screen = name;
    ["title", "select", "game"].forEach(function (n) { $("screen-" + n).hidden = n !== name; });
    if ($("app")) $("app").classList.toggle("in-battle", name === "game");
    if (EE.chartdesk) { if (name === "select") EE.chartdesk.open(app); else EE.chartdesk.close(); }
    openSandboxPick(false);
    if (EE.tooltips) EE.tooltips.hide();
    var tip = $("tutorial-tip");
    if (tip && name !== "game") tip.hidden = true;
    if (EE.title3d) { if (name === "title") EE.title3d.start($("title3d")); else EE.title3d.stop(); }
    if (EE.audio && typeof EE.audio.onScreen === "function") { try { EE.audio.onScreen(name); } catch (e) { /* keep going */ } }
    renderOverlay(app);
  }

  // The sandbox's map picker, over the title or the chart: every map, locked
  // or not. The plates are stills of the real maps (previews.js).
  var stopPreviews = null;

  function sandboxPickOpen() { return EE.modal.isOpen($("sandbox-pick")); }

  function openSandboxPick(open) {
    var box = $("sandbox-pick");
    if (stopPreviews) { stopPreviews(); stopPreviews = null; }
    if (!open) { EE.modal.close(box); return; }
    if (sandboxPickOpen()) return;
    var maps = $("sandbox-maps"), list = EE.controls.battleList().filter(function (b) { return b.available; });
    maps.innerHTML = "";
    list.forEach(function (b) { maps.appendChild(mapPlate(b)); });
    EE.modal.open(box, { focus: maps.firstChild });
    paintDocument();
    stopPreviews = EE.previews.load(list.map(function (b) { return b.id; }), function (id, url) {
      var plate = maps.querySelector('[data-sandbox="' + id + '"]');
      if (!plate) return;
      plate.querySelector("img").src = url;
      plate.classList.add("drawn");
    });
  }

  function mapPlate(b) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "map-plate";
    btn.dataset.sandbox = b.id;
    btn.innerHTML = '<span class="map-view">' + EE.hudart.icon("compass") + '<img alt="" draggable="false"><span class="map-mark">' + EE.hudart.icon("anchor") + "</span></span>" +
      '<strong class="map-name"></strong><em class="map-place"></em>';
    btn.querySelector(".map-name").textContent = b.name;
    btn.querySelector(".map-place").textContent = placeAndYear(b.id).replace(/^Off /, "");
    return btn;
  }

  function paintDocument() {
    var cv = document.querySelector("#sandbox-pick .document-paper"), doc = cv.parentNode;
    EE.chartdesk.paintDispatch(cv, doc.offsetWidth, doc.offsetHeight, Math.min(window.devicePixelRatio || 1, 2), doc.offsetWidth > doc.offsetHeight);
  }

  function openSettings(app, open) {
    app.settingsOpen = open;
    if (!open) { EE.modal.close($("settings")); return; }
    refreshSettings();
    EE.modal.open($("settings"));
  }

  function createScreens(app) {
    document.querySelectorAll(".title-hoist[data-hoist]").forEach(buildTitleHoist);

    document.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-action], [data-battle], [data-sandbox]");
      if (!btn || btn.disabled || btn.closest(".closing")) return; // on its way out
      if (audio() && audio().play) audio().play("click");
      if (btn.dataset.battle) { app.startBattle(btn.dataset.battle); return; }
      if (btn.dataset.sandbox) { openSandboxPick(false); app.startSandbox(btn.dataset.sandbox); return; }
      switch (btn.dataset.action) {
        case "to-title": app.showScreen("title"); break;
        case "sandbox-open": openSandboxPick(true); break;
        case "title-sandbox": openSandboxPick(true); break;
        case "sandbox-close": openSandboxPick(false); break;
        case "to-select": app.quitToChart(); break;
        case "to-settings": openSettings(app, true); break;
        case "close-settings": openSettings(app, false); break;
        case "reset-camera": if (app.renderer) EE.render.resetCamera(app.renderer); break;
        case "resume": app.setPaused(false); break;
        case "restart": app.restart(); break;
        case "next-battle": if (app.lastResult && app.lastResult.nextId) app.startBattle(app.lastResult.nextId); break;
      }
    });

    // A click on the dark beside a panel closes it.
    $("settings").addEventListener("click", function (ev) { if (ev.target.id === "settings") openSettings(app, false); });
    $("sandbox-pick").addEventListener("click", function (ev) { if (ev.target.id === "sandbox-pick") openSandboxPick(false); });
    window.addEventListener("resize", function () { if (sandboxPickOpen()) paintDocument(); });
    EE.tooltips.attach($("title-sandbox"), function () { return { title: "Sandbox", text: "Try every battery and upgrade freely, on any map." }; }, "above");
    buildVolumeRows();
    document.querySelectorAll("[data-quality]").forEach(function (b) {
      b.addEventListener("click", function () { setQuality(app, b.dataset.quality); });
      b.addEventListener("keydown", function (ev) {
        if (!/^Arrow/.test(ev.key)) return;
        ev.preventDefault();
        var other = document.querySelector('[data-quality="' + (b.dataset.quality === "low" ? "high" : "low") + '"]');
        other.click(); other.focus();
      });
    });
    $("set-tutorial").addEventListener("change", function () {
      if (!EE.tutorial) return;
      EE.tutorial.setEnabled(this.checked);
      if (app.ui && EE.ui.restartTutorial) EE.ui.restartTutorial(app.ui);
      refreshSettings();
    });
    $("set-mute").addEventListener("change", function () {
      var a = audio();
      if (a && a.setMuted) a.setMuted(this.checked);
      refreshSettings();
    });
    $("btn-mute").addEventListener("click", function () {
      var a = audio();
      if (a && a.setMuted) a.setMuted(!(a.isMuted && a.isMuted()));
      refreshSettings();
    });
    var a = audio();
    if (a && a.onChange) a.onChange(refreshSettings);
    refreshSettings();
  }

  var api = {
    createScreens: createScreens, show: show, openSettings: openSettings, openSandboxPick: openSandboxPick, sandboxPickOpen: sandboxPickOpen,
    renderOverlay: renderOverlay, placeAndYear: placeAndYear, refreshSettings: refreshSettings, starsHTML: starsHTML
  };
  (window.EE = window.EE || {}).screens = api;
})();
