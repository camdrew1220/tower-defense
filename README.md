# England Expects

A tower defense game in the age of sail. French ships sail up the channel; spend prize money on shore batteries to sink them before they slip past the line.

## Play
Open `index.html` in any modern browser (double-clicking it is fine; no install or server needed).

- Click **Royal Marines** in the shop (or press `1`), then click a dotted tile beside the channel to build.
- Press **Start wave**. Each ship sunk earns prize money; clearing a wave pays a bonus.
- Each ship that gets past costs a life. Lose all 20 and the battle is lost.
- Click a battery to see its range or sell it. `Space` pauses, `Esc` cancels.

## Develop
Run the tests with `node --test tests/`. See CLAUDE.md for layout and conventions, and DECISIONS.md for design choices.
