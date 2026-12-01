// Searches for hard level layouts and prints their trails as JSON to paste into levels.js.
// Run: node tools/gen_levels.js <rule>     (no rule: lists them)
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

// Grids whose cells each get a random diagonal (or none), so every candidate has a different shape.
// cells: [top-left, top-right, bottom-left, bottom-right] spot ids of each grid cell.
const GRID3X = {
  pos: GRID3.pos,
  edges: ['S-A', 'S-D', 'S-G', 'A-B', 'B-C', 'D-E', 'E-F', 'G-I', 'I-J', 'A-D', 'D-G', 'B-E', 'E-I', 'C-F', 'F-J',
          'C-H', 'F-H', 'J-H'],
  cells: [['A', 'B', 'D', 'E'], ['B', 'C', 'E', 'F'], ['D', 'E', 'G', 'I'], ['E', 'F', 'I', 'J']],
  maxItems: 2,
};
const MINE4X = {
  pos: MINE4.pos,
  edges: MINE4.edges,
  droppable: MINE4.droppable,
  cells: [['A', 'B', 'E', 'F'], ['B', 'C', 'F', 'I'], ['C', 'D', 'I', 'J'], ['E', 'F', 'K', 'M'], ['F', 'I', 'M', 'N'], ['I', 'J', 'N', 'O']],
  maxItems: 2,
};

// MINE4X spread wider (start further left, house further right) so zombie levels, which reserve label room
// for lava, still fit. Used by levels 11-20.
const MINE4W = (() => {
  const xs = [235, 415, 595, 775], ys = [110, 300, 490];
  const ids = [['A', 'B', 'C', 'D'], ['E', 'F', 'I', 'J'], ['K', 'M', 'N', 'O']];
  const pos = { S: [60, 300], H: [950, 300] };
  ids.forEach((row, r) => row.forEach((id, c) => { pos[id] = [xs[c], ys[r]]; }));
  return { ...MINE4X, pos };
})();

const HAZARDS = ['cobweb', 'cobweb', 'cactus', 'skeleton', 'lava', 'tnt', 'creeper'];
const FOOD = ['apple', 'bread', 'pumpkin_pie'];

// Up to `max` items. Two-way trails can't give hearts overall (walking 1 + items >= 0), so redraw until they don't.
function randomItems(rand, max, hazards = HAZARDS, food = FOOD) {
  for (;;) {
    const n = Math.floor(rand() * (max + 1));
    const items = [];
    for (let i = 0; i < n; i++) items.push(rand() < 0.72 ? hazards[Math.floor(rand() * hazards.length)] : food[Math.floor(rand() * food.length)]);
    if (1 + items.reduce((sum, it) => sum + ITEMS[it].cost, 0) >= 0) return items;
  }
}

function build(shape, rand, opts = {}) {
  const drop = new Set();
  if (shape.droppable) {
    const k = 2 + Math.floor(rand() * 3);
    while (drop.size < k) drop.add(shape.droppable[Math.floor(rand() * shape.droppable.length)]);
  }
  const keys = shape.edges.filter(k => !drop.has(k));
  for (const [tl, tr, bl, br] of shape.cells || []) {
    const r = rand();
    if (r < 0.3) continue;
    keys.push(r < 0.65 ? `${tl}-${br}` : `${bl}-${tr}`);
  }
  const hazards = opts.hazards || HAZARDS, food = opts.food || FOOD;
  const edges = [];
  for (const key of keys) {
    const [a, b] = key.split('-');
    edges.push({ a, b, items: randomItems(rand, shape.maxItems, hazards, food) });
  }
  if (opts.rails) {
    // Turn some left-to-right trails into one-way rails; some carry food that gives hearts back.
    const forward = edges.filter(e => shape.pos[e.b][0] > shape.pos[e.a][0] && e.a !== 'S' && e.b !== 'H');
    const k = 3 + Math.floor(rand() * 2);
    for (let i = 0; i < k && forward.length; i++) {
      const e = forward.splice(Math.floor(rand() * forward.length), 1)[0];
      e.rail = true; e.oneway = true;
      const railFood = opts.railFood || ['golden_apple', 'pumpkin_pie'];
      e.items = rand() < 0.75 ? [railFood[Math.floor(rand() * railFood.length)]] : [];
      if (rand() < 0.5) e.items.push(hazards[Math.floor(rand() * hazards.length)]);
    }
  }
  // Spot names take up room under each spot. Placeholders are the spot ids, or with opts.wideNames 12
  // characters each, so a map found here still fits once real names (up to 12 characters) are added.
  const nodes = Object.entries(shape.pos).map(([id, [x, y]]) => ({ id, name: opts.wideNames && id !== 'H' ? id.padEnd(12, 'x') : id, x, y, home: id === 'H' }));
  return { id: 'candidate', start: 'S', home: 'H', nodes, edges, cursed: !!opts.rails, sabotageEvery: opts.sabotageEvery };
}

