// Searches for hard level layouts and prints their trails as JSON to paste into levels.js.
// Run: node tools/gen_levels.js [labyrinth|deep-mine|blood-moon|nether-rails]
//
// Each candidate gets random items on its trails, then must pass strict rules (see RULES below).
// Among the ones that pass, the hardest by score is kept. Seeded, so results are reproducible.
const { ITEMS } = require('../levels.js');
const G = require('../graph.js');

const { rng, simulateZombie } = require('./sim.js');

// ---------- map shapes ----------
// 3x3 grid between the start and home, with two diagonals.
const GRID3 = {
  pos: { S: [80, 300], A: [260, 110], B: [500, 110], C: [740, 110], D: [260, 300], E: [500, 300], F: [740, 300],
         G: [260, 490], I: [500, 490], J: [740, 490], H: [920, 300] },
  edges: ['S-A', 'S-D', 'S-G', 'A-B', 'B-C', 'D-E', 'E-F', 'G-I', 'I-J', 'A-D', 'D-G', 'B-E', 'E-I', 'C-F', 'F-J',
          'C-H', 'F-H', 'J-H', 'A-E', 'I-F'],
  maxItems: 3,
};
// Same spots as GRID3, but a web through the center instead of outer columns: many ways to re-route.
const WEB3 = {
  pos: GRID3.pos,
  edges: ['S-A', 'S-D', 'S-G', 'A-B', 'B-C', 'D-E', 'E-F', 'G-I', 'I-J', 'B-E', 'E-I', 'C-H', 'F-H', 'J-H',
          'A-E', 'I-F', 'E-C', 'G-E'],
  maxItems: 2,
};
// Night of the Zombie keeps its hand-made map; only the items on its trails are searched.
const ZNIGHT = (() => {
  const L = require('../levels.js').LEVELS.find(l => l.id === 'zombie-night');
  return { pos: Object.fromEntries(L.nodes.map(n => [n.id, [n.x, n.y]])), edges: L.edges.map(e => `${e.a}-${e.b}`), maxItems: 2 };
})();
// 4 columns x 3 rows: a mine with tunnels. Some vertical shafts get removed to make a maze.
const MINE4 = {
  pos: { S: [70, 300], A: [225, 110], B: [405, 110], C: [585, 110], D: [765, 110],
         E: [225, 300], F: [405, 300], I: [585, 300], J: [765, 300],
         K: [225, 490], M: [405, 490], N: [585, 490], O: [765, 490], H: [925, 300] },
  edges: ['S-A', 'S-E', 'S-K', 'A-B', 'B-C', 'C-D', 'E-F', 'F-I', 'I-J', 'K-M', 'M-N', 'N-O',
          'A-E', 'E-K', 'B-F', 'F-M', 'C-I', 'I-N', 'D-J', 'J-O', 'D-H', 'J-H', 'O-H'],
  droppable: ['A-E', 'E-K', 'B-F', 'F-M', 'C-I', 'I-N', 'D-J', 'J-O'],
  maxItems: 2,
};

const HAZARDS = ['cobweb', 'cobweb', 'cactus', 'skeleton', 'lava', 'tnt', 'creeper'];
const FOOD = ['apple', 'bread', 'pumpkin_pie'];

// Up to `max` items. Two-way trails can't give hearts overall (walking 1 + items >= 0), so redraw until they don't.
function randomItems(rand, max) {
  for (;;) {
    const n = Math.floor(rand() * (max + 1));
    const items = [];
    for (let i = 0; i < n; i++) items.push(rand() < 0.72 ? HAZARDS[Math.floor(rand() * HAZARDS.length)] : FOOD[Math.floor(rand() * FOOD.length)]);
    if (1 + items.reduce((sum, it) => sum + ITEMS[it].cost, 0) >= 0) return items;
  }
}

function build(shape, rand, opts = {}) {
  const drop = new Set();
  if (shape.droppable) {
    const k = 2 + Math.floor(rand() * 3);
    while (drop.size < k) drop.add(shape.droppable[Math.floor(rand() * shape.droppable.length)]);
  }
  const edges = [];
  for (const key of shape.edges) {
    if (drop.has(key)) continue;
    const [a, b] = key.split('-');
    edges.push({ a, b, items: randomItems(rand, shape.maxItems) });
  }
  if (opts.rails) {
    // Turn some left-to-right trails into one-way rails; some carry food that gives hearts back.
    const forward = edges.filter(e => shape.pos[e.b][0] > shape.pos[e.a][0] && e.a !== 'S' && e.b !== 'H');
    const k = 3 + Math.floor(rand() * 2);
    for (let i = 0; i < k && forward.length; i++) {
      const e = forward.splice(Math.floor(rand() * forward.length), 1)[0];
      e.rail = true; e.oneway = true;
      e.items = rand() < 0.75 ? [rand() < 0.5 ? 'golden_apple' : 'pumpkin_pie'] : [];
      if (rand() < 0.5) e.items.push(HAZARDS[Math.floor(rand() * HAZARDS.length)]);
    }
  }
  const nodes = Object.entries(shape.pos).map(([id, [x, y]]) => ({ id, name: id, x, y, home: id === 'H' }));
  return { id: 'candidate', start: 'S', home: 'H', nodes, edges, cursed: !!opts.rails, sabotageEvery: opts.sabotageEvery };
}

