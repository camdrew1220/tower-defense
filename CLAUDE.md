# England Expects

Browser tower defense game (Nelson, age of sail). Full design lives in the project instructions; decisions and their reasons are in DECISIONS.md. Add an entry there for every meaningful choice.

## Run and test
- Play: open `index.html` directly (file://). No server, no build step.
- Test: `node --test tests/` (tests/index.js loads every `tests/*.test.js`; add new tests as `*.test.js`).
- Balance: `node tests/bot.js` plays every battle with a headless player and several build plans; `tests/balance.test.js` guards the difficulty. Re-run it after changing ships, batteries or waves.
- Browser check: Playwright is preinstalled in the cloud sandbox; load `file://.../index.html`, watch for console errors and page errors. For WebGL in headless Chromium launch with `--use-angle=swiftshader --enable-unsafe-swiftshader` (ignore its "GPU stall due to ReadPixels" warnings); `--disable-webgl` checks the 2D fallback.

## Layout
- `index.html` loads classic scripts in dependency order: map, enemies, towers, waves, route, game, sandbox, save, controls, tutorial, render2d, vendor/three.min.js, camera3d, world3d, ships3d, towers3d, effects3d, overlay3d, route3d, render3d, render, titlemodels3d, title3d, audio, music, ambience, chartgeo-data, chartgeo, chartdesk, screens, ui, main. New files must be added there in the right place (`tests/scripts.test.js` checks the order).
- Logic (no DOM, runs in Node): `js/map.js`, `js/enemies.js`, `js/towers.js`, `js/waves.js`, `js/game.js`, `js/sandbox.js` (Sandbox mode on top of game.js: `createSandbox`, `sendShips`, `clearSea`, `resetMap`, `towerStats`, its own `update`; main.js and ui.js use `app.rules()` = sandbox or game for build/upgrade/sell/signal), `js/save.js` (progress in localStorage key `ee.progress`; storage injectable for tests), `js/controls.js` (interface rules: keys, battle list, panel rows), `js/tutorial.js` (Nile tips: which shows when; saved under `ee.tutorial`), `js/route.js` (route markers: chevrons, entry/exit, the pre-wave ghost ship; drawn by route3d.js and render2d).
- Sound: `js/audio.js` (engine, channels master/music/sfx/ambience, sound effects; `EE.audio`, settings in `ee.audio`), `js/music.js` (tunes in ABC notation, synth instruments, crossfades), `js/ambience.js` (per-battle sea, wind, gulls, insects, mist). main.js feeds `state.events` to `audio.handleEvents` and calls `audio.tick(app, dt)` each frame; music and ambience follow the screen and game state from that. To voice a new event, add it to `soundsForEvent` (pass `x` for panning). Settings: `setVolume(v, channel)`, `getVolume(channel)`, `setMuted`, `onChange`.
- Rendering (browser only): `js/render.js` chooses 3D (`render3d.js`, Three.js 0.159.0 in `js/vendor/`) when WebGL works, else the version 1 2D view (`render2d.js`); `?renderer=2d` forces 2D. main.js and ui.js only call `EE.render`. The 3D parts and what each must provide are listed in DECISIONS.md ("How the 3D code is split"). world3d sets `rd.env` (night, mist, wind, smoke colour) for the other parts; effects3d draws particles in two pooled `THREE.Points`.
- `js/title3d.js`: the 3D scene behind the title menu (own scene, renderer and post-processing on `#title3d`; sky, sea, smoke, camera drift; stops when the title hides). `js/titlemodels3d.js`: its models (detailed ships, bastion, coast, gulls) and `patch()` for its haze and rim light. Neither is used in battle: change battle models in ships3d/towers3d, title models here.
- Battle select: `js/chartdesk.js` (browser only) draws Nelson's chart desk: desk, instruments, candlelight, the Admiralty chart, miniature ships (Three.js, rendered once to images, WebGL freed at once), courses and the dispatch; `screens.show` calls `open(app)`/`close()`. `js/chartgeo.js` (runs in Node) holds its geography: Mercator projection, battle sites, routes (a test checks they stay at sea), ports, names, rivers, mountains. `js/chartgeo-data.js` is generated coastline data (Natural Earth 1:10m) from `tools/build-chartgeo.js`.
- Browser only: `js/screens.js` (title, settings, pause and end cards; buttons use `data-action`), `js/ui.js` (HUD, shop, battery panel, input), `js/main.js` (boot, screen switching, loop).
- Screens: `app.screen` is `title`, `select` or `game`; pause, victory and defeat are overlays on the game; settings is a modal over any screen.
- `css/style.css`: parchment-and-brass styling.

## Conventions
- Each file is an IIFE that exposes one api object as `window.EE.<name>` in the browser and `module.exports` in Node. Logic files get dependencies with `typeof module !== "undefined" ? require("./x.js") : window.EE.x`.
- Game units are tiles, not pixels (1 = one tile; tile centre = col + 0.5). render2d.js multiplies by `TILE_SIZE` (48 px). The map is 20×12. In 3D, world x = tile x, world z = tile y, y up, sea level 0; a game angle `a` is `rotation.y = -a`.
- Logic never draws or plays sound. `game.update()` pushes events (`fire`, `hit`, `miss`, `burst`, `sunk`, `leak`, `build`, `upgrade`, `sell`, `signal`, `signalEnd`, `spawn`, `waveStart`, `earlyWave`, `waveCleared`, `victory`, `defeat`, and for the Fireship dock `launch`, `ram`, `ignite`, `burnEnd`, `fireshipLost`) into `state.events`; main.js hands them to render and audio, then clears them.
- Game phases: `build` (between waves), `wave`, `won`, `lost`. A sandbox state (`state.sandbox`) stays in `build` with `money` and `lives` = Infinity; ships come only from `sendShips`.
- Fixed logic step of 1/60 s in main.js; speed-up runs more steps, pause runs none.
- No frameworks, ES modules, fetch of local files, or external assets. Wrap localStorage in try/catch.
- To add a battle: add it to `BATTLES` and `BATTLE_ORDER` in map.js (with `unlockedBy`); a test checks channel tiles match its waypoints.
- To add a ship or battery: add its stats to `ENEMY_TYPES` / `TOWER_TYPES`, a 3D builder to `MODELS` in ships3d.js / towers3d.js, and a 2D draw function to `SHIP_DRAWERS` / `TOWER_DRAWERS` in render2d.js (also used for shop icons).
- Battles have 10 waves each (waves.js).
- Fireships sailing are in `state.fireships`; a burning ship has `burnTimer > 0`. Semaphore boosts are recomputed every step (`tower.boost`, `tower.boostedBy`, `tower.range` includes it; `game.boostLinks`).
- Batteries have levels 1–3 (`TOWER_TYPES[type].levels`); HMS Victory is `placement: "water"`, `unique`, `locked` (unlock via `createGame(id, { unlocked: ["victory"] })`).
