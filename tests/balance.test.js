// Balance guards: a headless player (tests/bot.js) plays whole battles.
// If a change to ships, batteries or waves breaks these, re-tune with
// `node tests/bot.js`, which prints every battle against every plan.
const test = require("node:test");
const assert = require("node:assert");
const bot = require("./bot.js");

const PLANS = Object.keys(bot.PLANS);

test("every battle can be won with a sensible mix of batteries", () => {
  assert.ok(bot.play("nile", "heavy").won, "nile");
  assert.ok(bot.play("copenhagen", "heavy", { victory: true }).won, "copenhagen");
  assert.ok(bot.play("trafalgar", "heavy").won, "trafalgar");
});

test("The Nile is won by every plan, but Royal Marines alone lose lives", () => {
  PLANS.forEach((p) => assert.ok(bot.play("nile", p).won, p + " lost The Nile"));
  assert.ok(bot.play("nile", "marines").lives < 20, "marines alone lost no lives");
});

test("Trafalgar is hard: Marines alone and no upgrades lose, and so do several plans", () => {
  assert.strictEqual(bot.play("trafalgar", "marines", { victory: true }).won, false);
  assert.strictEqual(bot.play("trafalgar", "noUpgrades").won, false);
  const lost = PLANS.filter((p) => !bot.play("trafalgar", p).won);
  assert.ok(lost.length >= 3, "only " + lost.join(", ") + " lost Trafalgar");
  const best = Math.max(...PLANS.map((p) => bot.play("trafalgar", p).lives));
  assert.ok(best <= 15, "Trafalgar won with " + best + " lives left");
  // ...but fair: a sound plan wins with lives to spare.
  assert.ok(best >= 5, "Trafalgar's best plan kept only " + best + " lives");
});

test("neither new battery carries Trafalgar: leaning on fireships costs many lives", () => {
  const r = bot.play("trafalgar", "fireships");
  assert.ok(!r.won || r.lives <= 12, "fireships won Trafalgar with " + r.lives + " lives left");
});

test("upgraded Royal Marines stay worthwhile late: per pound they hurt a ship of the line as much as a Long-gun", () => {
  const T = require("../js/towers.js").TOWER_TYPES, E = require("../js/enemies.js").ENEMY_TYPES;
  const perPound = (type) => {
    const def = T[type], top = def.levels[def.levels.length - 1];
    const spent = def.cost + def.levels.reduce((n, l) => n + (l.upgradeCost || 0), 0);
    return Math.max(1, top.damage - E.liner.armor) / top.reload / spent;
  };
  assert.ok(perPound("marines") >= perPound("longgun"), perPound("marines") + " vs " + perPound("longgun"));
  assert.ok(T.marines.levels[2].range >= 3.3, "level 3 Marines reach too short");
});