// ---------- measurements ----------
function allRoutes(L) {
  const out = [];
  const walk = (u, seen, cost, path) => {
    if (u === L.home) { out.push({ cost, path: path.slice() }); return; }
    for (const o of G.outEdges(L, u)) {
      if (seen.has(o.to)) continue;
      seen.add(o.to); path.push(o.to);
      walk(o.to, seen, cost + o.w, path);
      seen.delete(o.to); path.pop();
    }
  };
  walk(L.start, new Set([L.start]), 0, [L.start]);
  return out.sort((x, y) => x.cost - y.cost);
}

function greedyCost(L) {
  let u = L.start, cost = 0;
  const seen = new Set([u]);
  while (u !== L.home) {
    const o = G.outEdges(L, u).filter(x => !seen.has(x.to)).sort((x, y) => x.w - y.w)[0];
    if (!o) return Infinity;
    cost += o.w; u = o.to; seen.add(u);
  }
  return cost;
}

function dijkstraStats(L) {
  const s = G.dijkstraStart(L, L.start);
  let corrections = 0;
  while (!s.done.includes(L.home)) {
    const f = G.frontier(L, s);
    if (!f.length) break;
    const r = G.dijkstraLight(L, s, f[0]);
    corrections += r.updates.filter(u => u.old !== Infinity).length;
  }
  return { s, corrections, conflicts: s.conflicts.length };
}

// True cost of walking the route Dijkstra picked (differs from Dijkstra's own number when it's fooled).
function routeCost(L, route) {
  let c = 0;
  for (let i = 0; i + 1 < route.length; i++) c += G.outEdges(L, route[i]).find(o => o.to === route[i + 1]).w;
  return c;
}

// Tally why candidates were rejected, so a rule that's too strict is easy to spot.
const rejected = {};
const no = reason => { rejected[reason] = (rejected[reason] || 0) + 1; return null; };

