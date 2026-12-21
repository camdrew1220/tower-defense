// modal.js: opening and closing for every panel that lies over a screen
// (Settings, the Sandbox document, the pause and end cards, the instructions).
//   fade(el, on, instant)  shows or hides el; hiding plays the .closing style
//                          first, during which it still covers what is beneath
//   open(el, opts) / close(el, instant)  a modal: fade, plus the screens
//                          beneath are inert and keyboard focus is moved in
//                          and handed back. opts.focus: what to focus
//   isOpen(el)
// Browser only; the look is in css/menus.css.
(function () {
  "use strict";
  var EE = window.EE = window.EE || {};
  var OUT = 170;            // ms; matches --m-out in menus.css
  var timers = new Map();   // element -> its pending hide
  var stack = [];           // open modals: { el, back }

  function fade(el, on, instant) {
    clearTimeout(timers.get(el));
    timers.delete(el);
    el.classList.remove("closing");
    if (on || instant || el.hidden) { el.hidden = !on; return; }
    el.classList.add("closing");
    timers.set(el, setTimeout(function () {
      timers.delete(el);
      el.classList.remove("closing");
      el.hidden = true;
    }, OUT));
  }

  // Shown and not on its way out.
  function shown(el) { return !el.hidden && !el.classList.contains("closing"); }

  function setBeneath() {
    var top = stack.length ? stack[stack.length - 1].el : null;
    document.querySelectorAll(".screen").forEach(function (s) { s.inert = !!top; });
    stack.forEach(function (m) { m.el.inert = m.el !== top; });
  }

  function isOpen(el) { return stack.some(function (m) { return m.el === el; }); }

  function open(el, opts) {
    if (isOpen(el)) return;
    // Only someone on the keyboard gets the focus back: after a click, a
    // focused button would swallow the screen's own Enter and Space.
    var from = document.activeElement, byKey = false;
    try { byKey = !!from && from !== document.body && from.matches(":focus-visible"); } catch (e) { /* older browsers */ }
    stack.push({ el: el, back: byKey ? from : null });
    if (EE.tooltips) EE.tooltips.hide();
    el.inert = false;
    fade(el, true);
    var first = (opts && opts.focus) || el.querySelector("[tabindex='-1']");
    if (first) first.focus({ preventScroll: true });
    setBeneath();
  }

  function close(el, instant) {
    var i = stack.findIndex(function (m) { return m.el === el; });
    if (i < 0) return;
    var m = stack.splice(i, 1)[0];
    if (el.contains(document.activeElement)) document.activeElement.blur();
    fade(el, false, instant);
    setBeneath();
    if (m.back && m.back.isConnected && m.back.offsetParent) m.back.focus({ preventScroll: true });
  }

  EE.modal = { fade: fade, shown: shown, open: open, close: close, isOpen: isOpen };
})();
