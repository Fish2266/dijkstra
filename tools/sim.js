// Shared by gen_levels.js and check_levels.js: a seeded random generator and a zombie-level simulator.
// The zombie's sabotage is deterministic (see Graph.pickSabotage), so one run per kind of player is exact.
const G = require('../graph.js');

function rng(seed) { // mulberry32
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Plays a zombie level with the game's own sabotage rule, as two kinds of player:
// 'smart' takes the cheapest step available every move (re-planning as the map changes);
// 'stubborn' follows the cheapest route as it was at the start and never re-plans.
// Returns hearts lost by each (Infinity = caught by the zombie or trapped).
function simulateZombie(L) {
  const result = {};
  for (const kind of ['smart', 'stubborn']) {
    const lv = JSON.parse(JSON.stringify(L));
    let pos = lv.start, zombie = null, lost = 0, moves = 0;
    const plan = G.bestRoute(lv, pos, lv.home).route.slice(1);
    while (pos !== lv.home && moves < 40) {
      const next = kind === 'smart'
        ? G.stepOptions(lv, pos, zombie).steps[0]
        : G.outEdges(lv, pos).find(o => o.to === plan[0]);
      if (!next || next.to === zombie) { lost = Infinity; break; }
      lost += next.w; zombie = pos; pos = next.to; moves++;
      plan.shift();
      if (pos !== lv.home && moves % lv.sabotageEvery === 0) {
        const e = G.pickSabotage(lv, pos);
        if (e) e.items.push('lava');
      }
    }
    result[kind] = lost;
  }
  return result;
}

module.exports = { rng, simulateZombie };
