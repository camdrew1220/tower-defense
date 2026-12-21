// hudart.js: the pictures of the battle interface, all made in code.
//   icon(name)   small engraved SVG icons, coloured by CSS (currentColor)
//   art(name)    the illustrated pieces: coin, ship, crossed flags, seal, medal, star
//   flag(i)      a cloth signal flag for the England Expects hoist
//   portrait(kind, type, level)  an <img> source of the real 3D model
//     ("tower" or "ship"), rendered once per visit and then kept as an image
//     so the shop costs no WebGL. Without WebGL the 2D drawings stand in.
//   textures()   paper and navy grain, as CSS custom properties
// Browser only.
(function () {
  "use strict";
  var EE = window.EE;

  // ---------- icons: one 24x24 engraved line set ----------

  function svg(body, cls, box) {
    return '<svg class="' + (cls || "ic") + '" viewBox="' + (box || "0 0 24 24") + '" aria-hidden="true" focusable="false">' + body + "</svg>";
  }

  var ICONS = {
    // controls
    lyre: '<path d="M4.500 2.500C8 3 8.300 6 6.300 9c-2.800 4.300-1 9 5.700 9.500 6.700-.5 8.500-5.200 5.700-9.500-2-3-1.700-6 1.800-6.500"/><path d="M6.500 6.500h11M10 6.500v9M12 6.500v9M14 6.500v9M9 15.500h6M12 18.500v3M8.500 21.500h7"/>',
    mute: '<path d="M4.500 2.500C8 3 8.300 6 6.300 9c-2.800 4.300-1 9 5.700 9.500 6.700-.5 8.500-5.200 5.700-9.500-2-3-1.700-6 1.800-6.500"/><path d="M6.500 6.500h11M12 18.500v3M8.500 21.500h7M2.500 20.500l19-17"/>',
    compass: '<circle cx="12" cy="12" r="8.700"/><path class="fill" d="M12 4.500l2 5.500 5.500 2-5.500 2-2 5.500-2-5.500-5.500-2 5.500-2z"/><path d="M12 1.500v2M12 20.500v2M1.500 12h2M20.500 12h2"/>',
    glass: '<path d="M6.500 3h11M6.500 21h11M8 3c0 5 3 6.500 3.200 9C11 14.500 8 16 8 21M16 3c0 5-3 6.500-3.200 9 .2 2.500 3.200 4 3.200 9"/><path class="fill" d="M9.700 7h4.600L12 10.200zM9 20.500c.4-2 1.700-3 3-3.800 1.300.8 2.600 1.800 3 3.800z"/>',
    pause: '<path class="fill" d="M7 4.500h3.200v15H7zM13.800 4.500H17v15h-3.200z"/>',
    play: '<path class="fill" d="M7.500 4.200l12 7.800-12 7.800z"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    lock: '<path d="M7.500 11V8a4.500 4.500 0 019 0v3"/><path class="fill" d="M5.500 11h13v9.500h-13z"/>',
    anchor: '<circle cx="12" cy="4.500" r="2"/><path d="M12 6.500V21M7.500 9.500h9M4 14c.6 4 3.800 6.400 8 7 4.200-.6 7.400-3 8-7M4 14l-1.500 2.500M4 14l2.600 1.300M20 14l1.500 2.500M20 14l-2.600 1.300"/>',
    // battery numbers
    range: '<path d="M3 14.500l11.500-6 2 4L5 18.500z"/><path d="M14.500 8.500l4-2.200 2.600 5-4.100 2.200M9 17l-1.500 5M9.500 16.500L13 21.500"/>',
    damage: '<circle class="fill" cx="10" cy="14" r="6"/><path d="M14 9.500l2-2.300M16 7.200c1.500-1.800 3.300-.5 2.700 1M18.500 3v2M21.500 5.500l-1.700.8M15 3.500l.8 1.600"/>',
    splash: '<path class="fill" d="M12 2.500l1.900 5 4.600-2.700-1.700 5 5.200 1.200-4.800 2.300 2.900 4.400-5.100-1.200L12 21.500l-1.900-5.200-5.100 1.300 2.800-4.500L3 11l5.200-1.200-1.700-5 4.600 2.700z"/>',
    slow: '<circle class="fill" cx="5.500" cy="17.500" r="3.200"/><circle class="fill" cx="18.500" cy="6.500" r="3.200"/><path d="M8 15.200l1.800-1.600M11.200 12.400l1.700-1.500M14.200 9.900l1.800-1.500"/><ellipse cx="10.500" cy="13" rx="1.700" ry="1" transform="rotate(-41 10.500 13)"/><ellipse cx="13.600" cy="10.300" rx="1.700" ry="1" transform="rotate(-41 13.600 10.300)"/>',
    raider: '<path class="fill" d="M3 16h18l-2.500 4H6z"/><path d="M11 15V3M11 4c4 2 6.500 5.500 7 9.500H11M11 6C8 8 6 10.500 5.500 13.500H11"/>',
    fire: '<path class="fill" d="M12 2.500c.8 4 5.800 6 5.800 11.500A5.800 5.800 0 0112 21a5.800 5.800 0 01-5.800-6.500c.2-2.500 1.700-3.700 2.300-5.700 1.200.8 1.700 1.800 1.800 3C12 9.700 12.700 6 12 2.500z"/>',
    ram: '<path class="fill" d="M2.500 9.500h9l5 2.500-5 2.500h-9z"/><path d="M17.500 6l2-2.500M18.500 12h3.500M17.500 18l2 2.500"/>',
    count: '<path class="fill" d="M2.500 17h9l-1.500 3H4zM12.500 11h9L20 14h-6z"/><path d="M7 16V7l3.500 6.500H7M17 10V2.500l3.500 5.500H17"/>',
    boost: '<path d="M7 21V3.500h10V21M4.500 21h15M7 9.300h10M7 15h10M12 3.500V15"/><path class="fill" d="M8.300 4.800h2.500v3.200H8.300zM13.200 10.600h2.500v3.200h-2.500z"/>',
    sunk: '<path class="fill" d="M8 14.500L17.500 9l1 4.500-3 3z"/><path d="M12 12L8.500 4M15 10.200L12 3.500M2.500 18.500c1.600-1.600 3.200-1.600 4.800 0s3.200 1.600 4.700 0 3.200-1.600 4.800 0 3.200 1.600 4.700 0"/>',
    shots: '<circle class="fill" cx="7" cy="16.500" r="3.700"/><circle class="fill" cx="17" cy="16.500" r="3.700"/><circle class="fill" cx="12" cy="8.300" r="3.700"/>',
    aim: '<circle cx="12" cy="12" r="7"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>',
    rate: '<path d="M4 20V4M4 20h16.500"/><path d="M6.500 16.500l4-5 3.500 2.500 5.500-8M15.800 5.600l3.900-.1.500 3.900"/>',
    // sandbox
    sweep: '<path d="M2.500 9c1.600-1.600 3.200-1.600 4.800 0s3.200 1.600 4.700 0 3.200-1.600 4.800 0 3.200 1.600 4.700 0M2.500 15c1.600-1.600 3.200-1.600 4.800 0s3.200 1.600 4.700 0 3.200-1.600 4.800 0 3.200 1.600 4.700 0"/>',
    reset: '<path d="M5.500 8.500A8 8 0 1112 20a8 8 0 01-7.500-5.200"/><path d="M4.500 3.500l.8 5.300 5.200-.9"/>',
    chart: '<path d="M3 5.500l6-2 6 2 6-2v15l-6 2-6-2-6 2zM9 3.500v15M15 5.500v15"/>',
    gear: '<circle cx="12" cy="12" r="6.500"/><circle cx="12" cy="12" r="2"/><path d="M12 1.500v8.500M12 14v8.500M1.500 12H10M14 12h8.500M4.600 4.600l6 6M13.400 13.400l6 6M19.400 4.600l-6 6M10.600 13.400l-6 6"/>',
    up: '<path class="fill" d="M12 3.500l8 8h-4.500V20h-7v-8.500H4z"/>',
    // menus: ship's bell, cannon, wave and gull, crossed cannons, engraved arrow, check
    bell: '<path class="fill" d="M5 17.500c2-1.800 2-4.200 2.300-7C7.600 7 9.300 5 12 5s4.400 2 4.700 5.500c.3 2.800.3 5.200 2.300 7z"/><path d="M12 5V2.500M9.500 2.500h5M4 17.500h16M10.200 20a1.900 1.900 0 003.600 0M8.300 13.500h7.400"/>',
    cannon: '<path class="fill" d="M3 9.500l14.500-3.200 1 4.300L4.500 14.200c-2.300.4-3.500-4-1.500-4.700z"/><path d="M17 5.800l1.400 5.400M9 8.200l1.100 4.600M2.200 11.700H.9M3.500 17.500L6 14M10 13l5 4.500"/><circle class="fill" cx="8.500" cy="17.500" r="3.200"/><circle cx="8.500" cy="17.500" r=".6"/><path d="M12 20.700h7"/>',
    surf: '<path class="fill" d="M2 17.500c3 .2 4.200-1.500 5.200-4.200C8.500 9.700 11 8 14 8.300c2.700.3 4.300 2.300 4 4.300-.3 1.700-2.300 2.400-3.400 1.300M14.600 13.900c-.4 2.300 1.600 3.900 7.400 3.600"/><path d="M2 21c1.700-1.200 3.300-1.200 5 0s3.300 1.200 5 0 3.300-1.200 5 0 3.300 1.200 5 0M3 5.500c1.300-1.300 2.600-1.300 3.500.2.900-1.500 2.200-1.500 3.500-.2"/>',
    cannons: '<g class="fill" stroke-width="1.300"><path d="M5.200 3.600l13.600 13-2.300 2.500L3 6z"/><path d="M18.800 3.600L5.200 16.600l2.300 2.500L21 6z"/></g><path d="M3.700 2.800L2.200 4.400M20.300 2.800l1.500 1.600M18.300 18.400l1.300 1.300M5.700 18.400l-1.300 1.300"/><circle class="fill" cx="12" cy="20.500" r="1.500"/><circle class="fill" cx="12" cy="4.300" r="1.500"/>',
    arrow: '<path class="fill" d="M2.500 12L9.500 6.500 8 11h9l3-2.500h2.500L20 12l2.500 3.500H20L17 13H8l1.500 4.500z"/>',
    check: '<path d="M4.500 12.500l5 5.500L19.500 5.500"/>'
  };

  function icon(name) { return svg(ICONS[name] || "", "ic ic-" + name); }

  // ---------- illustrated pieces (their own colours) ----------

  // Gradients the pieces share: put in the page once, so repeated coins don't
  // each bring their own ids.
  var DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
    '<radialGradient id="ha-gold" cx="0.36" cy="0.3" r="0.85"><stop offset="0" stop-color="#f7e3a6"/><stop offset="0.45" stop-color="#d5a94c"/><stop offset="1" stop-color="#8a6120"/></radialGradient>' +
    '<radialGradient id="ha-wax" cx="0.38" cy="0.32" r="0.8"><stop offset="0" stop-color="#c8463d"/><stop offset="0.5" stop-color="#96231f"/><stop offset="1" stop-color="#5c1010"/></radialGradient>' +
    '<linearGradient id="ha-sail" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#fbf3dc"/><stop offset="1" stop-color="#cdb88a"/></linearGradient>' +
    '<linearGradient id="ha-ribbon" x1="0" x2="1"><stop offset="0" stop-color="#16294d"/><stop offset="0.34" stop-color="#16294d"/><stop offset="0.34" stop-color="#f0e4c4"/><stop offset="0.66" stop-color="#f0e4c4"/><stop offset="0.66" stop-color="#16294d"/><stop offset="1" stop-color="#16294d"/></linearGradient>' +
    "</defs></svg>";

  var STAR = "M12 1.800l3.050 6.600 7.200.8-5.370 4.900 1.500 7.100L12 17.600l-6.380 3.600 1.500-7.100L1.750 9.200l7.200-.8z";

  var ART = {
    // a guinea: rim, beading and a small profile
    coin: ['<circle cx="12" cy="12" r="10.500" fill="url(#ha-gold)" stroke="#5f4212" stroke-width="1"/><circle cx="12" cy="12" r="8.300" fill="none" stroke="#7a5518" stroke-width="0.900" stroke-dasharray="1 0.900"/><path d="M13.500 6.300c-2.600-.6-4.700 1-4.600 3.300l-1 1.900 1 .4-.1 1.700c.1.800.9.900 1.900.8l.1 2.200h4.300c-.4-1.700.3-2.600 1-3.900 1.300-2.700.1-5.700-2.600-6.400z" fill="#7a5518" opacity="0.850"/>'],
    coins: ['<g stroke="#5f4212" stroke-width="0.900"><ellipse cx="10" cy="25" rx="8" ry="3.200" fill="#a57a2c"/><ellipse cx="10" cy="22.500" rx="8" ry="3.200" fill="#c4973e"/><ellipse cx="10" cy="20" rx="8" ry="3.200" fill="#a57a2c"/><ellipse cx="10" cy="17.500" rx="8" ry="3.200" fill="#e4c069"/><circle cx="21" cy="17" r="9.500" fill="url(#ha-gold)"/></g><circle cx="21" cy="17" r="7.400" fill="none" stroke="#7a5518" stroke-width="0.800" stroke-dasharray="0.900 0.900"/><path d="M22.300 11.800c-2.400-.5-4.200.9-4.100 3l-.9 1.700.9.4-.1 1.500c.1.700.8.800 1.700.7l.1 2h3.900c-.4-1.500.3-2.400.9-3.500 1.200-2.400.1-5.200-2.400-5.800z" fill="#7a5518"/>', "0 0 32 32"],
    // a ship of the line under sail, for lives
    ship: ['<g stroke="#2a1d10" stroke-width="0.700" stroke-linejoin="round"><path d="M9.500 24V6M17 24V3.500M24 24V8" fill="none" stroke="#c9a45a" stroke-width="1.100"/><path d="M6 12c3-1 5-1 7 0v4c-2-1-4-1-7 0zM7 8c2-.8 3.500-.8 5 0v3c-1.500-.8-3-.8-5 0zM6 17c3-1 5-1 7 0v4.500c-2-1-4-1-7 0zM13.500 10c3-1 5.500-1 7.500 0v4.800c-2-1-4.500-1-7.500 0zM14.500 5.500c2-.8 4-.8 5.500 0V9c-1.500-.8-3.500-.8-5.500 0zM13.500 16c3-1 5.500-1 7.500 0v5.500c-2-1-4.500-1-7.500 0zM21.800 13c2-.8 3.800-.8 5.200 0v3.500c-1.400-.8-3.200-.8-5.200 0zM21.800 17.500c2-.8 3.800-.8 5.200 0v4c-1.400-.8-3.200-.8-5.200 0z" fill="url(#ha-sail)"/><path d="M2 21.500l5 1.500h19.500l3-1.200-2 7.200H7z" fill="#7a4a26"/><path d="M5 24.500h23.200l-.5 1.800H6z" fill="#dcb35e" stroke="none"/></g><path d="M1.500 30c2-1.300 4-1.300 6 0s4 1.300 6 0 4-1.300 6 0 4 1.300 6 0 3.500-1.200 5 0" fill="none" stroke="#8fb0cf" stroke-width="1.200" stroke-linecap="round"/><path d="M17 3.500l5-1.300-1.200 1.600 1.200 1.300z" fill="#b23b32"/>', "0 0 32 32"],
    // crossed signal flags, for waves
    flags: ['<g stroke-linejoin="round"><path d="M7 29L22 4M25 29L10 4" stroke="#c9a45a" stroke-width="1.600" stroke-linecap="round"/><path d="M22 4c3-1.500 5 1 8 0l-3.800 8.500c-3 1-5-1.500-8.200-1z" fill="#b23b32" stroke="#2a1410" stroke-width="0.700"/><path d="M25 3.900l1.900.4-3.800 8-1.900-.6z" fill="#f2e6c8"/><path d="M10 4C7 2.500 5 5 2 4l3.800 8.500c3 1 5-1.500 8.200-1z" fill="#f2e6c8" stroke="#2a1410" stroke-width="0.700"/><path d="M8.400 5.600c-1.800-.5-2.700.3-4 .2l2.300 5c1.700.2 3-.8 4.500-.9z" fill="#2d568f"/></g>', "0 0 32 32"],
    seal: ['<path d="M32 3c4-1 6 3 10 3s7 3 8 7 5 6 5 10-1 6 0 10-3 7-4 11-6 4-9 7-7 3-11 2-7 3-11 1-7-3-10-6-4-6-6-9 1-7 0-11 2-7 4-10 4-7 8-8 6-5 10-6 4 0 6-1z" fill="url(#ha-wax)"/><circle cx="32" cy="32" r="18.500" fill="none" stroke="#5c1010" stroke-width="1.600" opacity="0.800"/><circle cx="32" cy="33" r="18.500" fill="none" stroke="#e07a6c" stroke-width="0.700" opacity="0.500"/><g fill="none" stroke="#4f0c0c" stroke-width="2.600" stroke-linecap="round"><circle cx="32" cy="21.500" r="3"/><path d="M32 24.500V45M25.500 29h13M20.500 36c1.500 5.500 6 8.700 11.500 9.300 5.500-.6 10-3.800 11.500-9.300"/></g>', "0 0 64 64"],
    // a naval gold medal on its white and navy ribbon
    medal: ['<path d="M20 0h24v30l-12 8-12-8z" fill="url(#ha-ribbon)"/><path d="M20 0h24v30l-12 8-12-8z" fill="none" stroke="#0c1830" stroke-opacity="0.500"/><circle cx="32" cy="41" r="3" fill="none" stroke="#8a6120" stroke-width="2"/><circle cx="32" cy="64" r="21" fill="url(#ha-gold)" stroke="#6a4812" stroke-width="1.400"/><circle cx="32" cy="64" r="17.500" fill="none" stroke="#7a5518" stroke-width="0.900"/><g fill="none" stroke="#6a4812" stroke-width="1.700" stroke-linecap="round"><circle cx="32" cy="54.500" r="2.200"/><path d="M32 56.700V74M27 60h10M23.500 66c1 4.500 4.500 7.300 8.500 8 4-.7 7.500-3.500 8.500-8"/></g><path d="M18.500 71c-1.500-3-2-6-1.500-9M45.500 71c1.500-3 2-6 1.500-9" stroke="#7a5518" stroke-width="2.200" stroke-dasharray="1.600 1.400" fill="none"/>', "0 0 64 88"],
    star: ['<path d="' + STAR + '"/>'],
    // an engraved corner for a panel: drawn for the top left, turned by CSS
    corner: ['<g fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round"><path d="M1 39V9c0-5 3-8 8-8h30"/><path d="M5 30V14c0-6 3-9 9-9h16" opacity="0.600"/><path d="M9 9c8 0 13 3 13 8 0 3-4 4-5 1.500M9 9c0 8 3 13 8 13 3 0 4-4 1.500-5M9 9l6 6"/></g><path d="M9 6.500L11.500 9 9 11.500 6.500 9z" fill="currentColor"/>', "0 0 40 40"],
    // the Admiralty's fouled badge: two anchors crossed under a crown
    badge: ['<g fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"><g><circle cx="21" cy="13" r="2.600"/><path d="M22.300 15.500L41 44M20 21.500l8.500-5.600M29 47.500c5.500.8 9.800-.4 12-3.500 1.800-3.200 1-7.300-1.700-11.500M29 47.500l3.200-3.200M29 47.500l4.200 1.400M39.300 32.500l-.6 4.500M39.300 32.500l3.700 2"/></g><g transform="translate(64) scale(-1 1)"><circle cx="21" cy="13" r="2.600"/><path d="M22.300 15.500L41 44M20 21.500l8.500-5.600M29 47.500c5.500.8 9.800-.4 12-3.500 1.800-3.200 1-7.300-1.700-11.500M29 47.500l3.200-3.200M29 47.500l4.200 1.400M39.300 32.500l-.6 4.500M39.300 32.500l3.700 2"/></g></g><path d="M25.500 10.500L24 3.500l4.300 3L32 1.800l3.700 4.700 4.300-3-1.500 7z" fill="currentColor"/>', "8 0 48 52"],
    // an engraved flourish under headings
    rule: ['<path d="M0 6h84M116 6h84" stroke="currentColor" stroke-width="0.900"/><path d="M84 6l5-2.200v4.400zM116 6l-5-2.200v4.400z" fill="currentColor"/><g fill="none" stroke="currentColor" stroke-width="1.100" stroke-linecap="round"><circle cx="100" cy="1.900" r="1.100"/><path d="M100 3v8M97.500 4.700h5M95 7.300c.5 2.300 2.500 3.600 5 3.900 2.500-.3 4.500-1.600 5-3.900"/></g>', "0 0 200 12"]
  };
  function art(name) { var a = ART[name]; return a ? svg(a[0], "art art-" + name, a[1]) : ""; }

  // ---------- signal flags ----------

  var FLAGS = [
    '<path d="M0 0h24v18H0z" fill="#b5302b"/><path d="M9.500 0h5v18h-5zM0 6.800h24v4.400H0z" fill="#f2e8cf"/>',
    '<path d="M0 0h24v18H0z" fill="#e2bd4a"/><path d="M24 0v18H0z" fill="#23477f"/>',
    '<path d="M0 0h24v18H0z" fill="#23477f"/><path d="M6 4.500h12v9H6z" fill="#f2e8cf"/>',
    '<path d="M0 0h24v18H0z" fill="#f2e8cf"/><path d="M12 0h12v9H12zM0 9h12v9H0z" fill="#b5302b"/>',
    '<path d="M0 0h24v18H0z" fill="#23477f"/><path d="M8 0h8v18H8z" fill="#e2bd4a"/>'
  ];
  function flag(i) {
    return '<i class="sig-flag" style="--i:' + i + '"><svg viewBox="0 0 24 18" preserveAspectRatio="none" aria-hidden="true">' + FLAGS[i % FLAGS.length] + "</svg></i>";
  }

  // ---------- portraits ----------

  var W = 240, H = 180;        // the finished picture
  var portraits = null;        // "tower:marines:1" -> data URL

  function mk(w, h) { var c = document.createElement("canvas"); c.width = w; c.height = h; return c; }

  // Cuts the model out of its render and stands it, as large as fits, on a
  // soft contact shadow in the finished picture.
  function mount(src, fit) {
    var n = src.width, d = src.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, n, src.height).data;
    var x0 = n, x1 = 0, y0 = src.height, y1 = 0;
    for (var y = 0; y < src.height; y += 2) for (var x = 0; x < n; x += 2) {
      if (d[(y * n + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 <= x0) return null;
    var w = x1 - x0 + 2, h = y1 - y0 + 2, k = Math.min((W - 12) / w, (H - 14) / h) * (fit || 1);
    var out = mk(W, H), g = out.getContext("2d");
    var dw = w * k, dh = h * k, left = (W - dw) / 2, top = H - 8 - dh - (H - 14 - dh) * 0.35;
    g.save();
    g.translate(W / 2, top + dh - Math.min(10, dh * 0.08)); g.scale(1, 0.2);
    var s = g.createRadialGradient(0, 0, 0, 0, 0, dw * 0.52);
    s.addColorStop(0, "rgba(20,16,12,0.45)"); s.addColorStop(0.7, "rgba(20,16,12,0.22)"); s.addColorStop(1, "rgba(20,16,12,0)");
    g.fillStyle = s; g.beginPath(); g.arc(0, 0, dw * 0.52, 0, Math.PI * 2); g.fill();
    g.restore();
    g.imageSmoothingQuality = "high";
    g.drawImage(src, x0, y0, w, h, left, top, dw, dh);
    return out.toDataURL("image/png");
  }

  // The box round what is drawn (sprites and hidden parts don't count).
  function boxOf(THREE, obj) {
    var box = new THREE.Box3(), b = new THREE.Box3();
    obj.updateMatrixWorld(true);
    obj.traverse(function (o) {
      if (!o.isMesh || !o.visible || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    });
    return box;
  }

  function render3d(out) {
    var THREE = window.THREE, N = 420, gl;
    if (!THREE || !EE.render.want3d()) return false;
    try { gl = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); } catch (e) { return false; }
    try {
      gl.setPixelRatio(1); gl.setSize(N, N, false); gl.setClearColor(0x000000, 0);
      gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.12;
      gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
      var scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xfff2dc, 0x5a4a38, 1.7));
      var key = new THREE.DirectionalLight(0xffe2b4, 3.4);
      key.position.set(-3, 5, 4); key.castShadow = true; key.shadow.mapSize.set(512, 512); key.shadow.bias = -0.002; key.shadow.normalBias = 0.01;
      var sc = key.shadow.camera; sc.left = sc.bottom = -1.6; sc.right = sc.top = 1.6; sc.near = 0.5; sc.far = 14;
      scene.add(key); scene.add(key.target);
      var rim = new THREE.DirectionalLight(0xa9c4e8, 1.1); rim.position.set(4, 3, -4); scene.add(rim);
      var cam = new THREE.PerspectiveCamera(16, 1, 0.1, 60), shot = mk(N, N), g = shot.getContext("2d", { willReadFrequently: true });

      var take = function (id, obj, tilt, turn, fit) {
        var stand = new THREE.Group(); stand.add(obj); stand.rotation.y = turn; scene.add(stand);
        var box = boxOf(THREE, stand), c = box.getCenter(new THREE.Vector3());
        var r = box.getSize(new THREE.Vector3()).length() / 2, dist = r / Math.sin(8 * Math.PI / 180) * 1.04;
        cam.position.set(c.x, c.y + Math.sin(tilt) * dist, c.z + Math.cos(tilt) * dist);
        cam.near = Math.max(0.05, dist - r * 3); cam.far = dist + r * 3;
        cam.lookAt(c); cam.updateProjectionMatrix();
        gl.render(scene, cam);
        g.clearRect(0, 0, N, N); g.drawImage(gl.domElement, 0, 0);
        out[id] = mount(shot, fit);
        scene.remove(stand);
        obj.traverse(function (o) {
          if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
          if (o.material && !o.material.userData.shared) o.material.dispose();
        });
      };

      Object.keys(EE.towers.TOWER_TYPES).forEach(function (type) {
        var t = EE.towers.createTower(type, 1, 0, 0);
        for (var lv = 1; lv <= EE.towers.MAX_LEVEL; lv++) {
          if (lv > 1) EE.towers.levelUp(t);
          var ship = type === "victory", facing = ship ? 0 : Math.PI * 0.16;
          t.angle = t.heading = facing;
          var obj = EE.towers3d.create(t);
          EE.towers3d.update(obj, t, 1, 0);
          if (type === "fireship") { // the dock stands on a slice of beach and sea, which hides its piles
            [[-0.05, 0.86, 0xd8c08c, -0.03], [0.62, 0.48, 0x4f9db4, -0.15]].forEach(function (b) {
              var m = new THREE.Mesh(new THREE.BoxGeometry(b[1], 0.3 + b[3], 0.96), new THREE.MeshStandardMaterial({ color: b[2], roughness: 0.9 }));
              m.position.set(b[0], (b[3] - 0.3) / 2, 0); m.receiveShadow = true; obj.userData.dock.add(m);
            });
            gl.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.3)];
          }
          take("tower:" + type + ":" + lv, obj, ship ? 0.2 : 0.52, ship ? 0.75 : -0.1);
          gl.clippingPlanes = [];
        }
      });
      Object.keys(EE.enemies.ENEMY_TYPES).forEach(function (type) {
        var e = { id: 0, type: type, x: 0, y: 0, angle: 0, hp: 1, maxHp: 1, alive: true };
        take("ship:" + type + ":1", EE.ships3d.create(type, e), 0.2, 0.42, type === "longboat" ? 0.8 : 1);
      });
    } catch (err) {
      console.warn("Portraits fall back to the flat drawings:", err && err.message);
    }
    gl.dispose();
    if (gl.forceContextLoss) gl.forceContextLoss();
    return true;
  }

  // Version 1's flat drawings, for machines without WebGL.
  function flat(kind, type, level) {
    var src = mk(300, 300), g = src.getContext("2d"), TS = EE.render.TILE_SIZE;
    try {
      if (kind === "tower") {
        g.translate(75, 75); g.scale(150 / TS, 150 / TS);
        EE.render.drawTower(g, { type: type, x: 0.5, y: 0.5, angle: -Math.PI / 2, heading: 0, id: 1, level: level }, 0, false);
      } else {
        var def = EE.enemies.ENEMY_TYPES[type];
        g.translate(150, 150); g.scale(3.2 / def.size, 3.2 / def.size); g.rotate(-Math.PI / 6);
        EE.render.drawShip(g, type, 0, 0, 0, 0, 1);
      }
    } catch (e) { /* no drawing for it */ }
    return mount(src, kind === "ship" && type === "longboat" ? 0.75 : 0.95);
  }

  function portrait(kind, type, level) {
    if (!portraits) { portraits = {}; render3d(portraits); }
    var id = kind + ":" + type + ":" + (level || 1);
    if (!portraits[id]) portraits[id] = flat(kind, type, level || 1) || "data:,";
    return portraits[id];
  }

  function portraitEl(kind, type, level) {
    var s = document.createElement("span");
    s.className = "portrait portrait-" + kind;
    var im = document.createElement("img");
    im.alt = ""; im.draggable = false; im.src = portrait(kind, type, level);
    s.appendChild(im);
    return s;
  }

  // ---------- paper and navy grain ----------

  // A small tile of soft noise that wraps, so it repeats without seams.
  function grain(size, alpha, fibres, tone) {
    var c = mk(size, size), g = c.getContext("2d"), d = g.createImageData(size, size), seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < d.data.length; i += 4) {
      var v = rnd();
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v > 0.5 ? 255 : 0;
      d.data[i + 3] = Math.abs(v - 0.5) * 2 * alpha * 255;
    }
    g.putImageData(d, 0, 0);
    g.strokeStyle = tone; g.lineWidth = 0.6;
    for (var f = 0; f < fibres; f++) {
      var x = rnd() * size, y = rnd() * size, a = rnd() * 6.3, l = 4 + rnd() * 12;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 2, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    return "url(" + c.toDataURL("image/png") + ")";
  }

  function textures(el) {
    el.style.setProperty("--grain-paper", grain(160, 0.05, 26, "rgba(110,78,36,0.10)"));
    el.style.setProperty("--grain-navy", grain(128, 0.045, 0, "transparent"));
  }

  // Four engraved corners for a panel marked data-corners.
  function corners(el) {
    ["tl", "tr", "br", "bl"].forEach(function (at) {
      var c = document.createElement("i");
      c.className = "corner corner-" + at;
      c.setAttribute("aria-hidden", "true");
      c.innerHTML = art("corner");
      el.appendChild(c);
    });
  }

  function init(root) {
    var d = document.createElement("div");
    d.innerHTML = DEFS;
    document.body.insertBefore(d.firstChild, document.body.firstChild);
    textures(root);
    // Pictures named in index.html: <span data-art="coin">, <span data-icon="lyre">
    Array.prototype.forEach.call(root.querySelectorAll("[data-art]"), function (e) { e.innerHTML = art(e.dataset.art); });
    Array.prototype.forEach.call(root.querySelectorAll("[data-icon]"), function (e) { e.innerHTML = icon(e.dataset.icon); });
    Array.prototype.forEach.call(root.querySelectorAll("[data-corners]"), corners);
  }

  var api = { init: init, icon: icon, art: art, flag: flag, portrait: portrait, portraitEl: portraitEl, ICONS: ICONS, ART: ART };
  (window.EE = window.EE || {}).hudart = api;
})();
