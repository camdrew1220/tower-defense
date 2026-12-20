# England Expects

Browser tower defense game (Nelson, age of sail). Full design lives in the project instructions; decisions and their reasons are in DECISIONS.md. Add an entry there for every meaningful choice.

## Run and test
- Play: open `index.html` directly (file://). No server, no build step.
- Test: `node --test tests/` (tests/index.js loads every `tests/*.test.js`; add new tests as `*.test.js`).
- Balance: `node tests/bot.js` plays every battle with a headless player and several build plans; `tests/balance.test.js` guards the difficulty. Re-run it after changing ships, batteries or waves.
- Browser check: Playwright is preinstalled in the cloud sandbox; load `file://.../index.html`, watch for console errors and page errors.

## Layout
- `index.html` loads classic scripts in dependency order: map, enemies, towers, waves, game, save, controls, render, audio, screens, ui, main. New files must be added there in the right place.
- Logic (no DOM, runs in Node): `js/map.js`, `js/enemies.js`, `js/towers.js`, `js/waves.js`, `js/game.js`, `js/save.js` (progress in localStorage key `ee.progress`; storage injectable for tests), `js/controls.js` (interface rules: keys, battle list, panel numbers).
- `js/audio.js`: Web Audio sounds, volume and mute (`EE.audio`, saved under `ee.audio`); main.js feeds it `state.events`. To voice a new event, add it to `soundsForEvent`.
- Browser only: `js/render.js` (canvas drawing and effects), `js/screens.js` (title, sea chart, settings, pause and end cards; buttons use `data-action`), `js/ui.js` (HUD, shop, battery panel, input), `js/main.js` (boot, screen switching, loop).
- Screens: `app.screen` is `title`, `select` or `game`; pause, victory and defeat are overlays on the game; settings is a modal over any screen.
- `css/style.css`: parchment-and-brass styling.

## Conventions
- Each file is an IIFE that exposes one api object as `window.EE.<name>` in the browser and `module.exports` in Node. Logic files get dependencies with `typeof module !== "undefined" ? require("./x.js") : window.EE.x`.
- Game units are tiles, not pixels (1 = one tile; tile centre = col + 0.5). render.js multiplies by `TILE_SIZE` (48 px). The map is 20×12.
- Logic never draws or plays sound. `game.update()` pushes events (`fire`, `hit`, `miss`, `burst`, `sunk`, `leak`, `build`, `upgrade`, `sell`, `signal`, `signalEnd`, `spawn`, `waveStart`, `earlyWave`, `waveCleared`, `victory`, `defeat`) into `state.events`; main.js hands them to render and audio, then clears them.
- Game phases: `build` (between waves), `wave`, `won`, `lost`.
- Fixed logic step of 1/60 s in main.js; speed-up runs more steps, pause runs none.
- No frameworks, ES modules, fetch of local files, or external assets. Wrap localStorage in try/catch.
- To add a battle: add it to `BATTLES` and `BATTLE_ORDER` in map.js (with `unlockedBy`); a test checks channel tiles match its waypoints.
- To add a ship or battery: add its stats to `ENEMY_TYPES` / `TOWER_TYPES`, and a draw function to `SHIP_DRAWERS` / `TOWER_DRAWERS` in render.js.
- Batteries have levels 1–3 (`TOWER_TYPES[type].levels`); HMS Victory is `placement: "water"`, `unique`, `locked` (unlock via `createGame(id, { unlocked: ["victory"] })`).