// ---------- measurements ----------
// Routes home that cost at most best + slack (simple paths only), cheapest first. The search is pruned with
// the exact cheapest cost onward, so it stays fast on big maps. Also: the cheapest of the fewest-trail routes.
function routeStats(L, slack = 2) {
  const d = G.distTo(L, L.home);
  const best = d[L.start];
  if (best === Infinity) return null;
  const routes = [];
  const walk = (u, seen, cost, path) => {
    if (routes.length > 5000) return;
    if (u === L.home) { routes.push({ cost, path: path.slice() }); return; }
    for (const o of G.outEdges(L, u)) {
      if (seen.has(o.to) || cost + o.w + d[o.to] > best + slack) continue;
      seen.add(o.to); path.push(o.to);
      walk(o.to, seen, cost + o.w, path);
      seen.delete(o.to); path.pop();
    }
  };
  walk(L.start, new Set([L.start]), 0, [L.start]);
  routes.sort((x, y) => x.cost - y.cost || x.path.length - y.path.length);

  // Fewest trails: hop counts to home, then the cheapest route that only ever moves one hop closer.
  const hops = Object.fromEntries(L.nodes.map(n => [n.id, Infinity]));
  hops[L.home] = 0;
  for (let changed = true; changed;) {
    changed = false;
    for (const n of L.nodes) for (const o of G.outEdges(L, n.id)) {
      if (hops[o.to] + 1 < hops[n.id]) { hops[n.id] = hops[o.to] + 1; changed = true; }
    }
  }
  const fewestCostFrom = u => u === L.home ? 0
    : Math.min(...G.outEdges(L, u).filter(o => hops[o.to] === hops[u] - 1).map(o => o.w + fewestCostFrom(o.to)));
  return {
    best: routes[0], second: routes[1] ? routes[1].cost : Infinity,
    close: routes.length, fewestCost: fewestCostFrom(L.start),
  };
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

// Themed items for levels 10-20. Rails carry the richest food so negative edges stay tempting.
const POOLS = {
  snow: { hazards: ['powder_snow', 'powder_snow', 'stray', 'skeleton', 'cobweb', 'creeper'], food: ['sweet_berries', 'bread', 'pumpkin_pie'] },
  desert: { hazards: ['cactus', 'cactus', 'husk', 'tnt', 'cobweb', 'creeper'], food: ['apple', 'bread', 'honey_bottle'] },
  swamp: { hazards: ['slime', 'slime', 'witch', 'drowned', 'cobweb'], food: ['apple', 'mushroom_stew', 'cooked_cod'] },
  badlands: { hazards: ['cactus', 'husk', 'tnt', 'spider', 'cobweb'], food: ['bread', 'apple'], railFood: ['golden_apple', 'golden_carrot', 'cake'] },
  ocean: { hazards: ['pufferfish', 'pufferfish', 'drowned', 'cobweb', 'lava'], food: ['cooked_cod', 'cooked_cod', 'apple'] },
  mushroom: { hazards: ['spider', 'slime', 'cobweb', 'creeper', 'cactus'], food: ['mushroom_stew', 'apple'] },
  deep: { hazards: ['cobweb', 'spider', 'skeleton', 'lava', 'warden'], food: ['glow_berries', 'bread'] },
  crimson: { hazards: ['magma', 'magma', 'piglin', 'blaze', 'wither_skeleton', 'lava'], food: ['bread', 'apple'], railFood: ['golden_apple', 'golden_carrot', 'cake'] },
  warped: { hazards: ['magma', 'enderman', 'blaze', 'cobweb', 'lava'], food: ['bread', 'honey_bottle'] },
  end: { hazards: ['enderman', 'enderman', 'cobweb', 'lava', 'wither_skeleton'], food: ['chorus_fruit', 'apple'], railFood: ['golden_apple', 'chorus_fruit', 'golden_carrot'] },
  final: { hazards: ['creeper', 'wither_skeleton', 'blaze', 'enderman', 'lava', 'warden'], food: ['golden_carrot', 'bread', 'apple'], railFood: ['golden_apple', 'cake', 'golden_carrot'] },
};

const railsOn = (L, path) => path.slice(1).filter((v, i) => G.outEdges(L, path[i]).find(o => o.to === v).edge.rail).length;

// One rule format for levels 10-20. Every field is optional:
//   best [min, max]   cheapest route cost        trails     cheapest route takes at least this many trails
//   nearMiss          a route exactly 1 heart worse exists      close   routes within 2 hearts of the best
//   fewest            the fewest-trails route costs this much more   greedy   greedy walking loses this much more
//   corrections       signposts drop this many times while planning
//   rails             some trails become one-way rails with food: fooled (Dijkstra's route costs this much more),
//                     conflicts (torches Dijkstra would need to re-light), railsUsed (rails on the true best route)
//   zombie N          the zombie sabotages every N moves: re-planning must survive, never re-planning must not
//   spare             hearts to spare: hearts = (best, or re-planning loss on zombie levels) + spare + 1
function spec(o) {
  return {
    shape: o.shape, tries: o.tries || 100000, seed: o.seed, repair: true,
    opts: { ...POOLS[o.pools], rails: o.rails, sabotageEvery: o.zombie, wideNames: o.wideNames },
    test(L) {
      let r;
      try { r = routeStats(L); } catch (e) { return no('negative cycle'); }
      const best = r && r.best;
      if (!best) return no('home unreachable');
      if (best.cost < o.best[0] || best.cost > o.best[1]) return no(`best route not ${o.best[0]}-${o.best[1]} hearts`);
      if (r.second === best.cost) return no('more than one cheapest route');
      if (o.nearMiss && r.second !== best.cost + 1) return no('no near-miss route 1 heart worse');
      if (o.trails && best.path.length - 1 < o.trails) return no(`best route under ${o.trails} trails`);
      if (o.close && r.close < o.close) return no(`under ${o.close} routes within 2 hearts`);
      if (o.fewest && r.fewestCost < best.cost + o.fewest) return no('fewest-trails route not a trap');
      const greedy = greedyCost(L);
      if (o.greedy && (greedy === Infinity || greedy < best.cost + o.greedy)) return no(`greedy stuck or not losing by ${o.greedy}+`);
      const { s, corrections, conflicts } = dijkstraStats(L);
      if (o.corrections && corrections < o.corrections) return no(`under ${o.corrections} signpost corrections`);
      let fooled = 0, railsUsed = 0;
      if (o.rails) {
        if (conflicts < o.conflicts) return no(`Dijkstra fooled under ${o.conflicts} times`);
        fooled = routeCost(L, G.dijkstraRoute(s, L.home)) - best.cost;
        if (fooled < o.fooled) return no(`Dijkstra's route under ${o.fooled} hearts worse`);
        railsUsed = railsOn(L, best.path);
        if (railsUsed < o.railsUsed) return no(`best route rides under ${o.railsUsed} rails`);
      }
      let hearts = best.cost + o.spare + 1, sim = null;
      if (o.zombie) {
        sim = simulateZombie(L);
        if (sim.smart === Infinity) return no('a re-planning player can get trapped');
        hearts = sim.smart + o.spare + 1;
        if (sim.stubborn < hearts) return no('never re-planning still survives');
      }
      const score = corrections * 2 + (best.path.length - 1) + Math.min(r.close, 12) + fooled * 3 + conflicts * 2 + railsUsed
        + (greedy === Infinity ? 10 : Math.min(greedy - best.cost, 10)) + (sim ? Math.min(sim.stubborn - sim.smart, 15) : 0);
      return { score, hearts, best: best.cost, trails: best.path.length - 1, close: r.close, corrections, greedy,
        fewestCost: r.fewestCost, ...(o.rails ? { dijkstraSays: s.dist[L.home], fooled, conflicts, railsUsed } : {}),
        ...(sim ? { replanLoses: sim.smart, neverReplanLoses: sim.stubborn } : {}) };
    },
  };
}

// Trim items from crowded trails until every label fits. Each pass removes the last item stack from the
// widest label involved in an overlap. Returns false if the map can't be made to fit.
function repairLayout(L) {
  for (let pass = 0; pass < 16; pass++) {
    const problems = G.layoutProblems(L);
    if (!problems.length) return true;
    const involved = new Set();
    for (const p of problems) for (const m of p.matchAll(/label (\w+)-(\w+)/g)) involved.add(m[1] + '-' + m[2]);
    const edges = L.edges.filter(e => involved.has(`${e.a}-${e.b}`) && e.items.length);
    if (!edges.length) return false;
    const e = edges.sort((x, y) => G.itemStacks(y.items).length - G.itemStacks(x.items).length)[0];
    const last = G.itemStacks(e.items).pop().item;
    e.items = e.items.filter(it => it !== last);
    if (!e.oneway && G.weight(e) < 0) e.items = e.items.filter(it => ITEMS[it].cost > 0);
  }
  return !G.layoutProblems(L).length;
}

// Tally why candidates were rejected, so a rule that's too strict is easy to spot.
const rejected = {};
const no = reason => { rejected[reason] = (rejected[reason] || 0) + 1; return null; };

const RULES = {
  // ----- hand-written rules for levels 4, 6-9 -----
  // zombie-night and deep-mine regenerate exactly. labyrinth, blood-moon and nether-rails were found before
  // label stacking and the current sabotage rule, so rerunning them now finds a different (equally valid) map;
  // the saved maps still pass every check in check_levels.js.
  labyrinth: {
    shape: GRID3, tries: 150000,
    test(L) {
      const r = routeStats(L), best = r && r.best;
      if (!best || best.cost < 6 || best.cost > 9) return no('best route not 6-9 hearts');
      if (r.second === best.cost) return no('more than one cheapest route');
      if (r.second !== best.cost + 1) return no('no near-miss route 1 heart worse');
      if (best.path.length - 1 < 6) return no('best route under 6 trails');
      if (r.fewestCost < best.cost + 5) return no('fewest-trails route not a trap');
      const greedy = greedyCost(L);
      if (greedy === Infinity || greedy < best.cost + 5) return no('greedy stuck or not losing by 5+');
      const { corrections } = dijkstraStats(L);
      if (corrections < 3) return no('under 3 signpost corrections');
      return { score: corrections * 2 + r.close + (best.path.length - 1) + Math.min(greedy - best.cost, 10),
        best: best.cost, trails: best.path.length - 1, close: r.close, corrections, greedy, fewestCost: r.fewestCost };
    },
  },
  'deep-mine': {
    shape: MINE4, tries: 100000,
    test(L) {
      const r = routeStats(L), best = r && r.best;
      if (!best || best.cost < 6 || best.cost > 9) return no('best route not 6-9 hearts');
      if (r.second === best.cost) return no('more than one cheapest route');
      if (r.second > best.cost + 1) return no('no near-miss route 1 heart worse');
      if (best.path.length - 1 < 7) return no('best route under 7 trails');
      const greedy = greedyCost(L);
      if (greedy === Infinity || greedy < best.cost + 5) return no('greedy stuck or not losing by 5+');
      const { corrections } = dijkstraStats(L);
      if (corrections < 5) return no('under 5 signpost corrections');
      return { score: corrections * 3 + r.close + (best.path.length - 1), best: best.cost, trails: best.path.length - 1, close: r.close, corrections, greedy };
    },
  },
  'zombie-night': {
    shape: ZNIGHT, tries: 30000, opts: { sabotageEvery: 2 },
    test(L) {
      const r = routeStats(L), best = r && r.best;
      if (!best || best.cost < 4 || best.cost > 6) return no('best route not 4-6 hearts');
      if (r.second === best.cost) return no('more than one cheapest route');
      if (r.close < 4) return no('under 4 routes to re-route through');
      const sim = simulateZombie(L);
      if (sim.smart > 7) return no('re-planning loses over 7 of 10 hearts');
      if (sim.stubborn < sim.smart + 3) return no('re-planning not 3+ hearts better');
      return { score: (sim.stubborn - sim.smart) * 2 + r.close, best: best.cost, smart: sim.smart, stubborn: sim.stubborn, close: r.close };
    },
  },
  'blood-moon': {
    shape: WEB3, tries: 30000, opts: { sabotageEvery: 1 },
    test(L) {
      const r = routeStats(L), best = r && r.best;
      if (!best || best.cost < 4 || best.cost > 7) return no('best route not 4-7 hearts');
      if (r.second === best.cost) return no('more than one cheapest route');
      if (best.path.length - 1 < 4) return no('best route under 4 trails');
      if (r.close < 6) return no('under 6 routes to re-route through');
      const g = greedyCost(L);
      if (g === Infinity || g < best.cost + 4) return no('greedy stuck or not losing by 4+');
      const sim = simulateZombie(L);
      if (sim.smart === Infinity) return no('a re-planning player can get trapped');
      const hearts = sim.smart + 3;
      if (sim.stubborn < hearts) return no('never re-planning still survives');
      return { score: Math.min(sim.stubborn, 30) - sim.smart + r.close, best: best.cost, hearts, smart: sim.smart, stubborn: sim.stubborn, close: r.close };
    },
  },
  'nether-rails': {
    shape: GRID3, tries: 150000, opts: { rails: true },
    test(L) {
      let r;
      try { r = routeStats(L); } catch (e) { return no('negative cycle'); }
      const best = r && r.best;
      if (!best || best.cost < 1 || best.cost > 6) return no('best route not 1-6 hearts');
      if (r.second === best.cost) return no('more than one cheapest route');
      const { s, conflicts } = dijkstraStats(L);
      if (conflicts < 1) return no('Dijkstra never fooled');
      const dRoute = G.dijkstraRoute(s, L.home);
      const fooledBy = routeCost(L, dRoute) - best.cost;
      if (fooledBy < 3) return no("Dijkstra's route under 3 hearts worse");
      const railsUsed = railsOn(L, best.path);
      if (railsUsed < 2) return no('best route rides under 2 rails');
      const g = greedyCost(L);
      if (g === Infinity || g < best.cost + 3) return no('greedy stuck or not losing by 3+');
      return { score: fooledBy * 2 + conflicts * 2 + railsUsed, best: best.cost, dijkstraSays: s.dist[L.home],
        dijkstraRouteReallyCosts: routeCost(L, dRoute), conflicts, railsUsed };
    },
  },

  // ----- levels 10-20: one rule format, getting stricter level by level -----
  'frozen-peaks': spec({ shape: GRID3X, pools: 'snow', best: [6, 9], trails: 6, nearMiss: true, fewest: 5, greedy: 6, corrections: 4, spare: 2 }),
  'desert-temple': spec({ shape: MINE4W, pools: 'desert', best: [7, 11], trails: 7, nearMiss: true, greedy: 6, corrections: 7, spare: 2 }),
  'mangrove-swamp': spec({ shape: GRID3X, pools: 'swamp', best: [5, 8], trails: 5, close: 5, zombie: 2, spare: 2 }),
  'badlands-rails': spec({ shape: MINE4W, pools: 'badlands', best: [2, 8], rails: true, fooled: 4, conflicts: 2, railsUsed: 2, spare: 2 }),
  'ocean-monument': spec({ shape: MINE4W, pools: 'ocean', best: [6, 11], trails: 8, nearMiss: true, greedy: 8, corrections: 9, spare: 2 }),
  'mushroom-fields': spec({ shape: MINE4W, pools: 'mushroom', best: [6, 10], trails: 6, close: 6, zombie: 1, spare: 2 }),
  'ancient-city': spec({ shape: MINE4W, pools: 'deep', best: [6, 12], trails: 8, nearMiss: true, greedy: 8, corrections: 10, spare: 1 }),
  'crimson-forest': spec({ shape: MINE4W, pools: 'crimson', best: [2, 9], rails: true, fooled: 5, conflicts: 2, railsUsed: 3, spare: 1 }),
  'warped-forest': spec({ shape: MINE4W, pools: 'warped', best: [6, 11], trails: 7, close: 6, zombie: 1, spare: 1 }),
  'the-end': spec({ shape: MINE4W, pools: 'end', best: [2, 9], rails: true, fooled: 3, conflicts: 1, railsUsed: 2, zombie: 2, spare: 1 }),
  'final-escape': spec({ shape: MINE4W, pools: 'final', best: [3, 11], trails: 7, rails: true, fooled: 3, conflicts: 1, railsUsed: 2, zombie: 1, spare: 0, wideNames: true }),
};

const which = process.argv[2];
const rule = RULES[which];
if (!rule) { console.log('Rules:', Object.keys(RULES).join(', ')); process.exit(which ? 1 : 0); }
// Levels 4 and 6-9 were generated with this seed; newer rules seed from their own name.
const seed = rule.seed ?? (['labyrinth', 'deep-mine', 'zombie-night', 'blood-moon', 'nether-rails'].includes(which)
  ? 20261201 : [...which].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7));
const rand = rng(seed);
let top = null, passed = 0;
for (let i = 0; i < rule.tries; i++) {
  const L = build(rule.shape, rand, rule.opts);
  // Older rules discard maps that don't fit (so their saved levels still regenerate); newer ones repair them.
  if (rule.repair ? !repairLayout(L) : G.layoutProblems(L).length) { no('labels would overlap on the board'); continue; }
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
