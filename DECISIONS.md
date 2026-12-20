# Decisions

Newest at the bottom. Each entry: what was decided and why.

## Phase 1: foundation (2026-12-20)

1. **Global namespace `window.EE`, one object per file.** Classic scripts are required for file://, so each file is an IIFE that sets `window.EE.<name>` and also `module.exports` for Node. Avoids clashing globals and keeps logic testable.
2. **Logic in tile units, drawing in pixels.** Positions, ranges and speeds are measured in tiles, so logic tests never depend on screen size. Render scales by 48 px per tile (960×576 canvas, drawn at device pixel ratio for sharpness).
3. **Map layouts as ASCII strings plus channel waypoints.** `.` sea, `C` channel, `s` sand, `g` grass, `r` rock. The channel route is a list of orthogonal waypoints starting and ending one tile off the map. A test checks that `C` tiles match the waypoints exactly, so new maps can't drift out of sync.
4. **Build rule:** batteries go on sand or grass tiles that touch a channel tile, including diagonally. Rock is never buildable. Sea tiles beside the channel are kept free for HMS Victory later.
5. **Events instead of callbacks.** `game.update()` appends plain event objects to `state.events`; the renderer (and later audio) read them each frame. Keeps logic free of drawing and sound.
6. **Projectiles are simulated.** Shots travel (musket balls at 14 tiles/s) and home on their target; if the target sinks first the shot lands as a miss (splash). This gives miss splashes for free and suits slow cannon shot later.
7. **Fixed 1/60 s logic step.** Deterministic, and 2× speed is just more steps per frame. Frame time is capped at 0.25 s so a background tab doesn't fast-forward the battle.
8. **Starting numbers.** £150 and 20 lives (from the brief). Gunboat: 50 hp, 1.2 tiles/s, £8 bounty. Royal Marines: £50, range 2.5, 7 damage every 0.6 s, can hit Raiders. Wave clear bonus: £20 + £5 per wave index. These are first guesses for phase 3 to balance.
9. **Three starter waves of gunboats (5, 8, 12 ships) for The Nile.** The brief asked for one simple wave; three let the build, next-wave, bonus and victory flow all be exercised. Phase 2 replaces them with 15 waves.
10. **Targeting modes already in logic.** `towers.findTarget` supports first, last, strongest and closest; every battery defaults to first. Phase 2 only needs to add the interface.
11. **Selling returns 70% of `tower.spent`.** `spent` starts at the build cost; upgrades should add to it.
12. **Minimal interface for now.** HUD (prize money, lives, wave), shop, battery panel with Sell, next-wave line, Start/Next wave, Pause, and a shared overlay for pause/victory/defeat with "Fight again". Keys: 1 picks Royal Marines, Space pauses, Esc or right-click cancels. Phase 2 replaces this with the full screens.
13. **`node --test tests/` entry point.** On Node 22 a folder argument is resolved as a module, so `tests/index.js` loads every `*.test.js` beside it. Works on older and newer Node too.
14. **Coastline drawing.** Land is drawn once to an offscreen canvas as merged shapes (shallows, foam, beach, then grass inset), so tiles read as one coast. Water and wavelets are animated each frame underneath it.

## Phase 2: battles and progress (2026-12-20)

1. **Copenhagen map:** a narrow channel with five tight turns that doglegs between Middle Ground sandbanks and the city shore along the south. Lots of sand beside the channel, so plenty of build sites but short stretches between turns.
2. **Trafalgar map:** mostly open sea, a 56-tile serpentine route from the north edge to the south edge (Nile is 28, Copenhagen 38), with Cape Trafalgar on the west and east edges and small islets to build on. Longer route means more time under fire, so phase 3 balances its waves to be the hardest.
3. **`BATTLE_ORDER` and `unlockedBy` live in map.js** beside the battle definitions, so a new battle is one entry. Copenhagen is unlocked by winning The Nile, Trafalgar by Copenhagen.
4. **save.js API** (agreed with the screens thread): `isUnlocked(id)`, `getStars(id)`, `recordResult(id, livesLeft, won)` returning stars earned, `starsFor(livesLeft)`, plus `isVictoryUnlocked()` (HMS Victory after The Nile) and `totalStars()`. Stars: 3 = 20 lives left, 2 = 10+, 1 = won.
5. **One localStorage key, `ee.progress`,** holding `{ battles: { id: { stars, bestLives, plays } } }`. Only the best stars and best lives are kept. Settings use `ee.settings` (screens thread). Storage is injected (`createStore(storage)`) so tests use a fake; every read and write is in try/catch and progress falls back to memory.
6. **main.js saves the result itself** when it sees `victory` or `defeat`, once per battle, so progress is saved even before the end screens exist. `recordResult` keeps the best, so the interface calling it too is harmless.
7. **`app.startBattle(id)`** refuses locked battles and builds a new renderer, because the coastline layer is drawn once per map.
8. **Battles without waves borrow The Nile's** (`getWaves` fallback) so Copenhagen and Trafalgar are playable now; the waves thread replaces this with 15 waves per battle.

