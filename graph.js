// Pure graph logic: weights, true shortest paths, and a step-by-step Dijkstra.
(function (root) {
  // In the browser, levels.js declares these as top-level consts (global bindings, not window props).
  const env = typeof module !== 'undefined' ? require('./levels.js') : { ITEMS, WALK_COST, RAIL_COST };

  function weight(edge) {
    const base = edge.rail ? env.RAIL_COST : env.WALK_COST;
    return edge.items.reduce((sum, it) => sum + env.ITEMS[it].cost, base);
  }

  // Directed moves out of node u: [{ to, edge, w }]
  function outEdges(level, u) {
    const out = [];
    for (const e of level.edges) {
      if (e.a === u) out.push({ to: e.b, edge: e, w: weight(e) });
      else if (e.b === u && !e.oneway) out.push({ to: e.a, edge: e, w: weight(e) });
    }
    return out;
  }

  function arcs(level) {
    const list = [];
    for (const n of level.nodes) for (const o of outEdges(level, n.id)) list.push({ from: n.id, ...o });
    return list;
  }

  // True cheapest cost from every node TO the target (Bellman-Ford, so negative rails are fine).
  function distTo(level, target) {
    const d = {};
    for (const n of level.nodes) d[n.id] = Infinity;
    d[target] = 0;
    const all = arcs(level);
    for (let i = 0; i < level.nodes.length; i++) {
      let changed = false;
      for (const a of all) {
        if (d[a.to] + a.w < d[a.from]) { d[a.from] = d[a.to] + a.w; changed = true; }
      }
      if (!changed) return d;
    }
    throw new Error('Negative cycle in level ' + level.id);
  }

  // True cheapest route from source to target, as a list of node ids.
  // Uses a predecessor tree from the source (only strict improvements), so zero-cost loops can't trap it.
  function bestRoute(level, source, target) {
    const d = {}, prev = {}, hops = {};
    for (const n of level.nodes) { d[n.id] = Infinity; prev[n.id] = null; hops[n.id] = Infinity; }
    d[source] = 0; hops[source] = 0;
    const all = arcs(level);
    for (let i = 0; i < level.nodes.length; i++) {
      for (const a of all) {
        const nd = d[a.from] + a.w;
        // prefer cheaper, then fewer steps on ties
        if (nd < d[a.to] || (nd === d[a.to] && hops[a.from] + 1 < hops[a.to] && a.to !== source)) {
          d[a.to] = nd; prev[a.to] = a.from; hops[a.to] = hops[a.from] + 1;
        }
      }
    }
    if (d[target] === Infinity) return null;
    const route = [target];
    let u = target, guard = 0;
    while (u !== source && guard++ < 100) { u = prev[u]; route.unshift(u); }
    return { route, cost: d[target] };
  }

  // Dijkstra as an explicit state machine, so a player can drive it one torch at a time.
  function dijkstraStart(level, source) {
    const dist = {}, prev = {};
    for (const n of level.nodes) { dist[n.id] = Infinity; prev[n.id] = null; }
    dist[source] = 0;
    return { source, dist, prev, done: [], conflicts: [], order: [] };
  }

  function frontier(level, s) {
    return level.nodes
      .map(n => n.id)
      .filter(id => !s.done.includes(id) && s.dist[id] !== Infinity)
      .sort((x, y) => s.dist[x] - s.dist[y]);
  }

  // Light a torch at u. Returns { ok, reason?, updates:[{node, from, old, now}], conflicts:[...] }
  function dijkstraLight(level, s, u) {
    if (s.done.includes(u)) return { ok: false, reason: 'lit' };
    const f = frontier(level, s);
    if (!f.includes(u)) return { ok: false, reason: 'unreached' };
    const min = s.dist[f[0]];
    if (s.dist[u] > min) return { ok: false, reason: 'notmin', better: f.filter(id => s.dist[id] === min) };
    s.done.push(u);
    s.order.push(u);
    const updates = [], conflicts = [];
    for (const o of outEdges(level, u)) {
      const nd = s.dist[u] + o.w;
      if (nd < s.dist[o.to]) {
        if (s.done.includes(o.to)) {
          const c = { node: o.to, from: u, old: s.dist[o.to], now: nd };
          conflicts.push(c);
          s.conflicts.push(c);
        } else {
          updates.push({ node: o.to, from: u, old: s.dist[o.to], now: nd });
          s.dist[o.to] = nd;
          s.prev[o.to] = u;
        }
      }
    }
    return { ok: true, updates, conflicts };
  }

  function dijkstraRoute(s, target) {
    if (s.dist[target] === Infinity) return null;
    const route = [target];
    let u = target;
    while (s.prev[u]) { u = s.prev[u]; route.unshift(u); }
    return route;
  }

  // ---------- moves with a zombie on the board ----------

  // Cheapest cost home under the game's real rule: the zombie stands where you just were, so you can never
  // step straight back. States are arcs "u>v" (arrived at v from u; v's next step can't be u).
  // Bellman-Ford over arcs, so negative rails are fine. Returns a Map from "u>v" to cost home.
  function costsAfterStep(level) {
    const all = arcs(level);
    const key = (u, v) => u + '>' + v;
    const D = new Map(all.map(a => [key(a.from, a.to), a.to === level.home ? 0 : Infinity]));
    const out = {};
    for (const a of all) (out[a.from] = out[a.from] || []).push(a);
    for (let i = 0; i <= all.length; i++) {
      let changed = false;
      for (const a of all) {
        if (a.to === level.home) continue;
        let best = D.get(key(a.from, a.to));
        for (const b of out[a.to] || []) {
          if (b.to === a.from) continue;
          best = Math.min(best, b.w + D.get(key(b.from, b.to)));
        }
        if (best < D.get(key(a.from, a.to))) { D.set(key(a.from, a.to), best); changed = true; }
      }
      if (!changed) return D;
    }
    throw new Error('Negative cycle in level ' + level.id);
  }

  // Every step available from `pos` (not onto the zombie), cheapest total first.
  // total = the trail's weight + the cheapest way home after it, never stepping straight back.
  function stepOptions(level, pos, zombie) {
    const D = costsAfterStep(level);
    const steps = outEdges(level, pos)
      .filter(o => o.to !== zombie)
      .map(o => ({ ...o, total: o.w + D.get(pos + '>' + o.to) }))
      .sort((x, y) => x.total - y.total);
    return { best: steps.length ? steps[0].total : Infinity, steps };
  }

  // The zombie's sabotage: lava on the next trail of the villager's cheapest route home
  // (or the first trail after it with fewer than 2 lava). A player who keeps to an old plan walks into it;
  // one who re-plans can go around. Deterministic, so a level's heart budget can be checked exactly.
  function pickSabotage(level, pos) {
    const best = bestRoute(level, pos, level.home);
    if (!best) return null;
    for (let i = 0; i + 1 < best.route.length; i++) {
      const u = best.route[i], v = best.route[i + 1];
      const e = level.edges.find(x => (x.a === u && x.b === v) || (x.b === u && x.a === v && !x.oneway));
      if (e && e.items.filter(it => it === 'lava').length < 2) return e;
    }
    return null;
  }

  // ---------- board layout ----------
  // Sizes match renderBoard() in game.js. Board is 1000 x 600.

  // Items on a trail, stacked like a Minecraft inventory slot: [{ item, count }] in first-seen order.
  function itemStacks(items) {
    const stacks = [];
    for (const it of items) {
      const st = stacks.find(x => x.item === it);
      if (st) st.count++; else stacks.push({ item: it, count: 1 });
    }
    return stacks;
  }

  // Label: 10px padding, a 26px slot per item stack, 6px gap, 44px heart badge.
  function labelWidth(items) {
    const n = itemStacks(items).length;
    return 10 + n * 26 + (n ? 6 : 0) + 44;
  }

  // Width a label is laid out with. On zombie levels a trail can gain lava during play, so a trail
  // without lava reserves one slot for it up front: labels never jump or start overlapping mid-game.
  function layoutWidth(level, e) {
    const reserve = level.sabotageEvery && !e.items.includes('lava');
    return labelWidth(reserve ? e.items.concat('lava') : e.items);
  }

  // Everything a trail label must not cover: spots, the house, spot names and planner signposts.
  function fixedBoxes(level) {
    const boxes = [];
    for (const n of level.nodes) {
      if (n.home) boxes.push({ name: `house ${n.id}`, x0: n.x - 50, x1: n.x + 50, y0: n.y - 64, y1: n.y + 64 });
      else boxes.push({ name: `spot ${n.id}`, x0: n.x - 34, x1: n.x + 34, y0: n.y - 34, y1: n.y + 38 });
      const half = n.name.length * 5;
      boxes.push({ name: `name ${n.id}`, x0: n.x - half, x1: n.x + half, y0: n.y + 38, y1: n.y + 60 });
      const signTop = n.y + (n.home ? -84 : -58) - 28;
      boxes.push({ name: `signpost ${n.id}`, x0: n.x - 28, x1: n.x + 28, y0: signTop, y1: signTop + 28 });
    }
    return boxes;
  }

  const overlap = (p, q) => p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1;
  // A level can say its board is bigger than the game's 1000 x 600 (the printed sheets stretch levels to fill a page).
  const offBoard = (b, level) => b.x0 < 0 || b.x1 > (level.boardW || 1000) || b.y0 < 0 || b.y1 > (level.boardH || 600);

  // Slide each trail's label along its trail to the first spot that is clear.
  // An edge with an explicit `t` keeps it. Returns one { x, y, t } per edge, in edge order.
  // Positions along the trail to try, from the middle outward: 0.5, 0.47, 0.53, 0.44, ... 0.26, 0.74
  const T_CHOICES = [0.5];
  for (let d = 0.03; d < 0.25; d += 0.03) T_CHOICES.push(+(0.5 - d).toFixed(2), +(0.5 + d).toFixed(2));
  function layoutLabels(level) {
    const fixed = fixedBoxes(level);
    const placed = [];
    return level.edges.map(e => {
      const a = level.nodes.find(n => n.id === e.a), b = level.nodes.find(n => n.id === e.b);
      const W = layoutWidth(level, e);
      const at = t => {
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        return { x, y, t, box: { name: `label ${e.a}-${e.b}`, x0: x - W / 2, x1: x + W / 2, y0: y - 17, y1: y + 17 } };
      };
      const tries = e.t != null ? [e.t] : T_CHOICES;
      let pick = tries.map(at).find(c => !offBoard(c.box, level) && ![...fixed, ...placed].some(q => overlap(c.box, q)));
      if (!pick) pick = at(tries[0]);
      placed.push(pick.box);
      return { x: pick.x, y: pick.y, t: pick.t, box: pick.box };
    });
  }

  // Layout problems a player would see: overlapping labels, trails under spots, things off the board.
  function layoutProblems(level) {
    const problems = [];
    const labels = layoutLabels(level).map(l => l.box);
    const fixed = fixedBoxes(level);
    labels.forEach((p, i) => {
      if (offBoard(p, level)) problems.push(`${p.name} is off the board`);
      labels.slice(i + 1).forEach(q => { if (overlap(p, q)) problems.push(`${p.name} overlaps ${q.name}`); });
      fixed.forEach(q => { if (overlap(p, q)) problems.push(`${p.name} overlaps ${q.name}`); });
    });
    fixed.forEach(q => { if (offBoard(q, level)) problems.push(`${q.name} is off the board`); });
    for (const e of level.edges) {
      const a = level.nodes.find(n => n.id === e.a), b = level.nodes.find(n => n.id === e.b);
      const dx = b.x - a.x, dy = b.y - a.y;
      for (const n of level.nodes) {
        if (n === a || n === b) continue;
        const t = Math.max(0, Math.min(1, ((n.x - a.x) * dx + (n.y - a.y) * dy) / (dx * dx + dy * dy)));
        if (Math.hypot(a.x + t * dx - n.x, a.y + t * dy - n.y) < (n.home ? 60 : 50)) problems.push(`trail ${e.a}-${e.b} runs under spot ${n.id}`);
      }
    }
    return problems;
  }

  const api = {
    weight, outEdges, distTo, bestRoute, dijkstraStart, dijkstraLight, frontier, dijkstraRoute,
    stepOptions, pickSabotage, itemStacks, labelWidth, layoutLabels, layoutProblems,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Graph = api;
})(typeof window !== 'undefined' ? window : globalThis);