const RULES = {
  labyrinth: {
    shape: GRID3, tries: 150000,
    test(L) {
      const routes = allRoutes(L), best = routes[0];
      if (!best || best.cost < 6 || best.cost > 9) return no('best route not 6-9 hearts');
      if (routes[1].cost === best.cost) return no('more than one cheapest route');
      if (routes[1].cost !== best.cost + 1) return no('no near-miss route 1 heart worse');
      if (best.path.length - 1 < 6) return no('best route under 6 trails');
      const fewest = Math.min(...routes.map(r => r.path.length));
      const fewestCost = Math.min(...routes.filter(r => r.path.length === fewest).map(r => r.cost));
      if (fewestCost < best.cost + 5) return no('fewest-trails route not a trap');
      const greedy = greedyCost(L);
      if (greedy === Infinity || greedy < best.cost + 5) return no('greedy stuck or not losing by 5+');
      const { corrections } = dijkstraStats(L);
      if (corrections < 3) return no('under 3 signpost corrections');
      const close = routes.filter(r => r.cost <= best.cost + 2).length;
      return { score: corrections * 2 + close + (best.path.length - 1) + Math.min(greedy - best.cost, 10),
        best: best.cost, trails: best.path.length - 1, close, corrections, greedy, fewestCost };
    },
  },
  'deep-mine': {
    shape: MINE4, tries: 100000,
    test(L) {
      const routes = allRoutes(L), best = routes[0];
      if (!best || best.cost < 6 || best.cost > 9) return no('best route not 6-9 hearts');
      if (routes[1].cost === best.cost) return no('more than one cheapest route');
      if (routes[1].cost > best.cost + 1) return no('no near-miss route 1 heart worse');
      if (best.path.length - 1 < 7) return no('best route under 7 trails');
      const greedy = greedyCost(L);
      if (greedy === Infinity || greedy < best.cost + 5) return no('greedy stuck or not losing by 5+');
      const { corrections } = dijkstraStats(L);
      if (corrections < 5) return no('under 5 signpost corrections');
      const close = routes.filter(r => r.cost <= best.cost + 2).length;
      return { score: corrections * 3 + close + (best.path.length - 1), best: best.cost, trails: best.path.length - 1, close, corrections, greedy };
    },
  },
  'zombie-night': {
    shape: ZNIGHT, tries: 30000, opts: { sabotageEvery: 2 },
    test(L) {
      const routes = allRoutes(L), best = routes[0];
      if (!best || best.cost < 4 || best.cost > 6) return no('best route not 4-6 hearts');
      if (routes[1].cost === best.cost) return no('more than one cheapest route');
      const close = routes.filter(r => r.cost <= best.cost + 2).length;
      if (close < 4) return no('under 4 routes to re-route through');
      const sim = simulateZombie(L);
      if (sim.smart > 7) return no('re-planning loses over 7 of 10 hearts');
      if (sim.stubborn < sim.smart + 3) return no('re-planning not 3+ hearts better');
      return { score: (sim.stubborn - sim.smart) * 2 + close, best: best.cost, smart: sim.smart, stubborn: sim.stubborn, close };
    },
  },
  'blood-moon': {
    shape: WEB3, tries: 30000, opts: { sabotageEvery: 1 },
    test(L) {
      const routes = allRoutes(L), best = routes[0];
      if (!best || best.cost < 4 || best.cost > 7) return no('best route not 4-7 hearts');
      if (routes[1].cost === best.cost) return no('more than one cheapest route');
      if (best.path.length - 1 < 4) return no('best route under 4 trails');
      const close = routes.filter(r => r.cost <= best.cost + 2).length;
      if (close < 6) return no('under 6 routes to re-route through');
      const g = greedyCost(L);
      if (g === Infinity || g < best.cost + 4) return no('greedy stuck or not losing by 4+');
      const sim = simulateZombie(L);
      if (sim.smart === Infinity) return no('a re-planning player can get trapped');
      // Hearts: re-planning survives with 2 to spare. Never re-planning must run out.
      const hearts = sim.smart + 3;
      if (sim.stubborn < hearts) return no('never re-planning still survives');
      return { score: Math.min(sim.stubborn, 30) - sim.smart + close, best: best.cost, hearts, smart: sim.smart, stubborn: sim.stubborn, close };
    },
  },
  'nether-rails': {
    shape: GRID3, tries: 150000, opts: { rails: true },
    test(L) {
      let routes;
      try { G.distTo(L, L.home); routes = allRoutes(L); } catch (e) { return no('negative cycle'); }
      const best = routes[0];
      if (!best || best.cost < 1 || best.cost > 6) return no('best route not 1-6 hearts');
      if (routes[1].cost === best.cost) return no('more than one cheapest route');
      const { s, conflicts } = dijkstraStats(L);
      if (conflicts < 1) return no('Dijkstra never fooled');
      const dRoute = G.dijkstraRoute(s, L.home);
      const fooledBy = routeCost(L, dRoute) - best.cost;
      if (fooledBy < 3) return no("Dijkstra's route under 3 hearts worse");
      const railsUsed = best.path.slice(1).filter((v, i) => G.outEdges(L, best.path[i]).find(o => o.to === v).edge.rail).length;
      if (railsUsed < 2) return no('best route rides under 2 rails');
      const g = greedyCost(L);
      if (g === Infinity || g < best.cost + 3) return no('greedy stuck or not losing by 3+');
      return { score: fooledBy * 2 + conflicts * 2 + railsUsed, best: best.cost, dijkstraSays: s.dist[L.home],
        dijkstraRouteReallyCosts: routeCost(L, dRoute), conflicts, railsUsed };
    },
  },
};

const which = process.argv[2] || 'labyrinth';
const rule = RULES[which];
const rand = rng(20261201);
let top = null, passed = 0;
for (let i = 0; i < rule.tries; i++) {
  const L = build(rule.shape, rand, rule.opts);
  if (G.layoutProblems(L).length) { no('labels would overlap on the board'); continue; }
  const m = rule.test(L);
  if (!m) continue;
  passed++;
  if (!top || m.score > top.m.score) top = { L, m };
}
if (!top) {
  console.log(`${which}: nothing passed in ${rule.tries} tries. Rejections:`);
  Object.entries(rejected).sort((x, y) => y[1] - x[1]).forEach(([r, n]) => console.log(`  ${n}  ${r}`));
  process.exit(1);
}
console.log(`${which}: ${passed} of ${rule.tries} candidates passed. Hardest:`, JSON.stringify(top.m));
console.log(JSON.stringify(top.L.edges.map(e => {
  const o = { a: e.a, b: e.b, items: e.items };
  if (e.rail) { o.rail = true; o.oneway = true; }
  return o;
})));
