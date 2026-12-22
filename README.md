# England Expects

A tower defence game in the age of sail, 1798–1805. Enemy ships sail up the channel; spend prize money on shore batteries to sink them before they slip past the line. Survive all 10 waves to win the battle.

## Start
Play online: **https://camdrew1220.github.io/tower-defense/**

Or offline: open `index.html` in any modern browser. Double-clicking it is fine: no install, no server, no internet needed.

Press **Set Sail**, then pick a battle on the Admiralty chart. Click anywhere once to wake the sound (browsers keep games quiet until you do).

## The campaign
1. **The Nile** (Aboukir Bay, 1798): a wide bay and a simple curving channel. Winnable with a sensible build, but not without thought.
2. **Copenhagen** (1801): a narrow channel past sandbanks with tight turns. Unlocked by winning The Nile.
3. **Trafalgar** (1805): open sea, a long winding route and the toughest fleets. Unlocked by winning Copenhagen. Expect to lose a few times.

Winning The Nile also unlocks **HMS Victory** for the later battles.

Each battle's best result is saved in your browser as stars: ★★★ no lives lost, ★★ 10 or more lives left, ★ won.

## How to play
- You start with **£200** prize money and **20 lives**.
- Pick a battery in the shop (or press `1`–`7`), then click a dotted tile beside the channel to build it. The pick stays until you press `Esc` or right-click, so you can build several.
- Press **Start wave** (or `Enter`). **Approaching fleet** in the sidebar shows which ships the next wave brings (red counts mark the dangerous ones); hover a ship for what it does.
- Every ship sunk pays prize money and clearing a wave pays a bonus. Starting the next wave while ships are still sailing pays a bonus too.
- A ship that slips past costs lives: one for most, 2 for a ship of the line, 5 for the flagship. The red and white buoys and chain mark the line, and the fort beside it fires its gun and lights its beacon each time one gets past.
- Click a built battery to see its range and numbers (what the next upgrade improves is in green), **upgrade** it (levels 1 to 3), **sell** it (70% back), or set its target: **first** (closest to escaping), **last**, **strongest** or **closest**.
- The battery panel also keeps its **Ship's Log**: ships it has sunk, damage dealt, shots fired and damage per shot.
- **England Expects** (`S`): raise the signal and every battery fires 50% faster for 10 seconds. It recharges over 60 seconds, so save it for the big waves.

### Batteries
| Key | Battery | Cost | Notes |
|---|---|---|---|
| 1 | Royal Marines | £50 | Cheap, quick muskets, one ship at a time. Hits Raiders. Weak against thick-sided ships. |
| 2 | Carronade | £80 | Short range, slow, but each shot bursts and hurts every ship nearby. Cannot hit Raiders. |
| 3 | Chain-shot | £70 | Little damage; tangles rigging so a ship and its neighbours crawl. Cannot hit Raiders. |
| 4 | Long-gun | £120 | Long range, heavy shot, slow reload. Hits Raiders. |
| 5 | HMS Victory | £275 | One per battle, moored on open water beside the channel. Fires broadsides to both sides. Hits Raiders. Unlocked by winning The Nile. |
| 6 | Fireship Dock | £90 | Built on land beside the channel. When enemies come near it sends a small burning fireship up the channel against them. It rams the first ship it meets and sets it alight; fire ignores armour and spreads to ships close by. Enemy guns can sink a fireship before it arrives. Upgrades: faster launches, then bigger fires and two fireships at once. Cannot hit Raiders. |
| 7 | Semaphore Station | £140 | A shutter telegraph that fires nothing. Every battery in its range gets +15% range and reloads 15% faster (22% and 30% with upgrades). Several stations don't add up: the strongest one applies. Dashed lines show which batteries it boosts. |

Every battery has three levels, and each level looks grander. Fireship docks and semaphores have no target setting; every other battery does.

### Enemy ships
- **Gunboat**: average speed and health.
- **Cutter**: quick and lightly built.
- **Longboat flotilla**: packs of tiny boats rowing abreast. Carronades and chain shot love them.
- **Ship of the line**: slow, tough and thick-sided; musket balls barely dent her (each hit loses 4 damage).
- **Raider**: shallow draft, so it cuts straight across the open water instead of following the channel. Only Marines, Long-guns and HMS Victory can hit it, so cover its shortcut too.
- **Flagship**: a huge armoured three-decker on the last wave of each battle.

### Tips
- Build Marines first, then add Carronades and Chain-shot at the bends where ships bunch up.
- Long-guns on a headland inside a bend cover two stretches of channel at once.
- Watch the wave preview for Raiders and ships of the line, and build for them before the wave starts.
- A Fireship Dock just before a bend is best against ships of the line and the flagship: fire burns through their thick sides.
- Put a Semaphore Station in the middle of your best guns, not at the edge, so it boosts as many as it can.
- HMS Victory is at her best moored inside a bend, where her broadsides reach two stretches of channel.

## Sandbox
A place to try batteries and upgrades freely. Press **Sandbox** on the title screen or the Admiralty chart and pick any of the three maps (it's always open, even before you've won anything).

- Prize money and lives are unlimited (shown as ∞). Every battery is available, HMS Victory too, upgrades are free and instant, and selling gives back everything.
- No waves come on their own. In the **Send ships** panel pick a ship (any of the six, Raider and Flagship included), pick 1, 5 or 10, and press **Send**. **Clear the sea** removes every ship; **Reset map** removes every battery.
- Click a battery to compare its numbers: damage per shot, reload, range, and the damage it has dealt, ships it has sunk and damage a second since it was built. A `*` means a Semaphore or the signal is speeding it up (hover for which).
- Speed goes 1×, 2× and 4× (`F` or the speed button), and the signal has no recharge.
- Nothing is saved: no stars and no unlocks.

### Keys
`Space` pause · `1`–`7` pick a battery · `S` signal · `F` speed (1×/2×, and 4× in the sandbox) · `Enter` start the next wave · `R` reset the view · `M` mute · `Esc` cancel or open the pause menu

The battle is shown in 3D: scroll (or pinch) to zoom, right-drag to turn the view a little. On a computer without WebGL the game falls back to the flat 2D view.

Each battle has its own light and weather: The Nile turns from afternoon to sunset to night, Copenhagen starts in grey mist that thins as the battle goes on, and Trafalgar is bright midday with a big rolling swell.

Settings are on the title screen and in the pause menu: master, music, sound effect and ambience volumes, mute, graphics quality (**High**: shadows and soft light; **Low** for slower computers), reset the view, and the Nile tutorial tips (shown the first time you play The Nile; skip them any time).

To force the flat 2D view, open `index.html?renderer=2d`.

## Develop
- Tests: `node --test tests/`. They include balance checks that play whole battles with a headless player.
- Balance report: `node tests/bot.js` plays every battle with several build plans and prints the results.
- See CLAUDE.md for layout and conventions, and DECISIONS.md for design choices and their reasons.