## Sound (2026-12-20)

1. **One module, `js/audio.js`, driven by game events.** main.js passes each frame's `state.events` to `EE.audio.handleEvents()`, so logic stays silent and new events only need a line in `soundsForEvent`. Loaded before ui.js; works in Node for tests (a fake AudioContext checks every recipe builds).
2. **All sounds synthesised.** Cannons are a falling sine thump plus filtered noise (lower filter and longer tail for big guns), muskets a short high noise crack, splashes swept band-passed noise, creaking wood a pitch-bending sawtooth through a narrow filter, the ship's bell inharmonic sine partials struck twice, the bosun's whistle a rising sine with a warble, the fanfare filtered sawtooth "brass", the defeat drum four low sine hits.
3. **Event to sound:** fire by battery (Marines musket; carronade and long gun deep cannon; chain-shot sharp cannon; HMS Victory a rolling broadside; unknown batteries a mid cannon), hit thud, miss and carronade burst splash, sunk creak plus big splash, spawn of a ship of the line or flagship creak, build bosun's whistle, sell coins, upgrade two rising notes, signal a short brass call, wave start bell, victory fanfare, defeat drum, leak a falling two-note sigh. Menus can `play("click")`.
4. **Throttle per sound.** The same sound can't restart within a short gap (40 ms musket, 300 ms broadside, etc.), so many batteries firing at 2× speed don't clip; a compressor on the master bus catches the rest.
5. **Volume and mute live in audio.js**, saved to localStorage `ee.audio` (try/catch). Gain is volume squared so the slider feels even. The settings screen (screens thread) calls `setVolume`, `setMuted`, `getVolume`, `isMuted`, `onChange`; no HUD markup is added here to avoid clashing with that work. M toggles mute.
6. **Unlock on first gesture.** Browsers block audio until a click or key press, so the first pointerdown or keydown anywhere creates/resumes the AudioContext; sounds before that are skipped silently.

## Phase 2: batteries, upgrades and the signal (2026-12-20)

1. **Three levels per battery: built at level 1, two upgrades.** "Three upgrade levels" read as levels 1–3, which matches what the interface thread shows. Stats for each level live in `TOWER_TYPES[type].levels`; the top-level `range`/`damage`/`reload` mirror level 1 for the shop.
2. **Upgrade prices add to `tower.spent`,** so selling returns 70% of build plus upgrades.
3. **Battery roster and first-guess numbers** (phase 3 balances): Marines £50 (fast, cheap, hits Raiders); Carronade £80 (range 2, 1.8 s reload, 22 damage, 0.9-tile splash at 60% to neighbours, no Raiders); Chain-shot £70 (3 damage, slows ships to 55% speed for 2 s, stronger and longer with upgrades, no Raiders); Long-gun £120 (range 4.5, 45 damage, 2.6 s reload, hits Raiders); HMS Victory £350 (range 3, 40 damage per broadside, 2.4 s reload, hits Raiders). Chain shot can't hit Raiders: the brief only names Marines and Long-guns as able to.
4. **Raider detection is loose on purpose:** an enemy counts as a Raider if its type is `raider` or it or its type has `raider`/`shallow` set, so the ships thread can pick either name.
5. **Slow is applied in game.js, not enemies.js:** the move step is scaled by `slowFactor` while `slowTimer` runs. Strongest slow and longest timer win when hits overlap. Keeps enemies.js free for the ships thread.
6. **HMS Victory** moors on an open-sea tile (`.`) touching the channel, one per battle, locked unless `createGame(id, { unlocked: ["victory"] })` or `state.unlocked.victory = true` (main.js passes it when `save.isVictoryUnlocked()`, i.e. after winning The Nile). She lies along the nearest stretch of channel and every reload fires one shot to each side (port and starboard), each at the best target on that side by her targeting mode.
7. **England Expects signal:** 50% faster reload for 10 s; ready again 60 s after it is raised (the recharge counts from raising, not from when it ends). It can be raised between waves too, but the timer still runs. API: `useSignal`, `signalStatus` → `{ active, ready, charge, remaining }`. Events `signal` and `signalEnd`.
8. **`towers.updateTower` returns an array of shots** (empty, one, or two for a broadside) instead of one shot or null.
9. **Left ui.js to the interface thread.** Its panel calls `game.upgradeTower`, `towers.upgradeCost`, `game.setTargetMode`, `game.useSignal` and `game.signalStatus`, which this thread provides. Drawing for the new batteries, level chevrons, shot types, carronade bursts, broadside smoke and the signal flags is in render.js.

