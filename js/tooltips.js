// tooltips.js: the battle's own tooltips, small navy dispatches in place of
// the browser's grey ones. attach(element, describe, side) registers one;
// describe() returns { title, key, text, rows: [[label, value, next?]], note,
// warn } or null and is asked again while the tooltip shows, so its numbers
// stay true. Works on disabled buttons too, and on keyboard focus.
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;
  var DELAY = 280;       // ms of resting before the first tooltip
  var WARM = 500;        // ms after one closes during which the next is instant
  var tips = new Map();  // element -> { describe, side }
  var box = null, current = null, timer = 0, closedAt = -1e9, shownKey = "", refreshAt = 0;

  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function attach(el, describe, side) {
    el.setAttribute("data-tip", "");
    el.removeAttribute("title");
    tips.set(el, { describe: describe, side: side || "left" });
  }

  function fill(d) {
    box.textContent = "";
    var head = make("div", "tt-head");
    head.appendChild(make("strong", "", d.title));
    if (d.key) head.appendChild(make("span", "key", d.key));
    box.appendChild(head);
    if (d.text) box.appendChild(make("p", "", d.text));
    if (d.rows && d.rows.length) {
      var dl = make("dl", "");
      d.rows.forEach(function (r) {
        dl.appendChild(make("dt", "", r[0]));
        var dd = dl.appendChild(make("dd", "", r[1]));
        if (r[2]) { dd.appendChild(make("span", "tt-arrow", "→")); dd.appendChild(make("span", "tt-better", r[2])); }
      });
      box.appendChild(dl);
    }
    if (d.note) box.appendChild(make("p", "tt-note" + (d.warn ? " warn" : ""), d.note));
  }

  function draw() {
    var t = tips.get(current), d = t && t.describe();
    if (!d || !d.title) { hide(); return; }
    var key = JSON.stringify(d);
    if (key !== shownKey) { shownKey = key; fill(d); }
    var p = EE.controls.placeBox(current.getBoundingClientRect(), box.offsetWidth, box.offsetHeight, window.innerWidth, window.innerHeight, t.side);
    box.style.left = p.x + "px"; box.style.top = p.y + "px";
    box.dataset.side = p.side;
  }

  function show(el) {
    current = el; shownKey = "";
    box.classList.add("on");
    draw();
  }

  function hide() {
    clearTimeout(timer); timer = 0;
    if (!current) return;
    if (box.classList.contains("on")) closedAt = performance.now();
    current = null;
    box.classList.remove("on");
  }

  function aim(el, wait) {
    if (el === current) return;
    hide();
    if (!el) return;
    current = el;
    if (!wait || performance.now() - closedAt < WARM) show(el);
    else timer = setTimeout(function () { if (current === el && el.isConnected) show(el); }, DELAY);
  }

  // Disabled buttons get no pointer events, so look for one under the pointer.
  function find(ev) {
    if (!ev.target.closest) return null;
    var el = ev.target.closest("[data-tip]");
    if (el) return el;
    var home = ev.target.closest("#hud, #side");
    if (!home) return null;
    var off = home.querySelectorAll("button[data-tip]:disabled");
    for (var i = 0; i < off.length; i++) {
      var r = off[i].getBoundingClientRect();
      if (r.width && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) return off[i];
    }
    return null;
  }

  // Called every frame: drops a tooltip whose button is gone, refreshes the rest.
  function tick() {
    if (!current) return;
    if (!current.isConnected || !current.offsetParent) { hide(); return; }
    var now = performance.now();
    if (box.classList.contains("on") && now > refreshAt) { refreshAt = now + 200; draw(); }
  }

  // Forgets elements that have left the page (panels are rebuilt often).
  function prune() { tips.forEach(function (v, el) { if (!el.isConnected) tips.delete(el); }); }

  function init() {
    box = make("div");
    box.id = "tooltip";
    box.setAttribute("role", "tooltip");
    document.body.appendChild(box);
    document.addEventListener("pointermove", function (ev) { if (ev.pointerType !== "touch") aim(find(ev), true); });
    document.addEventListener("pointerdown", hide);
    document.addEventListener("pointerleave", hide);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    document.addEventListener("focusin", function (ev) {
      var el = ev.target.closest && ev.target.closest("[data-tip]"), seen = false;
      try { seen = el && el.matches(":focus-visible"); } catch (e) { /* older browsers */ }
      if (seen) aim(el, false);
    });
    document.addEventListener("focusout", hide);
  }

  var api = { init: init, attach: attach, hide: hide, tick: tick, prune: prune };
  (window.EE = window.EE || {}).tooltips = api;
})();
