// Sanity-check every level. Run: node tools/check_levels.js
// Fails on: negative two-way trails, negative trails outside cursed levels, unreachable home,
// and any layout problem (overlapping labels, trails under spots, things off the board).
// Prints the best route, Dijkstra's route and the greedy route for each level.
const { LEVELS } = require('../levels.js');
const G = require('../graph.js');
const { simulateZombie } = require('./sim.js');
let bad = 0;
const fail = msg => { console.log('  !! ' + msg); bad++; };

for (const L of LEVELS) {
  for (const e of L.edges) {
    const w = G.weight(e);
    if (w < 0 && !e.oneway) fail(`${L.id}: two-way trail ${e.a}-${e.b} has negative weight ${w}`);
    if (w < 0 && !L.cursed) fail(`${L.id}: negative trail ${e.a}-${e.b} outside a cursed level`);
  }
  const best = G.bestRoute(L, L.start, L.home);
  if (!best) { fail(`${L.id}: home is unreachable`); continue; }
  G.layoutProblems(L).forEach(p => fail(`${L.id}: ${p}`));

  const s = G.dijkstraStart(L, L.start);
  while (!s.done.includes(L.home)) G.dijkstraLight(L, s, G.frontier(L, s)[0]);

  // Greedy walker: always the cheapest trail to a spot it hasn't visited.
  let u = L.start, cost = 0;
  const seen = new Set([u]), path = [u];
  while (u !== L.home && path.length < 30) {
    const o = G.outEdges(L, u).filter(x => !seen.has(x.to)).sort((x, y) => x.w - y.w)[0];
    if (!o) break;
    cost += o.w; u = o.to; seen.add(u); path.push(u);
  }
  const greedy = u === L.home ? `${cost} via ${path.join('>')}` : `stuck at ${u}`;
  // Zombie levels: a player who re-plans every step must survive; one who never re-plans should lose more.
  if (L.sabotageEvery) {
    const hearts = L.hearts || 10;
    const sim = simulateZombie(L);
    if (sim.smart >= hearts) fail(`${L.id}: a re-planning player loses ${sim.smart} of ${hearts} hearts`);
    if (!(sim.stubborn > sim.smart)) fail(`${L.id}: never re-planning (${sim.stubborn}) is no worse than re-planning (${sim.smart})`);
    console.log(`${L.id}: with the zombie, re-planning loses ${sim.smart} of ${hearts} hearts; never re-planning loses ${sim.stubborn}`);
  }
  console.log(`${L.id}: best ${best.cost} (${best.route.length - 1} trails) via ${best.route.join('>')} | ` +
    `dijkstra ${s.dist[L.home]} | greedy ${greedy}`);
}
process.exit(bad ? 1 : 0);