## Screens and interface (2026-12-20)

1. **Three screens plus overlays.** `title`, `select` (sea chart) and `game` are sections swapped by `app.showScreen`; pause, victory and defeat are cards over the battle canvas so the battle stays visible behind them; settings is one modal reachable from the title and the pause menu. The loop only simulates on the game screen, and never while paused or in settings.
2. **Menu buttons use `data-action`,** handled by one delegated click listener in screens.js. Adding a button is markup plus one `case`.
3. **Interface rules live in `js/controls.js`, which runs in Node:** key mapping, the battle list with unlocks and stars, star rules, the battery panel's numbers and the wave preview. They are tested without a browser.
4. **Features from parallel threads are feature-detected.** The panel shows Upgrade only if `game.upgradeTower` and `towers.upgradeCost` exist, the signal button only if `game.signalStatus` exists, and progress falls back to session memory if `save.js` is missing. Names were agreed with the batteries, battles and sound threads, so merge order does not matter.
5. **Sea chart is drawn on a canvas from rough lon/lat coastlines** (Britain, Europe, Scandinavia, North Africa, main islands), with lat/long lines, rhumb lines, a compass rose and Nelson's course in dotted red. Battle cards are DOM buttons placed at each battle's real position, so they stay crisp and clickable. Locked battles say what to win first.
6. **Settings use audio.js as the source of truth** (it already saves `ee.audio`), so there is no second settings store. A HUD note button mutes; the settings modal has volume and mute.
7. **Keys:** Space pause, 1–5 pick a battery, S signal, F toggles 1×/2×, Enter starts the next wave, Esc cancels a pick or selection and otherwise opens the pause menu; M mute comes from audio.js. Keys are ignored while typing in a slider or with Ctrl/Cmd held.
8. **Shop and preview icons reuse the battle artwork** (`render.drawTower`, `render.drawShip` on small canvases), so new batteries and ships appear in the interface with no extra work.
9. **Leaving the tab during a wave pauses the battle,** so a player who switches away doesn't come back to lost lives.
10. **HMS Victory is passed to `createGame` as unlocked** when `save.isVictoryUnlocked()` is true; a locked shop item explains it unlocks after The Nile.

## Phase 2: enemy ships and waves (2026-12-20)

