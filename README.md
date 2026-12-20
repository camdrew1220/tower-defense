# England Expects

A tower defence game in the age of sail, 1798–1805. Enemy ships sail up the channel; spend prize money on shore batteries to sink them before they slip past the line. Survive all 10 waves to win the battle.

## Start
Open `index.html` in any modern browser. Double-clicking it is fine: no install, no server, no internet needed.

Press **Set Sail**, then pick a battle on the Admiralty chart. Click anywhere once to wake the sound (browsers keep games quiet until you do).

## The campaign
1. **The Nile** (Aboukir Bay, 1798): a wide bay and a simple curving channel. Winnable with a sensible build, but not without thought.
2. **Copenhagen** (1801): a narrow channel past sandbanks with tight turns. Unlocked by winning The Nile.
3. **Trafalgar** (1805): open sea, a long winding route and the toughest fleets. Unlocked by winning Copenhagen. Expect to lose a few times.

Winning The Nile also unlocks **HMS Victory** for the later battles.

Each battle's best result is saved in your browser as stars: ★★★ no lives lost, ★★ 10 or more lives left, ★ won.

## How to play
- You start with **£150** prize money and **20 lives**.
- Pick a battery in the shop (or press `1`–`5`), then click a dotted tile beside the channel to build it. The pick stays until you press `Esc` or right-click, so you can build several.
- Press **Start wave** (or `Enter`). The panel shows which ships the next wave brings; hover a ship for what it does.
- Every ship sunk pays prize money and clearing a wave pays a bonus. Starting the next wave while ships are still sailing pays a bonus too.
- A ship that slips past costs lives: one for most, 2 for a ship of the line, 5 for the flagship.
- Click a built battery to see its range, **upgrade** it (levels 1 to 3), **sell** it (70% back), or set its target: **first** (closest to escaping), **last**, **strongest** or **closest**.
- The battery panel also keeps its **Ship's Log**: ships it has sunk, damage dealt, shots fired and damage per shot.
- **England Expects** (`S`): raise the signal and every battery fires 50% faster for 10 seconds. It recharges over 60 seconds, so save it for the big waves.

### Batteries
| Key | Battery | Cost | Notes |
|---|---|---|---|
| 1 | Royal Marines | £50 | Cheap, quick muskets, one ship at a time. Hits Raiders. Weak against thick-sided ships. |
| 2 | Carronade | £80 | Short range, slow, but each shot bursts and hurts every ship nearby. Cannot hit Raiders. |
| 3 | Chain-shot | £70 | Little damage; tangles rigging so a ship and its neighbours crawl. Cannot hit Raiders. |
| 4 | Long-gun | £120 | Long range, heavy shot, slow reload. Hits Raiders. |
| 5 | HMS Victory | £300 | One per battle, moored on open water beside the channel. Fires broadsides to both sides. Unlocked by winning The Nile. |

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

### Keys
`Space` pause · `1`–`5` pick a battery · `S` signal · `F` 1×/2× speed · `Enter` start the next wave · `R` reset the view · `M` mute · `Esc` cancel or open the pause menu

The battle is shown in 3D: scroll (or pinch) to zoom, right-drag to turn the view a little. On a computer without WebGL the game falls back to the flat 2D view.

Settings (volume and mute) are on the title screen and in the pause menu.

## Develop
- Tests: `node --test tests/`. They include balance checks that play whole battles with a headless player.
- Balance report: `node tests/bot.js` plays every battle with several build plans and prints the results.
- See CLAUDE.md for layout and conventions, and DECISIONS.md for design choices and their reasons.
