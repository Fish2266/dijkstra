/* Villager Escape, printable edition: one double-sided sheet per level.
   Front: the board, drawn like the game's (game.js renderBoard) but with no characters, since players use
   their own pieces, and a blank signpost on every spot to write in. Back: Dijkstra's steps, a notebook to
   fill in for that level, and an upside-down answer key. */
(() => {
  const A = n => 'assets/' + n;
  const DEFAULT_HEARTS = 10;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const heartDelta = w => (w > 0 ? '−' + w : w < 0 ? '+' + (-w) : '0');
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

  // ---------- the numbers behind each sheet ----------
  // The best possible walk, which sets the 3-star score: an exhaustive search over every walk home that never
  // steps back onto the zombie, with the zombie's lava poured exactly as the game does. Without lava this is
  // the cheapest route. With lava it can beat re-planning move by move, by steering where the lava lands.
  // Pruned with the cheapest remaining cost (lava only ever adds cost), so it takes milliseconds.
  function bestWalk(L0) {
    const hearts = L0.hearts || DEFAULT_HEARTS;
    let best = Infinity, bestSteps = [];
    const steps = [];
    const go = (L, pos, zombie, moves, lost) => {
      if (pos === L0.home) {
        if (lost < best || (lost === best && steps.length < bestSteps.length)) { best = lost; bestSteps = steps.slice(); }
        return;
      }
      if (moves >= 20) return;
      const rest = Graph.distTo(L, L0.home);
      for (const o of Graph.outEdges(L, pos)) {
        if (o.to === zombie) continue;
        const now = lost + o.w;
        if (now >= hearts || now + rest[o.to] > best || (now + rest[o.to] === best && steps.length + 1 >= bestSteps.length)) continue;
        let next = L, lava = null;
        if (o.to !== L0.home && L.sabotageEvery && (moves + 1) % L.sabotageEvery === 0) {
          next = JSON.parse(JSON.stringify(L));
          lava = Graph.pickSabotage(next, o.to);
          if (lava) lava.items.push('lava');
        }
        steps.push({ from: pos, to: o.to, w: o.w, lava });
        go(next, o.to, pos, moves + 1, now);
        steps.pop();
      }
    };
    go(JSON.parse(JSON.stringify(L0)), L0.start, null, 0, 0);
    return { steps: bestSteps, lost: best, lava: bestSteps.filter(s => s.lava).length };
  }

  function dijkstraPlan(L) {
    const s = Graph.dijkstraStart(L, L.start);
    let corrections = 0;
    while (!s.done.includes(L.home)) {
      const f = Graph.frontier(L, s);
      if (!f.length) break;
      const before = { ...s.dist };
      Graph.dijkstraLight(L, s, f[0]);
      corrections += L.nodes.filter(n => before[n.id] !== Infinity && s.dist[n.id] < before[n.id]).length;
    }
    return { s, route: Graph.dijkstraRoute(s, L.home), corrections };
  }

  // ---------- front: the board ----------
  function boardSVG(L) {
    const node = id => L.nodes.find(n => n.id === id);
    const geom = e => {
      const a = node(e.a), b = node(e.b);
      return { a, b, len: Math.hypot(b.x - a.x, b.y - a.y), ang: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI };
    };
    const along = (e, inner) => { const g = geom(e); return `<g transform="translate(${g.a.x} ${g.a.y}) rotate(${g.ang})">${inner(g)}</g>`; };
    let out = `<defs>
      <pattern id="pGround" width="64" height="64" patternUnits="userSpaceOnUse"><image href="${A(L.ground ? `ground_${L.ground}.png` : 'grass.png')}" width="64" height="64"/></pattern>
      <pattern id="pTrail" width="32" height="32" patternUnits="userSpaceOnUse"><image href="${A(L.path ? `path_${L.path}.png` : 'dirt_path.png')}" width="32" height="32"/></pattern>
      <radialGradient id="gDread"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <pattern id="pRail" width="32" height="32" patternUnits="userSpaceOnUse" patternTransform="rotate(90)"><image href="${A('gravel.png')}" width="32" height="32"/><image href="${A('rail.png')}" width="32" height="32"/></pattern>
    </defs>
    <rect x="-1000" y="-1000" width="3000" height="3000" fill="url(#pGround)"/>`;
    if (L.tint) out += `<rect x="-1000" y="-1000" width="3000" height="3000" fill="${L.tint}" opacity="${L.tintOpacity ?? 0.38}"/>`;
    out += '<g opacity=".35">' + L.edges.map(e => along(e, g => `<rect x="-6" y="-18" width="${g.len + 12}" height="36" fill="#000"/>`)).join('') + '</g>';
    out += L.edges.map(e => along(e, g => `<rect x="0" y="-15" width="${g.len}" height="30" fill="url(#${e.rail ? 'pRail' : 'pTrail'})"/>`)).join('');
    for (const e of L.edges) {
      if (e.oneway) out += along(e, g => [48, g.len - 48].map(x => `<path d="M${x - 9},-11 L${x + 9},0 L${x - 9},11" fill="none" stroke="#ffd24a" stroke-width="5" stroke-linejoin="round"/>`).join(''));
    }
    const labelAt = Graph.layoutLabels(L);
    L.edges.forEach((e, i) => {
      const { x: px, y: py } = labelAt[i];
      const w = Graph.weight(e);
      const stacks = Graph.itemStacks(e.items);
      const W = Graph.labelWidth(e.items);
      const x0 = -W / 2;
      out += `<g transform="translate(${px} ${py})"><rect x="${x0}" y="-17" width="${W}" height="34" rx="3" fill="#1a120a" opacity=".86" stroke="#000" stroke-width="2"/>`;
      stacks.forEach((st, k) => {
        const ix = x0 + 6 + k * 26;
        out += `<image href="${A(ITEMS[st.item].img)}" x="${ix}" y="-12" width="24" height="24"/>`;
        if (st.count > 1) out += `<text class="stack-count" x="${ix + 25}" y="13" text-anchor="end">${st.count}</text>`;
      });
      const bx = x0 + 6 + stacks.length * 26 + (stacks.length ? 6 : 0);
      out += `<image href="${A(w < 0 ? 'heart_absorbing_full.png' : 'heart_full.png')}" x="${bx}" y="-9" width="18" height="18"/>`;
      out += `<text class="badge-text ${w > 0 ? 'loss' : w < 0 ? 'gain' : 'zero'}" x="${bx + 21}" y="6">${heartDelta(w)}</text></g>`;
    });
    for (const n of L.nodes) {
      out += `<g transform="translate(${n.x} ${n.y})">`;
      if (n.home) {
        out += `<image href="${A('house.png')}" x="-50" y="-64" width="100" height="100"/>`;
        out += `<text class="node-label" x="0" y="58" text-anchor="middle">${esc(n.name)}</text>`;
      } else {
        out += `<rect x="-30" y="-26" width="64" height="64" fill="#000" opacity=".35"/>
          <image href="${A(n.block)}" x="-32" y="-32" width="64" height="64"/>
          <rect x="-32" y="-32" width="64" height="64" fill="none" stroke="#000" stroke-width="2"/>
          <text class="node-label" x="0" y="54" text-anchor="middle">${esc(n.name)}</text>`;
      }
      if (n.id === L.start) {
        out += `<rect x="-38" y="-38" width="76" height="76" fill="none" stroke="#7efc20" stroke-width="5"/>
          <rect x="-30" y="12" width="60" height="18" fill="#1d5c12" stroke="#000" stroke-width="2"/>
          <text class="start-text" x="0" y="26" text-anchor="middle">START</text>`;
      }
      // A blank signpost to write the spot's number on, where the game draws its signposts.
      const top = n.home ? -84 : -58;
      out += `<g transform="translate(0 ${top})"><rect x="-3" y="-2" width="6" height="20" fill="#6b4a26"/>
        <rect x="-28" y="-28" width="56" height="28" fill="#f7efd9" stroke="#5a3d1c" stroke-width="3"/></g>`;
      out += '</g>';
    }
    return `<svg class="board" viewBox="0 0 1000 600" role="img" aria-label="Board for ${esc(L.name)}">${out}</svg>`;
  }

  // The part of the board a level actually uses (spots, names, signposts, trail labels), so the sheet can
  // crop to it and print the level as big as the page allows.
  function contentBoxes(L) {
    const boxes = [];
    for (const n of L.nodes) {
      boxes.push(n.home ? [n.x - 50, n.y - 112, n.x + 50, n.y + 64] : [n.x - 38, n.y - 86, n.x + 38, n.y + 38]);
      const half = n.name.length * 5.5;
      boxes.push([n.x - half, n.y + 38, n.x + half, n.y + 62]);
    }
    Graph.layoutLabels(L).forEach(({ x, y }, k) => {
      const W = Graph.labelWidth(L.edges[k].items);
      boxes.push([x - W / 2, y - 17, x + W / 2, y + 17]);
    });
    return boxes;
  }
  function contentBox(L) {
    const boxes = contentBoxes(L);
    const pad = 16, BW = L.boardW || 1000, BH = L.boardH || 600;
    const x0 = Math.max(0, Math.min(...boxes.map(b => b[0])) - pad), y0 = Math.max(0, Math.min(...boxes.map(b => b[1])) - pad);
    const x1 = Math.min(BW, Math.max(...boxes.map(b => b[2])) + pad), y1 = Math.min(BH, Math.max(...boxes.map(b => b[3])) + pad);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // The zombie lurks at the edge of the map: the first clear spot found, corners first, where it covers no
  // spot, name, signpost, label or trail. Returns its box in board units, or null if there is no room.
  function zombieSpot(L, view) {
    for (const ZW of [64, 56, 48, 40]) {
      const at = zombieSpotSized(L, view, ZW, ZW * 2);
      if (at) return at;
    }
    return null;
  }
  function zombieSpotSized(L, view, ZW, ZH) {
    const boxes = contentBoxes(L);
    const trails = L.edges.map(e => [L.nodes.find(n => n.id === e.a), L.nodes.find(n => n.id === e.b)]);
    const clear = (x, y) => {
      const b = [x - 6, y - 6, x + ZW + 6, y + ZH + 6];
      if (boxes.some(q => q[0] < b[2] && b[0] < q[2] && q[1] < b[3] && b[1] < q[3])) return false;
      return !trails.some(([a, c]) => {
        const len = Math.hypot(c.x - a.x, c.y - a.y);
        for (let d = 0; d <= len; d += 8) {
          const px = a.x + (c.x - a.x) * d / len, py = a.y + (c.y - a.y) * d / len;
          if (px > b[0] - 18 && px < b[2] + 18 && py > b[1] - 18 && py < b[3] + 18) return true;
        }
        return false;
      });
    };
    const inset = 14;
    const xs = [view.x + inset, view.x + view.w - inset - ZW], ys = [view.y + view.h - inset - ZH, view.y + inset];
    const tries = [];
    for (const y of ys) for (const x of xs) tries.push([x, y]);   // corners: bottom-left, bottom-right, top-left, top-right
    for (let t = 0; t <= 1; t += 0.02) for (const y of ys) tries.push([view.x + inset + t * (view.w - 2 * inset - ZW), y]);
    for (let t = 0; t <= 1; t += 0.02) for (const x of xs) tries.push([x, view.y + inset + t * (view.h - 2 * inset - ZH)]);
    const at = tries.find(([x, y]) => clear(x, y));
    return at ? { x: at[0], y: at[1], w: ZW, h: ZH } : null;
  }

  function zombieSVG(z) {
    if (!z) return '';
    const cx = z.x + z.w / 2;
    return `<g class="lurker">
      <ellipse cx="${cx}" cy="${z.y + z.h / 2}" rx="${z.w * 1.3}" ry="${z.h * 0.8}" fill="url(#gDread)"/>
      <ellipse cx="${cx}" cy="${z.y + z.h - 2}" rx="${z.w * 0.55}" ry="${z.w / 6}" fill="#000" opacity=".45"/>
      <image href="${A('zombie.png')}" x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}"/>
    </g>`;
  }

  const copy = L => JSON.parse(JSON.stringify(L));
  const unpin = L => { for (const e of L.edges) delete e.t; return L; };   // pinned labels suit the old positions

  // A page is taller, for its width, than the game's board. Two steps make a level fill it:
  // 1) pull the spots closer together sideways, as far as the labels allow: the level then scales up, so
  //    every sprite and label prints bigger;
  // 2) spread the spots apart vertically on a taller board until the level's shape matches the page exactly.
  // Labels are laid out again for the new positions; a step is skipped if anything would overlap.
  function squeeze(L0, aspect) {
    const xs = L0.nodes.map(n => n.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    const at = sx => { const L = unpin(copy(L0)); for (const n of L.nodes) n.x = Math.round(mid + (n.x - mid) * sx); return L; };
    let lo = 0.5, hi = 1;
    for (let k = 0; k < 16; k++) {
      const sx = (lo + hi) / 2, c = contentBox(at(sx));
      if (c.w / c.h < aspect) lo = sx; else hi = sx;
    }
    for (let sx = hi; sx < 1; sx += 0.02) {
      const L = at(sx);
      if (!Graph.layoutProblems(L).length) return L;
    }
    return L0;
  }

  function stretch(L0, aspect) {
    const c0 = contentBox(L0);
    if (c0.w / c0.h <= aspect + 0.005) return L0;
    const ys = L0.nodes.map(n => n.y), top = Math.min(...ys), span = Math.max(...ys) - top;
    const at = sy => {
      const L = unpin(copy(L0));
      for (const n of L.nodes) n.y = Math.round(top + (n.y - top) * sy);
      L.boardH = 600 + Math.ceil(span * (sy - 1));
      return L;
    };
    let lo = 1, hi = 3;
    for (let k = 0; k < 18; k++) {
      const sy = (lo + hi) / 2, c = contentBox(at(sy));
      if (c.w / c.h > aspect) lo = sy; else hi = sy;
    }
    const L = at(hi);
    const problems = Graph.layoutProblems(L);
    if (problems.length) { console.warn(`${L0.name}: can't stretch the board: ${problems[0]}`); return L0; }
    return L;
  }

  // inches: page, margin, header, gap under the header
  const PAGE_W = 11, PAGE_H = 8.5, MARGIN = 0.25, HEAD = 1.0, GAP = 0.12;

  // Star thresholds, as exact numbers of hearts lost. Losing as many hearts as you started with means fainting.
  function starRanges(target, hearts) {
    const max = hearts - 1;
    const range = (lo, hi) => (lo > hi ? null : [lo, hi]);
    return [range(target, target), range(target + 1, Math.min(target + 2, max)), range(target + 3, max)];
  }
  // A star range as shown in the header: "9", "5–6", or "—" when you would faint first.
  const rangeText = r => (!r ? '—' : r[0] === r[1] ? String(r[0]) : `${r[0]}–${r[1]}`);

  function front(L, i) {
    const hearts = L.hearts || DEFAULT_HEARTS;
    const target = bestWalk(L).lost;
    const W = PAGE_W - 2 * MARGIN, H = PAGE_H - 2 * MARGIN - HEAD - GAP;
    const B = stretch(squeeze(L, W / H), W / H);
    // Pad the crop to the page's exact shape, so the board fills the space edge to edge.
    const c = contentBox(B);
    if (c.w / c.h > W / H) { const h = c.w * H / W; c.y -= (h - c.h) / 2; c.h = h; } else { const w = c.h * W / H; c.x -= (w - c.w) / 2; c.w = w; }
    const z = zombieSpot(B, c);
    if (!z) console.warn(`${L.name}: no room for the zombie in a corner`);
    const svg = boardSVG(B).replace('</svg>', zombieSVG(z) + '</svg>').replace('viewBox="0 0 1000 600"', `viewBox="${c.x.toFixed(1)} ${c.y.toFixed(1)} ${c.w.toFixed(1)} ${c.h.toFixed(1)}" style="width:${W}in;height:${H}in"`);
    const ranges = starRanges(target, hearts);
    const cell = (n, r) => `<div class="star-cell${r ? '' : ' off'}">
        <div class="cell-stars">${`<img src="${A('nether_star.png')}" alt="">`.repeat(n)}</div>
        <div class="cell-num">${rangeText(r)}</div>
      </div>`;
    return `<section class="sheet front">
      <header class="hero">
        <div class="lvl-badge${i + 1 >= 10 ? ' two' : ''}" aria-label="Level ${i + 1}">${i + 1}</div>
        <div class="hero-title"><h1>${esc(L.name)}</h1></div>
        <div class="slot hearts-slot">
          <div class="slot-body"><img src="${A('heart_full.png')}" alt=""><span class="big-num">${hearts}</span></div>
          <div class="slot-cap">start</div>
        </div>
        <div class="slot star-slot">
          <div class="slot-body">${cell(3, ranges[0])}${cell(2, ranges[1])}${cell(1, ranges[2])}</div>
          <div class="slot-cap">hearts lost</div>
        </div>
      </header>
      <div class="board-wrap">${svg}</div>
    </section>`;
  }

  // ---------- back: Dijkstra's plan for this level, and the answers ----------
  function back(L, i) {
    const walk = bestWalk(L);
    const plan = dijkstraPlan(L);
    const best = Graph.bestRoute(L, L.start, L.home);
    const name = id => L.nodes.find(n => n.id === id).name;

    // The notebook, big enough to fill in with a dry-erase marker on a laminated sheet: spots split into two
    // side-by-side tables on bigger levels, and the rows stretch to fill the page.
    const half = L.nodes.length > 7 ? Math.ceil(L.nodes.length / 2) : L.nodes.length;
    const order = n => (n.id === L.start ? 0 : n.home ? 2 : 1);   // START first, the house last
    const spots = L.nodes.slice().sort((a, b) => order(a) - order(b));
    const table = nodes => `<table class="notebook">
      <thead><tr><th>Spot</th><th>Signpost</th><th>Came from</th><th>Torch</th></tr></thead>
      <tbody>${nodes.map(n => `<tr><td><img src="${A(n.home ? 'house.png' : n.block)}" alt=""><span>${esc(n.name)}${n.id === L.start ? '<i>start</i>' : ''}</span></td><td></td><td></td><td></td></tr>`).join('')}</tbody>
    </table>`;
    const tables = [spots.slice(0, half), spots.slice(half)].filter(t => t.length).map(table).join('');

    const torchOrder = plan.s.order.map((id, k) => `${k + 1}. ${esc(name(id))} ${plan.s.dist[id]}`).join(' · ');
    const routeTxt = r => r.map(id => esc(name(id))).join(' → ');
    const ans = [`<p><b>Torch order (with final signposts):</b> ${torchOrder}.${plan.corrections ? ` Signposts corrected along the way: ${plan.corrections}.` : ''}</p>`];
    if (L.cursed && plan.s.dist[L.home] !== best.cost) {
      ans.push(`<p><b>Dijkstra's answer:</b> ${routeTxt(plan.route)}, costing ${plan.s.dist[L.home]}. <b>Wrong!</b> The true cheapest route is ${routeTxt(best.route)}, costing ${best.cost}.</p>`);
    } else {
      ans.push(`<p><b>Cheapest route:</b> ${routeTxt(best.route)}, costing ${best.cost}.</p>`);
    }
    if (L.sabotageEvery) {
      const steps = walk.steps.map(s => `${esc(name(s.to))} (${heartDelta(s.w)})${s.lava ? ` <i>lava on ${esc(name(s.lava.a))}–${esc(name(s.lava.b))}</i>` : ''}`).join(' → ');
      ans.push(`<p><b>Best walk (3 stars):</b> ${esc(name(L.start))} → ${steps}. Total ${walk.lost}.</p>`);
    } else if (walk.lost !== best.cost) {
      ans.push(`<p><b>Best walk (3 stars)</b>, since the zombie blocks stepping straight back: ${esc(name(L.start))} → ${walk.steps.map(s => esc(name(s.to))).join(' → ')}, costing ${walk.lost}.</p>`);
    }

    const notes = [];
    if (L.edges.some(e => e.rail)) notes.push('Rails go one way: only follow them in the direction of the arrows.');
    if (L.cursed) notes.push('Some rails give hearts back. Dijkstra assumes no trail does, so its answer here can be wrong: check routes through those rails yourself.');
    if (L.sabotageEvery) notes.push(`When the zombie pours lava, that trail costs ${ITEMS.lava.cost} more: plan again from where the villager stands.`);

    return `<section class="sheet back">
      <header class="back-head">
        <h1><span class="lvl">Level ${i + 1}</span> ${esc(L.name)}: plan with Dijkstra</h1>
      </header>
      <ol class="steps">
        <li>Write <b>0</b> on START. Every other spot starts at <b>∞</b>.</li>
        <li>Light the unlit spot with the <b>smallest</b> number. It's now final.</li>
        <li>For each trail out of it: its number + the trail's cost. <b>Smaller</b> than the neighbor's? Cross out, rewrite, note where it came from.</li>
        <li>Repeat until the house is lit.</li>
        <li>Follow "came from" back from the house: the cheapest route.</li>
      </ol>
      ${notes.length ? `<p class="notes">${notes.join(' ')}</p>` : ''}
      <div class="tables${half < L.nodes.length ? ' two' : ''}">${tables}</div>
      <div class="answers"><h3>Answer key</h3>${ans.join('')}</div>
    </section>`;
  }

  // ---------- the last page: how to play, printed on its own ----------
  function instructions() {
    const nums = f => LEVELS.map((L, i) => (f(L) ? i + 1 : null)).filter(Boolean);
    const list = a => a.join(', ');
    const lavaEvery1 = nums(L => L.sabotageEvery === 1), lavaEvery2 = nums(L => L.sabotageEvery === 2);
    const maxHearts = Math.max(...LEVELS.map(L => L.hearts || DEFAULT_HEARTS));
    const maxSpots = Math.max(...LEVELS.map(L => L.nodes.length));
    const icon = (src, cls = '') => `<img class="${cls}" src="${A(src)}" alt="">`;
    return `<section class="sheet howto">
      <header class="howto-head">
        <h1>Villager Escape: how to play</h1>
        <p>Walk the villager from START to the house, losing as few hearts as you can.</p>
      </header>
      <div class="howto-cols">
        <div>
          <h2>You need</h2>
          <ul class="tight-list">
            <li>A villager and a zombie</li>
            <li>Heart tokens: up to ${maxHearts}, plus spares for food</li>
            <li>Torches: one per spot, up to ${maxSpots}</li>
            <li>Lava tokens, for lava levels</li>
            <li>A dry-erase marker</li>
          </ul>
          <h2>The map</h2>
          <dl class="legend-list">
            <dt>${icon('nether_star.png')}</dt><dd>The header gives the level, your starting hearts, and the hearts lost that earn 3, 2 or 1 stars. "—" means you would faint first.</dd>
            <dt><span class="mini-label"><img src="${A('heart_full.png')}" alt=""><b class="loss">−3</b></span></dt><dd>A trail costs the number on its label. The items show why.</dd>
            <dt><span class="mini-label"><img src="${A('heart_absorbing_full.png')}" alt=""><b class="gain">+4</b></span></dt><dd>A gold heart gives hearts back.</dd>
            <dt>${icon('rail.png')}</dt><dd>Rails run one way, following the arrows.</dd>
            <dt><span class="mini-sign"></span></dt><dd>Signposts are blank, for your Dijkstra numbers.</dd>
          </dl>
        </div>
        <div>
          <h2>Playing</h2>
          <ol class="tight-list">
            <li>Put the villager on START and take the starting hearts.</li>
            <li>Each move, walk one trail to the next spot and pay its label: give back tokens for <b class="loss">−</b>, take tokens for <b class="gain">+</b>.</li>
            <li>After your first move, put the zombie on the spot you just left. After every move it steps onto the spot you just left, so you can't turn straight back. If you walk onto it, it catches you.</li>
            <li>Reach the house to win. If your hearts reach 0, even on the house, you faint.</li>
            <li>Count the hearts you lost (food counts back) and check the header for your stars. 3 stars is the fewest hearts anyone can lose on that level.</li>
          </ol>
          <h2>${icon('lava.png', 'h-icon')}Lava</h2>
          <p>On levels ${list(nums(L => L.sabotageEvery))}, after every move (levels ${list(lavaEvery1)}) or every second move (levels ${list(lavaEvery2)}), unless the villager is home, the zombie pours lava. Find the villager's cheapest route home from where it stands and put a lava token on that route's first trail, or on the next one if that trail already has 2. Each token adds ${ITEMS.lava.cost} to the trail's cost. A second player can be the zombie.</p>
        </div>
        <div>
          <h2>${icon('torch_icon.png', 'h-icon')}Dijkstra</h2>
          <p>The back of each sheet has Dijkstra's steps and a notebook. Use them to find the cheapest route before you walk, and again whenever lava changes the map.</p>
          <p><b>Plan first</b> on levels ${list(nums(L => L.scoutRequired))}: fill in the notebook until the house is lit before your first move.</p>
          <p><b>Cursed rails</b> on levels ${list(nums(L => L.cursed))}: some rails give hearts back. Dijkstra assumes no trail does, so its answer is wrong there. The answer key gives the true cheapest route.</p>
          <table class="terms">
            <tr><th>On the sheet</th><th>In Dijkstra's algorithm</th></tr>
            <tr><td>Spot</td><td>Node</td></tr>
            <tr><td>Trail</td><td>Edge</td></tr>
            <tr><td>Label number</td><td>Edge weight</td></tr>
            <tr><td>Signpost</td><td>Distance so far</td></tr>
            <tr><td>Torch</td><td>Finished node: its distance is final</td></tr>
            <tr><td>Came from</td><td>Previous node on the cheapest route</td></tr>
          </table>
          <p class="print-tip">The answer key is upside down at the bottom of each back. Print the level sheets double-sided, flipping on the short edge, and this page on its own.</p>
        </div>
      </div>
    </section>`;
  }

  document.getElementById('sheets').innerHTML = LEVELS.map((L, i) => front(L, i) + back(L, i)).join('') + instructions();

  // Long level names step down a size, and on the front may wrap to two lines, until they fit the header.
  const fit = () => {
    const fits = h => { const box = h.closest('.hero-title') || h; return h.scrollWidth <= h.clientWidth + 1 && box.scrollHeight <= box.clientHeight + 1; };
    for (const h of document.querySelectorAll('.hero h1')) {
      for (const [size, wrap] of [[48, 'nowrap'], [40, 'nowrap'], [32, 'normal'], [24, 'normal']]) {
        Object.assign(h.style, { fontSize: size + 'px', whiteSpace: wrap });
        if (fits(h)) break;
      }
    }
    for (const h of document.querySelectorAll('.back-head h1')) {
      for (const size of [32, 24]) { h.style.fontSize = size + 'px'; if (fits(h)) break; }
    }
    document.body.dataset.fitted = 'yes';
  };
  // Wait for fonts and images (icons change how much room the title has).
  Promise.all([document.fonts.ready, new Promise(r => (document.readyState === 'complete' ? r() : window.addEventListener('load', r)))]).then(fit);
})();
