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
