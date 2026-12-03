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
  // A 3-star walk: the cheapest step every move (never straight back onto the zombie), with the zombie's
  // lava poured exactly as the game does. On levels without lava this is the cheapest route.
  function threeStarWalk(L0) {
    const L = JSON.parse(JSON.stringify(L0));
    let pos = L.start, zombie = null, moves = 0, lost = 0;
    const steps = [];
    while (pos !== L.home && moves < 60) {
      const next = Graph.stepOptions(L, pos, zombie).steps[0];
      if (!next) break;
      lost += next.w; moves++;
      const step = { from: pos, to: next.to, w: next.w };
      zombie = pos; pos = next.to;
      if (pos !== L.home && L.sabotageEvery && moves % L.sabotageEvery === 0) {
        const e = Graph.pickSabotage(L, pos);
        if (e) { e.items.push('lava'); step.lava = e; }
      }
      steps.push(step);
    }
    return { steps, lost, lava: steps.filter(s => s.lava).length };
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
      <pattern id="pRail" width="32" height="32" patternUnits="userSpaceOnUse" patternTransform="rotate(90)"><image href="${A('gravel.png')}" width="32" height="32"/><image href="${A('rail.png')}" width="32" height="32"/></pattern>
    </defs>
    <rect width="1000" height="600" fill="url(#pGround)"/>`;
    if (L.tint) out += `<rect width="1000" height="600" fill="${L.tint}" opacity="${L.tintOpacity ?? 0.38}"/>`;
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

  // The part of the 1000 x 600 board a level actually uses (spots, names, signposts, trail labels), so the
  // sheet can crop to it and print the level as big as the page allows.
  function contentBox(L) {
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
    const pad = 16;
    const x0 = Math.max(0, Math.min(...boxes.map(b => b[0])) - pad), y0 = Math.max(0, Math.min(...boxes.map(b => b[1])) - pad);
    const x1 = Math.min(1000, Math.max(...boxes.map(b => b[2])) + pad), y1 = Math.min(600, Math.max(...boxes.map(b => b[3])) + pad);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // A page is taller, for its width, than the game's board. So pull the spots closer together sideways until
  // the level's shape matches the space on the page: the level then scales up to fill the page, and every
  // sprite and label prints bigger. Labels are laid out again; if they would overlap, squeeze less.
  function squeezeToFit(L0, aspect) {
    const xs = L0.nodes.map(n => n.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    const squeezed = sx => {
      const L = JSON.parse(JSON.stringify(L0));
      for (const n of L.nodes) n.x = Math.round(mid + (n.x - mid) * sx);
      for (const e of L.edges) delete e.t;   // pinned label spots were chosen for the old positions
      return L;
    };
    let lo = 0.5, hi = 1;
    for (let k = 0; k < 16; k++) {
      const sx = (lo + hi) / 2, c = contentBox(squeezed(sx));
      if (c.w / c.h < aspect) lo = sx; else hi = sx;
    }
    for (let sx = hi; sx < 1; sx += 0.02) {
      const L = squeezed(sx);
      if (!Graph.layoutProblems(L).length) return L;
    }
    return L0;
  }

  const PAGE_W = 11, PAGE_H = 8.5, MARGIN = 0.25, HEAD = 0.62, GAP = 0.1;   // inches

  function front(L, i) {
    const hearts = L.hearts || DEFAULT_HEARTS;
    const target = threeStarWalk(L).lost;
    const W = PAGE_W - 2 * MARGIN, H = PAGE_H - 2 * MARGIN - HEAD - GAP;
    const B = squeezeToFit(L, W / H);
    const c = contentBox(B);
    const scale = Math.min(W / c.w, H / c.h);
    const svg = boardSVG(B).replace('viewBox="0 0 1000 600"', `viewBox="${c.x} ${c.y} ${c.w} ${c.h}" style="width:${(c.w * scale).toFixed(3)}in;height:${(c.h * scale).toFixed(3)}in"`);
    const star = (n, text) => `<span class="star"><span class="star-row">${'<span class="star-box"></span>'.repeat(n)}</span><span class="star-cap">${text}</span></span>`;
    const lose = k => `lose ${k} or fewer`;
    return `<section class="sheet front">
      <header class="sheet-head">
        <div class="title"><span class="lvl">Level ${i + 1}</span><h1>${esc(L.name)}</h1></div>
        <div class="head-right">
          <span class="hearts-start"><img src="${A('heart_full.png')}" alt="">${hearts} hearts</span>
          <span class="stars">${star(3, lose(target))}${star(2, lose(target + 2))}${star(1, 'reach home')}</span>
        </div>
      </header>
      <div class="board-wrap">${svg}</div>
    </section>`;
  }

  // ---------- back: Dijkstra's plan for this level, and the answers ----------
  function back(L, i) {
    const walk = threeStarWalk(L);
    const plan = dijkstraPlan(L);
    const best = Graph.bestRoute(L, L.start, L.home);
    const name = id => L.nodes.find(n => n.id === id).name;

    const rows = L.nodes.map(n => `<tr><td><img src="${A(n.home ? 'house.png' : n.block)}" alt="">${esc(n.name)}${n.id === L.start ? ' <i>(start)</i>' : ''}</td><td></td><td></td><td></td></tr>`).join('');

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
      ans.push(`<p><b>3-star walk, re-planning after every lava:</b> ${esc(name(L.start))} → ${steps}. Total ${walk.lost}.</p>`);
    } else if (walk.lost !== best.cost) {
      ans.push(`<p><b>3-star walk</b> (the zombie blocks stepping straight back): ${esc(name(L.start))} → ${walk.steps.map(s => esc(name(s.to))).join(' → ')}, costing ${walk.lost}.</p>`);
    }

    const notes = [];
    if (L.edges.some(e => e.rail)) notes.push('Rails go one way: only follow them in the direction of the arrows.');
    if (L.cursed) notes.push('Some rails give hearts back. Dijkstra assumes no trail does, so its answer here can be wrong: check routes through those rails yourself.');
    if (L.sabotageEvery) notes.push(`When the zombie pours lava, that trail costs ${ITEMS.lava.cost} more: plan again from where the villager stands.`);

    return `<section class="sheet back">
      <header class="sheet-head">
        <div class="title"><span class="lvl">Level ${i + 1}</span><h1>${esc(L.name)}: plan with Dijkstra</h1></div>
      </header>
      <div class="cols">
        <div class="col-rules">
          <ol class="steps">
            <li>Write <b>0</b> on START's signpost. Every other spot is <b>∞</b> (leave it blank).</li>
            <li>Put a torch on the unlit spot with the <b>smallest number</b>. That number is now final.</li>
            <li>For each trail out of that spot, add its number and the trail's cost (the number on the trail's label). If that beats the neighbor's signpost, cross the old number out, write the new one, and note where it came from.</li>
            <li>Repeat until the house has a torch.</li>
            <li>Follow "came from" back from the house to START. That's the cheapest route.</li>
          </ol>
          ${notes.length ? `<ul class="notes">${notes.map(n => `<li>${n}</li>`).join('')}</ul>` : ''}
        </div>
        <div class="col-plan">
          <table class="notebook">
            <thead><tr><th>Spot</th><th>Signpost <i>(cross out and rewrite)</i></th><th>Came from</th><th>Torch #</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
      <div class="answers"><h3>Answer key</h3>${ans.join('')}</div>
    </section>`;
  }

  document.getElementById('sheets').innerHTML = LEVELS.map((L, i) => front(L, i) + back(L, i)).join('');

  // Big levels have more rules and notebook rows: step the back's type and row height down until it fits.
  const spills = sheet => [...sheet.querySelectorAll('.cols > div')].some(col =>
    col.scrollHeight > col.clientHeight + 1 ||
    col.lastElementChild.getBoundingClientRect().bottom > sheet.querySelector('.answers').getBoundingClientRect().top);
  const fit = () => {
    for (const sheet of document.querySelectorAll('.sheet.back')) {
      sheet.classList.remove('tight', 'tighter');
      for (const cls of ['tight', 'tighter']) {
        if (!spills(sheet)) break;
        sheet.classList.add(cls);
      }
    }
    document.body.dataset.fitted = 'yes';
  };
  document.fonts.ready.then(fit);
})();