1. **Six ship types** (hp / speed in tiles per s / prize £ / lives lost if it slips past): Gunboat 50 / 1.2 / 8 / 1, Cutter 28 / 2.1 / 6 / 1, Ship of the line (`liner`) 260 / 0.7 / 24 / 2, Longboat 12 / 1.5 / 2 / 1, Raider 65 / 1.35 / 12 / 1, Flagship 1200 / 0.45 / 150 / 5. Big ships cost more than one life so letting the flagship through hurts, but one leak alone can't end a battle.
2. **Raider shortcut is computed, not drawn by hand.** `map.findShortcut` finds the shortest 8-direction water route (sea or channel, never cutting a land corner) from the channel's entry to its exit, then pulls it tight into straight legs with a 0.3-tile clearance. Every map gets a raider route for free; a battle can still set `raiderWaypoints` to override. Each enemy now carries its own `path`; `map.raiderPath` sits beside `map.path`. If no water route exists the raider follows the channel.
3. **Raiders carry `raider: true`** (on the ship and its type), which the batteries thread's `towers.canHit` already reads, so batteries without `hitsRaiders` never target them.
4. **"First"/"last" now go by sailing distance left** (`path.length - dist`), not distance sailed, because raiders sail a shorter route. "Strongest" breaks ties the same way.
5. **Longboat flotillas are a wave-group option**, not a separate ship: `bunch` boats 0.35 s apart, `gap` seconds between packs, each boat offset sideways (`lane`, deterministic by id) so a pack rows abreast instead of in single file.
6. **Waves are hand-written per battle plus a health curve.** Each battle has 15 hand-mixed waves; health is multiplied by `base * (1 + growth * waveIndex)`: Nile 1.0/0.12, Copenhagen 1.15/0.14, Trafalgar 1.3/0.17. Every battle uses all six ships and ends with the flagship (with escorts) on wave 15. Copenhagen leans on raiders and sandbanks-style packs; Trafalgar on lines of liners. A headless greedy run on The Nile with only level-1 marines wins with about 15 lives, so the numbers will need tuning in phase 3 once all batteries and upgrades exist.
7. **Next-wave preview** builds on the interface thread's panel: `waves.wavePreview` gives ship types in arrival order with flotilla counts, and `controls.wavePreview` adds names, a `boss` flag and a tooltip saying what each ship does. Longboats read as "12× Longboats in 2 flotillas"; the flagship's row and the heading are marked in red.
8. **The flagship always shows its health bar** and its wave opens with "The enemy flagship is coming!". `waveStart` and `spawn` events carry `boss` for sound to use.

## Phase 3: playtest, balance and polish (2026-12-20)

1. **Balance is measured with a headless player** (`tests/bot.js`). It builds on the tiles covering the most route, upgrades, raises the signal and spends during waves, following one of several plans (Marines only, a mix, heavy guns, slowers, no upgrades). `node tests/bot.js` prints every battle against every plan; `tests/balance.test.js` guards the targets below. The bot places batteries better than most people, so its results are a ceiling.
2. **Targets:** The Nile is won by every plan but Marines alone lose lives; Copenhagen beats Marines-only and is won by mixed plans; Trafalgar is lost by Marines-only and by most plans, and only a good mixed build wins. Measured as the largest ship-health multiplier the best plan survives: about 1.5 at The Nile, 1.2 at Copenhagen, 1.1 at Trafalgar.
3. **Armour on big ships** (ship of the line 4, flagship 6, taken off every hit, never below 1). Before this, Royal Marines alone won every battle with no losses; now muskets barely dent the big ships and heavy guns matter. The preview tooltip says so.
4. **Battery changes:** Marines reload 0.6 → 0.65 s. Long-gun range 4.5/5.0/5.6 → 4.0/4.4/4.9, because on winding routes it covered so much channel that guns-only builds were flawless. Chain shot now catches neighbouring ships too (splash 0.5/0.6/0.7 tiles, slow 50/42/34% for 2.2/2.6/3 s), so it is worth building against flotillas. HMS Victory £350 → £300 and 60/85/120 damage per side (was 40/58/80): she was too weak for her price to be worth saving for.
5. **Wave health curves:** Nile 1.0 + 16% a wave, Copenhagen 1.05 + 17%, Trafalgar 1.25 + 29%. Wave lists are unchanged.
6. **Trafalgar's Raider shortcut stays** (20 tiles against 56 for the channel). It is what makes Trafalgar different: Raiders must be covered by Marines, Long-guns or HMS Victory in open water. The balance tests include it.
7. **Send the next wave early** (missing from phase 2): once every ship of a wave is at sea, Next wave pays that wave's clear bonus at once plus an early bonus (£10 + £3 a wave), shows the next wave's preview, and labels the button with the reward. A new `earlyWave` event shows a banner and plays coins.
8. **Fixes:** ships of the line now creak as they come on (audio used a wrong type id); only one big banner shows at a time; chart latitude and longitude labels moved inside the frame; chain-shot bursts draw as a pale whirl instead of the carronade's flash.
9. **Sound levels checked by rendering every recipe offline in Chromium** (peak and loudness). The broadside was more than twice as loud as other guns and is now mixed lower; the creak was too quiet under the sinking splash and is louder; the bosun's whistle on every build was a little piercing and is softer.
10. **Art left as it is apart from the fixes above.** Ships, water, coast, batteries and the parchment interface already share one palette and line weight; checked at 800, 1024, 1280 and 1440 px wide.

