// The battle-select chart's geography: every battle has a place on it, the
// miniatures stand in open water and the campaign's courses keep to the sea.
const test = require("node:test");
const assert = require("node:assert");
const geo = require("../js/chartgeo.js");
const map = require("../js/map.js");

test("the coastlines load and Europe is where it should be", () => {
  assert.ok(geo.rings.length > 100);
  assert.ok(geo.isLand(2.35, 48.86), "Paris is on land");
  assert.ok(geo.isLand(-3.7, 40.42), "Madrid is on land");
  assert.ok(!geo.isLand(-20, 45), "the Atlantic is sea");
  assert.ok(!geo.isLand(18, 34), "the Mediterranean is sea");
  const c = geo.project(geo.VIEW.lon0, geo.VIEW.lat0);
  assert.ok(Math.abs(c.x) < 1e-9 && Math.abs(c.y) < 1e-9);
});

test("every battle has a site, and its miniature stands at sea", () => {
  for (const id of map.BATTLE_ORDER) {
    const s = geo.SITES[id];
    assert.ok(s, id + " has a chart site");
    assert.ok(!geo.isLand(s.piece[0], s.piece[1]), id + " miniature is at sea");
  }
});

test("the courses between battles never cross the land", () => {
  for (const r of geo.ROUTES) {
    assert.ok(geo.SITES[r.from] && geo.SITES[r.to]);
    geo.smoothCourse(r.points, 12).forEach((p, i) => {
      assert.ok(!geo.isLand(p[0], p[1]), r.from + " to " + r.to + ": point " + i + " (" + p[0].toFixed(2) + ", " + p[1].toFixed(2) + ") is on land");
    });
  }
});
