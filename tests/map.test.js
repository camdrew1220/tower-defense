const test = require("node:test");
const assert = require("node:assert");
const M = require("../js/map.js");

test("The Nile map is 20 by 12", () => {
  const map = M.createMap("nile");
  assert.strictEqual(map.tiles.length, 12);
  map.tiles.forEach((row) => assert.strictEqual(row.length, 20));
});

test("channel tiles match the path exactly", () => {
  for (const id of Object.keys(M.BATTLES)) {
    const def = M.BATTLES[id];
    const map = M.createMap(id);
    const onPath = M.pathTiles(def.waypoints);
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) {
      const isChannel = map.tiles[r][c] === M.TILE.CHANNEL;
      assert.strictEqual(isChannel, !!onPath[c + "," + r], `${id} tile ${c},${r}`);
    }
  }
});

test("batteries can only go on sand or grass beside the channel", () => {
  const map = M.createMap("nile");
  assert.ok(M.isBuildable(map, 4, 3), "sand beside channel");
  assert.ok(!M.isBuildable(map, 5, 2), "channel itself");
  assert.ok(!M.isBuildable(map, 0, 11), "land far from channel");
  assert.ok(!M.isBuildable(map, 10, 0), "open sea");
  assert.ok(!M.isBuildable(map, 99, 99), "off the map");
  let count = 0;
  for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) if (M.isBuildable(map, c, r)) count++;
  assert.ok(count >= 15, "enough build sites: " + count);
});

test("positionAt walks the path and reports heading", () => {
  const path = M.buildPath([[0, 0], [4, 0], [4, 3]]);
  assert.strictEqual(path.length, 7);
  assert.deepStrictEqual(M.positionAt(path, 2), { x: 2.5, y: 0.5, angle: 0 });
  const p = M.positionAt(path, 5);
  assert.strictEqual(p.x, 4.5);
  assert.strictEqual(p.y, 1.5);
  assert.ok(Math.abs(p.angle - Math.PI / 2) < 1e-9);
  assert.deepStrictEqual(M.positionAt(path, 99), { x: 4.5, y: 3.5, angle: Math.PI / 2 });
});

test("all three battles exist in campaign order and are 20 by 12", () => {
  assert.deepStrictEqual(M.BATTLE_ORDER, ["nile", "copenhagen", "trafalgar"]);
  for (const id of M.BATTLE_ORDER) {
    const def = M.BATTLES[id];
    assert.ok(def.name && def.place && def.year && def.note, id + " has its battle-select text");
    const map = M.createMap(id);
    assert.strictEqual(map.tiles.length, 12, id);
    map.tiles.forEach((row) => assert.strictEqual(row.length, 20, id));
  }
  assert.strictEqual(M.BATTLES.copenhagen.unlockedBy, "nile");
  assert.strictEqual(M.BATTLES.trafalgar.unlockedBy, "copenhagen");
});

test("each battle has enough build sites and water beside the channel", () => {
  for (const id of M.BATTLE_ORDER) {
    const map = M.createMap(id);
    let build = 0, sea = 0;
    for (let r = 0; r < map.rows; r++) for (let c = 0; c < map.cols; c++) {
      if (M.isBuildable(map, c, r)) build++;
      if (map.tiles[r][c] === M.TILE.SEA && M.besideChannel(map, c, r)) sea++;
    }
    assert.ok(build >= 15, id + " build sites: " + build);
    assert.ok(sea >= 4, id + " sea tiles beside the channel (for HMS Victory): " + sea);
  }
});

test("routes start and end off the map, and get longer battle by battle", () => {
  const lengths = M.BATTLE_ORDER.map((id) => {
    const wp = M.BATTLES[id].waypoints;
    const off = ([c, r]) => c < 0 || r < 0 || c >= M.COLS || r >= M.ROWS;
    assert.ok(off(wp[0]) && off(wp[wp.length - 1]), id + " route enters and leaves off the map");
    return M.createMap(id).path.length;
  });
  assert.ok(lengths[0] < lengths[2] && lengths[1] < lengths[2], "Trafalgar is the longest: " + lengths);
  assert.ok(M.BATTLES.copenhagen.waypoints.length > M.BATTLES.nile.waypoints.length, "Copenhagen has more turns");
});