## Raider look and route marker (2026-12-20)

1. **Raiders get rust-red sails, a longer black pennant, and their shortcut is drawn as a faint dashed red line while any Raider is afloat.** In playtesting a Raider was taken for a Cutter leaving the channel: both are small ships with fore-and-aft sails, and the Raider's were white too. Logic was already right (only types with `raider: true` get `map.raiderPath`; a new test sails every ship type on every map to prove it), so the fix is visual.

## Ship's Log: each battery's battle record (2026-12-20)

1. **Track both damage and ships sunk, and call it the "Ship's Log".** Kills alone flatter the battery that lands the last shot and hide Chain-shot (little damage, few sinkings, big help). Damage shows the real work; sinkings are the satisfying number. Shots fired and damage per shot round it out. A ship's log is the period's own record of what a ship did, so the name fits.
2. **Damage counts only hull actually knocked off** (after armour, never overkill), so the numbers add up to the ships' total health and a Long-gun finishing a weak boat isn't credited with 95.
3. **A sinking is credited to the battery whose shot sank the ship**, including a splash hit. A shot still in flight from a sold battery is not counted anywhere.
4. **The record lives on the battery (`tower.log`) and resets when it is sold**; it is not saved between battles. The panel's log values update in place each frame, so the rest of the panel (buttons) isn't rebuilt on every hit.

## Version 2, phase 1: the 3D foundation (2026-12-20)

1. **Version 1 is kept.** The tag `v1` should point at `d4ba9b0` (main before version 2). The sandbox's git proxy refused to push tags, so the tag is created by hand on GitHub (Releases, "Draft a new release", tag `v1`, target that commit).
2. **Three.js 0.159.0** (the last release with a classic, non-module build), from `npm pack three@0.159.0`, `build/three.min.js` saved as `js/vendor/three.min.js`. One change: its first line, a `console.warn` saying the classic build is deprecated, is replaced by `void 0,` so the game opens with a clean console. Original sha256 `7b1c5d75…a585`. Defines the global `THREE`.
3. **10 waves per battle.** Each battle's 15 hand-mixed waves were cut to 10, keeping the shape: waves 1–2 teach (gunboats, then cutters), waves 3–7 bring in flotillas, Raiders and ships of the line, waves 8–9 mix everything, wave 10 is the flagship with escorts. With five fewer waves there is less prize money, so health growth per wave was retuned with the headless bot: Nile 1.0 + 18% a wave, Copenhagen 1.05 + 13%, Trafalgar 1.25 + 28%. The balance tests pass unchanged; phase 3 rebalances with the new batteries.
4. **Renderer chooser.** `js/render.js` is now a small chooser (`EE.render`) that main.js and ui.js talk to. It uses the 3D view (`EE.render3d`) when Three.js loaded and WebGL works, and otherwise the version 1 view, now `js/render2d.js` (`EE.render2d`, unchanged apart from its name). `?renderer=2d` in the address forces 2D. The two views use two canvases in `#canvas-wrap` (`#game` for 2D, `#game3d` for WebGL; only one is shown). `EE.render.drawShip/drawTower/TILE_SIZE` still point at the 2D art for shop and preview icons.
5. **Input goes through the renderer.** ui.js asks `EE.render.pickTile(renderer, clientX, clientY)` for the tile under the pointer (3D casts a ray at the land-top heights, then the sea). Right-click cancels on mouse-up unless the right button turned the camera (`EE.render.rightDragged`). R and the ⟳ HUD button reset the camera (`controls.keyAction` returns `camera`).
6. **3D world units are tiles.** World x = tile x, world z = tile y, y is up, sea level is 0. A 2D game angle `a` (y down the map) faces `(cos a, 0, sin a)`, which is `rotation.y = -a`. Land tops: sand 0.16, grass 0.3, rock 0.48 (`world3d.HEIGHT`, `world3d.heightAt`). Models are built facing +x at the origin; render3d places them.
7. **One WebGL renderer per canvas, reused for every battle** (browsers allow only a few contexts). A battle gets a fresh scene; the old one is disposed. Graphics quality is `"high"` or `"low"`, saved in localStorage `ee.graphics` (`render3d.loadQuality/saveQuality`), and read when a battle starts. High: shadows, pixel ratio up to 2, finer sea. Low: no shadows, pixel ratio 1.
8. **Camera** (`js/camera3d.js`): a three-quarter view (55° down) that fits the whole map. Scroll or pinch zooms from 45% to 112% of that distance, towards the cursor; zoomed in, the view may drift towards the cursor but is pulled back to the centre as you zoom out. Right-drag turns up to 35° either way and tilts 34°–74°. Everything eases; `reset` eases back.
9. **Labels over the 3D view are HTML** (`#overlay3d`, made by overlay3d.js) placed by projecting world points each frame: health bars (damaged ships, the flagship always), floating prize money, level-up text and banners. Text stays sharp at any zoom and is styled with the rest of the interface in style.css. Build sites, the hovered tile, range rings, the ghost battery and the Raider shortcut are drawn in the scene (`rd.groups.markers`).

