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

  function flagHTML(i) {
    var f = FLAG_STYLES[i % FLAG_STYLES.length];
    return '<span class="flag flag-' + f[2] + '" style="--a:' + f[0] + ';--b:' + f[1] + '"></span>';
  }

  function fillFlags(el, count) {
    var html = "";
    for (var i = 0; i < count; i++) html += flagHTML(i * 4 + (el.id ? el.id.length : 3));
    el.innerHTML = html;
  }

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

  // ---------- sea chart ----------

  // Rough coastlines in [longitude, latitude], enough to read as Europe.
  var LAND = [
    [[-5.7, 50], [-3, 50.6], [1.4, 51.2], [1.7, 52.7], [0.2, 53.5], [-1.6, 55.6], [-2, 57.6], [-3.3, 58.6], [-5, 58.6], [-6.2, 57.5], [-5.6, 56], [-4.9, 54.8], [-3.2, 54.2], [-3.1, 53.3], [-4.6, 52.8], [-4.2, 51.6], [-5.3, 51.7]],
    [[-6, 52.1], [-6.2, 53.9], [-5.6, 54.6], [-7.3, 55.3], [-8.5, 54.4], [-10, 53.5], [-9.8, 51.6], [-8.2, 51.8]],
    [[10.5, 57.7], [8.1, 56.5], [8.6, 55], [8.8, 53.9], [7, 53.5], [4.8, 52.9], [3.6, 51.4], [1.6, 50.9], [1.5, 50.1], [-1.3, 49.6], [-1.9, 48.7], [-4.7, 48.4], [-2.2, 47.2], [-1.2, 46], [-1.4, 44.4], [-1.8, 43.4], [-4, 43.4], [-8, 43.7], [-9.3, 43], [-8.8, 41], [-9.5, 38.8], [-8.8, 37], [-7.4, 37.2], [-6.3, 36.8], [-5.6, 36], [-4.4, 36.7], [-2, 36.8], [-0.5, 38.3], [0.2, 38.8], [-0.3, 39.5], [0.9, 41], [3.2, 41.9], [3.1, 43.1], [4.8, 43.4], [6.5, 43.1], [7.5, 43.8], [8.8, 44.4], [10.2, 43.9], [11, 42.4], [12.6, 41.5], [14, 40.8], [15.7, 40], [16.2, 38.9], [15.6, 38], [16.1, 38], [17.1, 39], [18.4, 40.1], [17, 40.5], [16, 41.4], [14.9, 42], [13.6, 43.6], [12.3, 44.6], [12.5, 45.5], [13.7, 45.7], [14.5, 45.3], [15.2, 44.2], [17, 43], [18.5, 42.4], [19.5, 41.8], [19.4, 40.3], [21, 38.4], [21.7, 36.8], [23.1, 36.5], [23, 38], [24, 38.2], [22.9, 40.5], [24.4, 40.9], [26, 40.8], [26.2, 39.5], [27, 38], [28.2, 36.7], [30.6, 36.8], [32.5, 36.1], [36, 36.3], [36, 62], [30, 62], [30, 59.9], [24.3, 59.4], [23.5, 57], [21, 57], [21, 55.3], [18, 54.8], [14, 54], [12.5, 54.4], [11, 54], [10, 54.5], [9.8, 55], [10.9, 56.3], [10.3, 56.3]],
    [[5, 62], [5, 61], [5.5, 59], [7, 58], [8.5, 58.1], [10.5, 59.2], [11, 58.9], [12.5, 56.3], [13, 55.4], [14.3, 55.5], [16, 56.2], [16.6, 57.8], [16.5, 58.6], [18, 59.4], [19, 60.5], [17.5, 62]],
    [[12.6, 55.7], [12.2, 56.1], [11.1, 55.7], [11.3, 55.2], [12.1, 55], [12.5, 55.3]],
    [[-14, 27], [-9.8, 29.5], [-9.6, 31], [-8.5, 33.2], [-6.8, 34], [-6, 35.8], [-5.3, 35.9], [-2, 35.1], [0, 35.8], [3, 36.8], [8.6, 36.9], [10.3, 37.3], [11.1, 36.9], [10.4, 36], [11, 35], [10.2, 34.2], [11.2, 33.3], [13.2, 32.9], [15.2, 32.3], [15.7, 31.4], [19, 30.3], [20, 30.9], [20, 32.2], [21.5, 32.9], [23.1, 32.6], [25.1, 31.6], [29, 30.9], [30.1, 31.4], [31.9, 31.5], [36, 31.3], [36, 27]],
    [[12.4, 38], [15.6, 38.3], [15.1, 36.7], [12.6, 37.6]],
    [[8.4, 41], [9.8, 41], [9.6, 39.2], [8.6, 38.9]],
    [[9.4, 43], [9.5, 41.4], [8.6, 41.8]],
    [[23.5, 35.5], [26.3, 35.2], [24.8, 34.9]]
  ];

  // Where each battle is fought, and where its card sits on the chart.
  var CHART_SPOTS = {
    nile: { lon: 30.1, lat: 31.3, card: "above" },
    copenhagen: { lon: 12.6, lat: 55.7, card: "right" },
    trafalgar: { lon: -6.0, lat: 36.2, card: "right" }
  };
  var LON0 = -12, LON1 = 34, LAT0 = 60, LAT1 = 28;

  function project(w, h, lon, lat) {
    return { x: (lon - LON0) / (LON1 - LON0) * w, y: (LAT0 - lat) / (LAT0 - LAT1) * h };
  }

  function drawChart(canvas) {
    var dpr = window.devicePixelRatio || 1;
    var w = 900, h = 460;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Aged paper sea, darker at the edges.
    var bg = g.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, w * 0.65);
    bg.addColorStop(0, "#eedfb6"); bg.addColorStop(1, "#d2b77f");
    g.fillStyle = bg; g.fillRect(0, 0, w, h);

    // Rhumb lines from a compass point, as old charts have.
    var cx = 300, cy = 300;
    g.strokeStyle = "rgba(90, 60, 30, 0.13)"; g.lineWidth = 1;
    for (var i = 0; i < 32; i++) {
      var a = i / 32 * Math.PI * 2;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 1200, cy + Math.sin(a) * 1200); g.stroke();
    }

    // Latitude and longitude every 5 degrees, labelled in the margins.
    g.strokeStyle = "rgba(60, 40, 20, 0.25)"; g.fillStyle = "rgba(60, 40, 20, 0.6)";
    g.font = "italic 11px Georgia, serif";
    for (var lon = -10; lon <= 30; lon += 5) {
      var px = project(w, h, lon, 0).x;
      g.beginPath(); g.moveTo(px, 0); g.lineTo(px, h); g.stroke();
      g.fillText(Math.abs(lon) + "°" + (lon < 0 ? "W" : lon > 0 ? "E" : ""), px + 3, h - 16);
    }
    for (var lat = 30; lat <= 55; lat += 5) {
      var py = project(w, h, 0, lat).y;
      g.beginPath(); g.moveTo(0, py); g.lineTo(w, py); g.stroke();
      g.fillText(lat + "°N", 16, py - 3);
    }

    // Land: shallow tint, ink coast, then a fill.
    LAND.forEach(function (poly) {
      g.beginPath();
      poly.forEach(function (p, k) {
        var q = project(w, h, p[0], p[1]);
        if (k) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y);
      });
      g.closePath();
      g.save();
      g.strokeStyle = "rgba(70, 110, 120, 0.25)"; g.lineWidth = 9; g.lineJoin = "round"; g.stroke();
      g.fillStyle = "#c9ad74"; g.fill();
      g.strokeStyle = "#4a321a"; g.lineWidth = 1.3; g.stroke();
      g.restore();
    });

    // Sea names in the old style.
    g.fillStyle = "rgba(60, 40, 20, 0.55)"; g.font = "italic 15px Georgia, serif";
    [["Atlantic", -11.6, 43.6], ["Ocean", -11.6, 42.4], ["North Sea", 1.5, 56.5], ["Mediterranean Sea", 12, 34.3], ["Bay of Biscay", -7.5, 45.4]].forEach(function (t) {
      var q = project(w, h, t[1], t[2]); g.fillText(t[0], q.x, q.y);
    });

    // Nelson's course from battle to battle, in dotted red ink.
    var order = EE.controls.battleOrder();
    g.strokeStyle = "rgba(150, 30, 30, 0.7)"; g.lineWidth = 2; g.setLineDash([2, 6]); g.lineCap = "round";
    g.beginPath();
    order.forEach(function (id, k) {
      var s = CHART_SPOTS[id]; if (!s) return;
      var q = project(w, h, s.lon, s.lat);
      if (k) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y);
    });
    g.stroke(); g.setLineDash([]);

    var rose = project(w, h, -9, 32.5);
    drawCompass(g, rose.x, rose.y, 38);

    // A frame around the chart.
    g.strokeStyle = "#4a321a"; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
    g.lineWidth = 1; g.strokeRect(11, 11, w - 22, h - 22);
  }

  function drawCompass(g, x, y, r) {
    g.save(); g.translate(x, y);
    g.strokeStyle = "#4a321a"; g.lineWidth = 1;
    g.beginPath(); g.arc(0, 0, r * 0.82, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(0, 0, r * 0.74, 0, Math.PI * 2); g.stroke();
    for (var i = 0; i < 8; i++) {
      var a = i / 8 * Math.PI * 2 - Math.PI / 2, len = i % 2 ? r * 0.6 : r;
      var side = Math.PI / 2;
      [0, 1].forEach(function (half) {
        g.beginPath(); g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * len, Math.sin(a) * len);
        g.lineTo(Math.cos(a + (half ? side : -side)) * r * 0.12, Math.sin(a + (half ? side : -side)) * r * 0.12);
        g.closePath();
        g.fillStyle = half ? "#4a321a" : (i === 0 ? "#b8322a" : "#efe0bb");
        g.fill(); g.stroke();
      });
    }
    g.fillStyle = "#4a321a"; g.font = "bold 13px Georgia, serif"; g.textAlign = "center";
    g.fillText("N", 0, -r - 5);
    g.restore();
  }

  function starsHTML(n, max) {
    var s = "";
    for (var i = 0; i < (max || 3); i++) s += '<span class="star' + (i < n ? " on" : "") + '">★</span>';
    return s;
  }

  function renderMarkers(sc) {
    var box = $("chart-markers");
    box.innerHTML = "";
    var list = EE.controls.battleList(), total = 0;
    list.forEach(function (b, k) {
      total += b.stars;
      var spot = CHART_SPOTS[b.id] || { lon: LON0 + 6 + k * 10, lat: 40, card: "below" };
      var q = project(100, 100, spot.lon, spot.lat);
      var el = document.createElement("div");
      el.className = "chart-marker card-" + spot.card + (b.unlocked ? " open" : " locked");
      el.style.left = q.x + "%"; el.style.top = q.y + "%";
      var status;
      if (!b.available) status = '<span class="lock">Uncharted waters: not yet ready</span>';
      else if (!b.unlocked) status = '<span class="lock">Locked: win ' + (list[k - 1] ? list[k - 1].name : "the last battle") + ' first</span>';
      else status = '<span class="stars">' + starsHTML(b.stars) + '</span>';
      el.innerHTML =
        '<span class="pin"></span>' +
        '<button class="chart-card-btn" ' + (b.unlocked ? "" : "disabled") + ' data-battle="' + b.id + '">' +
          '<span class="b-name">' + (k + 1) + ". " + b.name + '</span>' +
          '<span class="b-place">' + (b.place || "") + (b.year ? ", " + b.year : "") + '</span>' +
          '<span class="b-note">' + b.note + '</span>' + status +
          (b.unlocked ? '<span class="b-go">' + (b.stars ? "Fight again" : "Engage!") + '</span>' : "") +
        '</button>';
      box.appendChild(el);
    });
    $("total-stars").innerHTML = '<span class="star on">★</span> ' + total + " / " + list.length * 3;
  }

  // ---------- settings ----------

  function audio() { return EE.audio || null; }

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
      row.className = "setting";
      row.innerHTML = '<span></span><input type="range" min="0" max="100" step="1"><output></output>';
      row.firstChild.textContent = channels().length > 1 ? (CHANNEL_LABELS[ch] || ch) : "Volume";
      var input = row.querySelector("input");
      input.dataset.channel = ch;
      input.setAttribute("aria-label", row.firstChild.textContent + " volume");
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
      input.nextElementSibling.textContent = Math.round(v * 100) + "%";
      input.disabled = !a;
    });
    mute.checked = !!(a && a.isMuted && a.isMuted());
    mute.disabled = !a;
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

  function renderEnd(app) {
    var r = app.lastResult, s = app.state;
    if (!r) return;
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
    var flags = $("end-flags");
    flags.className = "flag-line" + (won ? " raised" : " lowered");
    fillFlags(flags, won ? 9 : 4);
  }

  function renderOverlay(app) {
    var phase = app.state && app.state.phase;
    var ended = phase === "won" || phase === "lost";
    var show = app.screen === "game" && (ended || app.paused);
    $("overlay").hidden = !show;
    $("pause-menu").hidden = !(show && !ended);
    $("end-card").hidden = !(show && ended);
    if (show && ended) renderEnd(app);
  }

  // ---------- switching screens ----------

  function show(app, name) {
    app.screen = name;
    ["title", "select", "game"].forEach(function (n) { $("screen-" + n).hidden = n !== name; });
    if ($("app")) $("app").classList.toggle("in-battle", name === "game");
    if (name === "select") { drawChart($("chart-canvas")); renderMarkers(); }
    if (name !== "select") openSandboxPick(false);
    var tip = $("tutorial-tip");
    if (tip && name !== "game") tip.hidden = true;
    if (EE.title3d) { if (name === "title") EE.title3d.start($("title3d")); else EE.title3d.stop(); }
    if (EE.audio && typeof EE.audio.onScreen === "function") { try { EE.audio.onScreen(name); } catch (e) { /* keep going */ } }
    renderOverlay(app);
  }

  // The sandbox's map picker over the chart: every map, locked or not.
  function openSandboxPick(open) {
    var box = $("sandbox-pick");
    if (!box) return;
    box.hidden = !open;
    if (!open) return;
    var maps = $("sandbox-maps");
    maps.innerHTML = "";
    EE.controls.battleList().forEach(function (b) {
      if (!b.available) return;
      var btn = document.createElement("button");
      btn.className = "brass";
      btn.dataset.sandbox = b.id;
      btn.textContent = b.name;
      maps.appendChild(btn);
    });
    if (maps.firstChild) maps.firstChild.focus();
  }

  function openSettings(app, open) {
    app.settingsOpen = open;
    $("settings").hidden = !open;
    if (open) refreshSettings();
  }

  function createScreens(app) {
    document.querySelectorAll(".flag-line[data-flags]").forEach(function (el) {
      fillFlags(el, Math.min(14, el.dataset.flags.length));
    });
    document.querySelectorAll(".title-hoist[data-hoist]").forEach(buildTitleHoist);

    document.addEventListener("click", function (ev) {
      var btn = ev.target.closest("[data-action], [data-battle], [data-sandbox]");
      if (!btn || btn.disabled) return;
      if (audio() && audio().play) audio().play("click");
      if (btn.dataset.battle) { app.startBattle(btn.dataset.battle); return; }
      if (btn.dataset.sandbox) { openSandboxPick(false); app.startSandbox(btn.dataset.sandbox); return; }
      switch (btn.dataset.action) {
        case "to-title": app.showScreen("title"); break;
        case "sandbox-open": openSandboxPick(true); break;
        case "title-sandbox": app.quitToChart(); openSandboxPick(true); break;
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

    $("settings").addEventListener("click", function (ev) { if (ev.target.id === "settings") openSettings(app, false); });
    buildVolumeRows();
    document.querySelectorAll("[data-quality]").forEach(function (b) {
      b.addEventListener("click", function () { setQuality(app, b.dataset.quality); });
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
    createScreens: createScreens, show: show, openSettings: openSettings, openSandboxPick: openSandboxPick,
    renderOverlay: renderOverlay, refreshSettings: refreshSettings, starsHTML: starsHTML
  };
  (window.EE = window.EE || {}).screens = api;
})();
