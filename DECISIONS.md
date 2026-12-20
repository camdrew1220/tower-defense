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