### How the 3D code is split, for the phase 2 threads

Each file is an IIFE that sets one `window.EE.<name>`; browser only (Three.js), so not loaded by Node tests. render3d.js calls the others; the others never call render3d except for `groundPoint`. Load order (tested in `tests/scripts.test.js`): render2d, vendor/three.min.js, camera3d, world3d, ships3d, towers3d, effects3d, overlay3d, render3d, render.

| File | Owner in phase 2 | Entry points render3d relies on |
|---|---|---|
| `render3d.js` | shared core: change only to add a hook | `create(canvas, map)`, `draw(rd, state, view, dt, time)`, `handleEvents(rd, events, state)`, `pickTile`, `groundPoint`, `resetCamera`, `dispose`, quality |
| `world3d.js` | world and effects | `build(rd)`, `update(rd, state, dt, time)`, `heightAt(rd, c, r)`, `pickHeights(rd)`, `seaHeight(x, z, time)`, `LIGHTING[battleId]` |
| `effects3d.js` | world and effects | `init(rd)`, `handleEvents(rd, events, state)`, `update(rd, state, dt, time)`; also draws shot in flight |
| `ships3d.js` | ships | `MODELS[type](enemy)` → Object3D facing +x with `userData.body`; `create(type, enemy)`, `update(obj, enemy, dt, time)`, `sink(obj, dt, time)` → false when gone; `LOOK[type].mastH` (overlay uses it for bar height) |
| `towers3d.js` | batteries | `MODELS[type](tower)` → Object3D (rebuilt when `tower.level` changes) with optional `userData.gun`/`userData.barrel`; `create(tower)`, `update(obj, tower, dt, time)`, `ghost(type, heading)` |
| `overlay3d.js` | interface | `init(rd)`, `handleEvents`, `update(rd, state, view, dt, time)`, `project(rd, x, y, z)`, `dispose` |
| `camera3d.js` | interface | `create(rd, canvas)`, `update(cam, dt)`, `reset(cam)`, `LIMITS`, `DEFAULT` |

The `rd` object (one per battle) holds `scene`, `camera`, `gl`, `map`, `battleId`, `quality`, `time`, `width`/`height` (CSS px), `cam`, `groups` (`world`, `ships`, `towers`, `effects`, `markers`: add to your own group), `ships`/`towers` (id → model), `sinking`, `sun`, `lighting`, `sea`. A part that needs per-battle state keeps it on `rd` under its own key (`rd.fx`, `rd.ov`, …). Materials or geometries shared between models set `userData.shared = true` so removal doesn't dispose them. New files (music.js, a title flyover, …) go in index.html in the right place and in the order test.
