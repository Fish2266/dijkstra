/* Villager Escape: single-player game loop, rendering and the hands-on Dijkstra planner. */
(() => {
  const A = n => 'assets/' + n;
  const $ = id => document.getElementById(id);
  const DEFAULT_HEARTS = 10;
  const MOVE_MS = 850;
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const LESSONS = {
    'meadow': 'You just solved a shortest-path problem by hand. Each spot is a node, each trail is an edge, and its heart cost is the edge\'s weight.',
    'lava-fields': 'Taking the cheapest next trail every time is a greedy strategy, and it can lose. Dijkstra never commits to a spot until it knows the cheapest total cost to reach it.',
    'torch-trail': 'That is Dijkstra\'s algorithm: light the cheapest unlit spot, update its neighbors\' signposts, repeat. A lit torch is final because every other way to reach that spot already costs at least as much, and no trail can make a route cheaper.',
    'zombie-night': 'When edge weights change, old answers go stale. Navigation apps re-run shortest-path searches every time traffic changes, just like you re-planned around the lava.',
    'cursed-orchard': 'Dijkstra assumes no edge has a negative weight. With one, a spot that already has a torch can get cheaper later, so Dijkstra\'s answer can be wrong. Bellman-Ford handles negative weights, at the price of more work.',
    'labyrinth': 'On a big map, guessing and greedy walking both fail. Dijkstra visits each spot once, cheapest first, so it stays fast even on maps with thousands of spots.',
    'deep-mine': 'Every time a signpost dropped, Dijkstra relaxed an edge: it found a cheaper way to a spot it had already seen. Only a lit torch is final, because nothing unlit can lead back to it more cheaply.',
    'blood-moon': 'When weights change after every move, a plan is only good for one step. Re-running the search from where you stand is how navigation apps handle traffic that keeps changing.',
    'nether-rails': 'With several negative edges, Dijkstra can be confidently wrong. Bellman-Ford relaxes every edge over and over until nothing improves. That handles negative weights, as long as no loop keeps giving hearts back forever.',
    'frozen-peaks': 'Cheap first steps and short routes both failed here. A signpost number is final only when it is the smallest unlit number left, however far that spot is from the start.',
    'desert-temple': 'Planning by hand on a big map is slow but certain. A computer runs the same steps millions of times a second, which is how map apps plan routes across whole countries.',
    'mangrove-swamp': 'Re-planning beat sticking to a plan. When the map keeps changing, the right move is to run the search again from where you stand.',
    'badlands-rails': 'Each time a rail gave hearts back to a spot that already had a torch, Dijkstra missed a cheaper route. More negative edges means more ways for it to be wrong.',
    'ocean-monument': 'Long routes with many trails are where Dijkstra shines. It never guesses: it always extends the cheapest known route by one more trail.',
    'mushroom-fields': 'With lava after every step, the cheapest route changed almost every move. A fresh search each turn is the only way to keep up.',
    'ancient-city': 'With almost no hearts to spare, only the true shortest path gets you out. Dijkstra guarantees that path whenever no trail gives hearts back.',
    'crimson-forest': 'Several negative rails, and Dijkstra still answered with full confidence. For graphs with negative edges, Bellman-Ford keeps relaxing every edge until nothing improves.',
    'warped-forest': 'Re-planning every step with one heart to spare is how robots and game characters move through worlds that change around them.',
    'the-end': 'Negative edges and a changing map together: Dijkstra\'s first answer was wrong, and every change made your plan older. The best route needs the right algorithm and fresh information.',
    'final-escape': 'You used everything: planning before moving, re-planning as the map changed, and knowing when Dijkstra can\'t be trusted. That is the whole story of shortest paths.',
  };

  let S = null;
  let chat = [];
  let progress = loadProgress();

  function loadProgress() {
    try { return JSON.parse(localStorage.getItem('villagerEscape.stars') || '{}') || {}; } catch (e) { return {}; }
  }
  function saveProgress() {
    try { localStorage.setItem('villagerEscape.stars', JSON.stringify(progress)); } catch (e) { /* storage unavailable */ }
  }

  const node = id => S.L.nodes.find(n => n.id === id);
  const nodeName = id => node(id).name;
  const nodeIcon = id => node(id).home ? 'house.png' : node(id).block;
  const fmtCost = w => (w === Infinity ? '∞' : String(w));
  const heartDelta = w => (w > 0 ? '−' + w : w < 0 ? '+' + (-w) : '0');

  function say(html, cls) {
    chat.push(cls ? `<span class="${cls}">${html}</span>` : html);
    if (chat.length > 30) chat.shift();
    renderChat();
  }

  // ---------- level lifecycle ----------
  function startLevel(i, intro = true) {
    stopAuto();
    const L = JSON.parse(JSON.stringify(LEVELS[i]));
    S = {
      idx: i, L, mode: L.scoutRequired ? 'plan' : 'walk', pos: L.start, hearts: L.hearts || DEFAULT_HEARTS, maxHearts: L.hearts || DEFAULT_HEARTS, trail: [L.start], zombie: null,
      regret: 0, offSteps: 0, hintUsed: false, moves: 0, lost: 0,
      scout: null, scoutDone: false, planStale: false, scoutUnlocked: !L.scoutRequired, scoutMistakes: 0,
      busy: false, ended: false, hintTarget: null, flashes: {}, zap: null, showRoutes: null,
      bestAtStart: Graph.bestRoute(L, L.start, L.home).cost, conflictExplained: false, villagerXY: null,
    };
    chat = [];
    say(`<span class="y">${L.name}</span>: get the villager to the house.`);
    if (L.scoutRequired) {
      S.scout = Graph.dijkstraStart(L, L.start);
      say('Plan this level with Dijkstra first. Walking unlocks once the house has a torch.', 'b');
    }
    renderAll();
    if (intro) showIntro();
  }

  // ---------- walking ----------
  function onNodeClick(id) {
    if (!S || S.busy || S.ended) return;
    if (S.mode === 'plan') return scoutClick(id);
    if (id === S.pos) { say(`You are already at the ${nodeName(id)}.`); return; }
    const o = Graph.outEdges(S.L, S.pos).find(x => x.to === id);
    if (!o) {
      const back = Graph.outEdges(S.L, id).find(x => x.to === S.pos);
      say(back ? 'That rail only runs the other way.' : `No trail goes straight from the ${nodeName(S.pos)} to the ${nodeName(id)}.`);
      return;
    }
    move(o);
  }

  function move(o) {
    S.busy = true;
    S.hintTarget = null;
    // Regret: hearts this step adds over the best step available (the zombie's spot doesn't count as available).
    const opts = Graph.stepOptions(S.L, S.pos, S.zombie);
    const taken = opts.steps.find(x => x.to === o.to);
    const r = !taken || taken.total === Infinity ? 99 : taken.total - opts.best;
    if (r > 1e-9) { S.regret += r; S.offSteps += 1; }

    const from = node(S.pos), to = node(o.to);
    const parts = [o.edge.rail ? `ride the rail ${heartDelta(RAIL_COST)}` : `walk ${heartDelta(WALK_COST)}`]
      .concat(o.edge.items.map(it => `${ITEMS[it].name.toLowerCase()} ${heartDelta(ITEMS[it].cost)}`));
    const run = S;
    renderBoard();
    // The zombie steps onto the spot the villager is leaving. On the first move it climbs out of the ground there.
    // If the villager walks back into the zombie, it stays put.
    const zombieMove = S.zombie === o.to ? null : { from: S.zombie ? node(S.zombie) : null, to: from };
    animateMove(from, to, o.edge.items, zombieMove, () => {
      if (S !== run) return; // level was restarted or switched mid-walk
      S.hearts -= o.w; S.lost += o.w; S.moves += 1;
      const prev = S.pos;
      S.pos = o.to; S.trail.push(o.to);
      say(`${from.name} → ${to.name}: ${parts.join(', ')}. <span class="${o.w > 0 ? 'r' : 'g'}">${heartDelta(o.w)} hearts</span>`);

      if (S.zombie === o.to) return endGame('caught');
      if (S.zombie === null) say(`A zombie claws out of the ground at the ${from.name}. It follows one step behind you.`, 'r');
      S.zombie = prev;
      if (S.hearts <= 0) return endGame('fainted');
      if (S.pos === S.L.home) return endGame('home');
      if (S.L.sabotageEvery && S.moves % S.L.sabotageEvery === 0) sabotage();
      S.busy = false;
      renderAll();
    });
  }

  const ZOMBIE_DX = 26, ZOMBIE_DY = -40, ZOMBIE_W = 30, ZOMBIE_H = 60;
  const VILLAGER_DX = -58, VILLAGER_DY = -40;
  const ease = t => (t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  const clamp01 = t => Math.max(0, Math.min(1, t));

  // Walks the villager from `from` to `to`. `zombie` is { from, to } (from = null means it rises out of
  // the ground at `to`) or null. The zombie starts a beat later and moves slower, so it visibly trails.
  function animateMove(from, to, items, zombie, done) {
    const vill = $('vill');
    const fx = $('fx');
    const dur = reduceMotion ? 1 : MOVE_MS;
    const zDelay = reduceMotion ? 0 : dur * 0.3;
    const zDur = reduceMotion ? 1 : dur * (zombie && !zombie.from ? 1.0 : 1.05);
    const total = zombie ? Math.max(dur, zDelay + zDur) : dur;

    let zEl = null, dirt = [];
    if (zombie && zombie.from) zEl = $('zomb');
    else if (zombie) ({ zEl, dirt } = spawnZombie(fx, zombie.to));

    items.forEach((it, i) => {
      const f = (i + 1) / (items.length + 1);
      setTimeout(() => {
        const x = from.x + (to.x - from.x) * f, y = from.y + (to.y - from.y) * f;
        floatText(fx, x, y - 30, `${heartDelta(ITEMS[it].cost)} ♥`, ITEMS[it].cost > 0 ? '#ff6b5e' : '#7ee07a');
      }, reduceMotion ? 0 : dur * f);
    });

    const t0 = performance.now();
    function step(now) {
      const elapsed = now - t0;

      // villager: quick hopping walk
      const t = clamp01(elapsed / dur), e = ease(t);
      const hop = Math.abs(Math.sin(t * Math.PI * 5)) * 6;
      if (vill) {
        vill.setAttribute('x', from.x + (to.x - from.x) * e + VILLAGER_DX);
        vill.setAttribute('y', from.y + (to.y - from.y) * e + VILLAGER_DY - hop);
      }

      // zombie: slow side-to-side shamble along the same trail
      if (zEl) {
        const tz = clamp01((elapsed - zDelay) / zDur), ez = ease(tz);
        const moving = tz > 0 && tz < 1;
        let x, y, rot = 0;
        if (zombie.from) {
          x = zombie.from.x + (zombie.to.x - zombie.from.x) * ez + ZOMBIE_DX;
          y = zombie.from.y + (zombie.to.y - zombie.from.y) * ez + ZOMBIE_DY - (moving ? Math.abs(Math.sin(tz * Math.PI * 4)) * 3 : 0);
          rot = moving ? Math.sin(tz * Math.PI * 4) * 8 : 0;
        } else {
          // rise out of the ground; the clip path hides whatever is still underground
          x = zombie.to.x + ZOMBIE_DX;
          y = zombie.to.y + ZOMBIE_DY + (1 - ez) * ZOMBIE_H;
          rot = moving ? Math.sin(tz * Math.PI * 7) * 6 : 0;
          dirt.forEach(d => {
            const td = clamp01((elapsed - zDelay - d.delay) / 650);
            d.el.setAttribute('x', d.x0 + d.vx * td);
            d.el.setAttribute('y', d.y0 - d.vy * td + 90 * td * td);
            d.el.setAttribute('opacity', td > 0 && td < 1 ? 1 : 0);
          });
        }
        zEl.setAttribute('x', x);
        zEl.setAttribute('y', y);
        zEl.setAttribute('transform', `rotate(${rot.toFixed(2)} ${x + ZOMBIE_W / 2} ${y + ZOMBIE_H})`);
      }

      if (elapsed < total) requestAnimationFrame(step); else done();
    }
    requestAnimationFrame(step);
  }

  // A zombie hidden below the ground line at node n, plus clods of dirt that fly up as it climbs out.
  function spawnZombie(layer, n) {
    const NS = 'http://www.w3.org/2000/svg';
    const groundY = n.y + ZOMBIE_DY + ZOMBIE_H;
    const clip = document.createElementNS(NS, 'clipPath');
    clip.setAttribute('id', 'zombieRise');
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', n.x + ZOMBIE_DX - 20); r.setAttribute('y', groundY - 200);
    r.setAttribute('width', ZOMBIE_W + 40); r.setAttribute('height', 200);
    clip.appendChild(r);
    layer.appendChild(clip);
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('clip-path', 'url(#zombieRise)');
    const zEl = document.createElementNS(NS, 'image');
    zEl.setAttribute('href', A('zombie.png'));
    zEl.setAttribute('width', ZOMBIE_W); zEl.setAttribute('height', ZOMBIE_H);
    zEl.setAttribute('x', n.x + ZOMBIE_DX); zEl.setAttribute('y', groundY);
    g.appendChild(zEl);
    layer.appendChild(g);
    const cx = n.x + ZOMBIE_DX + ZOMBIE_W / 2;
    const dirt = [-34, -20, -8, 8, 20, 34].map((vx, i) => {
      const el = document.createElementNS(NS, 'rect');
      el.setAttribute('width', 6); el.setAttribute('height', 6);
      el.setAttribute('fill', i % 2 ? '#5b3b1f' : '#7a5230'); el.setAttribute('opacity', 0);
      layer.appendChild(el);
      return { el, x0: cx - 3, y0: groundY - 4, vx, vy: 50 + (i % 3) * 14, delay: i * 40 };
    });
    return { zEl, dirt };
  }

  function floatText(layer, x, y, text, color) {
    if (!layer) return;
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', x); t.setAttribute('y', y); t.setAttribute('text-anchor', 'middle');
    t.setAttribute('class', 'float'); t.setAttribute('fill', color);
    t.textContent = text;
    layer.appendChild(t);
    setTimeout(() => t.remove(), 1400);
  }

  function sabotage() {
    const e = Graph.pickSabotage(S.L, S.pos);
    if (!e) return;
    e.items.push('lava');
    S.zap = e;
    say(`The zombie poured lava on your cheapest route: the trail between the ${nodeName(e.a)} and the ${nodeName(e.b)} now costs ${Graph.weight(e)}.`, 'r');
    if (S.scout && !S.planStale) {
      stopAuto();
      S.planStale = true;
      say('The map changed, so your plan is out of date. Re-plan from where you stand.', 'b');
    }
  }

  function useHint() {
    if (!S || S.busy || S.ended) return;
    const opts = Graph.stepOptions(S.L, S.pos, S.zombie);
    if (!opts.steps.length || opts.best === Infinity) return;
    S.hintUsed = true;
    S.hintTarget = opts.steps[0].to;
    say(`Spyglass: the cheapest way home from here goes to the ${nodeName(S.hintTarget)} next and costs ${opts.best} hearts in total.`, 'y');
    renderAll();
  }

  // ---------- Dijkstra planner ----------
  // Two modes, shown as tabs: in 'walk' clicking a spot walks there; in 'plan' it lights a torch.
  // S.scout is the plan (Dijkstra's state). S.planStale marks a plan the zombie has made out of date.

  function openWalk() {
    if (!S || S.busy || S.ended) return;
    if (!S.scoutUnlocked) { say('Walking unlocks once your plan reaches the house. Keep lighting torches.', 'b'); return; }
    stopAuto();
    S.mode = 'walk';
    renderAll();
  }

  // Open the planner. Keeps a plan in progress; starts a fresh one from where you stand otherwise.
  function openPlan() {
    if (!S || S.busy || S.ended) return;
    const keep = S.scout && !S.planStale && (!S.scoutDone || S.scout.source === S.pos);
    S.mode = 'plan';
    if (keep) return renderAll();
    S.scout = Graph.dijkstraStart(S.L, S.pos);
    S.scoutDone = false; S.planStale = false;
    S.flashes = { [S.pos]: true };
    say(`Planning from the ${nodeName(S.pos)}. Its signpost says 0 and every other spot says ∞.`, 'b');
    renderAll();
  }

  function cheapestUnlit() {
    const f = Graph.frontier(S.L, S.scout);
    return f.filter(id => S.scout.dist[id] === S.scout.dist[f[0]]);
  }

  function scoutClick(id, auto = false) {
    const s = S.scout;
    if (S.scoutDone) { say('This plan is finished. Switch to Walk to follow it.'); return; }
    const res = Graph.dijkstraLight(S.L, s, id);
    if (!res.ok) {
      S.scoutMistakes += 1;
      if (res.reason === 'lit') say(`The ${nodeName(id)} already has a torch. Its cost is final.`);
      else if (res.reason === 'unreached') say(`The ${nodeName(id)} still says ∞. Light a torch next to it first.`);
      else say(`Not yet. The ${nodeName(id)} costs ${s.dist[id]}, but the ${res.better.map(nodeName).join(' / ')} costs only ${s.dist[res.better[0]]}. Dijkstra always lights the cheapest unlit spot.`, 'r');
      renderAll();
      return;
    }
    S.flashes = {};
    say(`${auto ? 'Dijkstra lights' : 'Torch lit at'} the ${nodeName(id)}: cost ${s.dist[id]} is now final.`, 'y');
    res.updates.forEach(u => {
      S.flashes[u.node] = true;
      say(`Signpost at the ${nodeName(u.node)}: ${fmtCost(u.old)} → ${u.now} (via the ${nodeName(u.from)}).`);
    });
    if (!res.updates.length && !res.conflicts.length) say('No neighbor got a cheaper number.');
    res.conflicts.forEach(c => {
      say(`Trouble! The rail from the ${nodeName(c.from)} reaches the ${nodeName(c.node)} for ${c.now}, but its torch was already lit at ${c.old}. Dijkstra cannot change a lit torch, so its answer is now wrong.`, 'r');
    });
    if (res.conflicts.length && !S.conflictExplained) {
      S.conflictExplained = true;
      stopAuto();
      setTimeout(() => showConflict(res.conflicts[0]), 300);
    }
    if (id === S.L.home) {
      S.scoutDone = true; S.scoutUnlocked = true;
      stopAuto();
      const route = Graph.dijkstraRoute(s, S.L.home);
      say(`The house is lit. Dijkstra says the cheapest route costs ${s.dist[S.L.home]} hearts: ${route.map(nodeName).join(' → ')}.`, 'g');
      if (S.L.cursed) say('Dijkstra is sure of itself here. Is that really the best you can do?', 'y');
      S.mode = 'walk';
    }
    renderAll();
  }

  // Help: Dijkstra lights one torch, or keeps going until the plan is done. Either limits stars to 2.
  function autoStep() {
    if (!S || S.ended || S.busy || S.mode !== 'plan' || S.scoutDone) return;
    const next = cheapestUnlit()[0];
    if (!next) return;
    S.hintUsed = true;
    scoutClick(next, true);
  }

  let autoTimer = null;
  function toggleAutoFinish() {
    if (!S || S.ended || S.busy) return;
    if (autoTimer) { stopAuto(); say('Paused. Light the next torch yourself, or press Finish again.'); return renderAll(); }
    if (S.mode !== 'plan' || S.scoutDone) return;
    S.hintUsed = true;
    say('Dijkstra is finishing the plan. This limits you to 2 stars.', 'y');
    const tick = () => (S && S.mode === 'plan' && !S.scoutDone ? autoStep() : stopAuto());
    autoTimer = setInterval(tick, reduceMotion ? 500 : 1000);
    tick();
    renderAll();
  }
  function stopAuto() { if (autoTimer) { clearInterval(autoTimer); autoTimer = null; } }

  // ---------- end of level ----------
  function endGame(kind) {
    S.ended = true; S.busy = false;
    stopAuto();
    if (kind !== 'home') {
      say(kind === 'caught' ? 'You walked right back into the zombie.' : 'You ran out of hearts.', 'r');
      renderAll();
      return showModal(`
        <h2>${kind === 'caught' ? 'The zombie got you' : 'Out of hearts'}</h2>
        <p>${kind === 'caught' ? 'The zombie follows one step behind. Turning back walks straight into it.' : 'Long detours and dangerous trails drained every heart.'}</p>`,
        [{ label: 'Try again', primary: true, act: () => { closeModal(); startLevel(S.idx, false); } }]);
    }
    let stars = S.regret < 1e-9 ? 3 : S.regret <= 2 ? 2 : 1;
    if (S.hintUsed) stars = Math.min(stars, 2);
    const prevBest = progress[S.L.id] || 0;
    if (stars > prevBest) { progress[S.L.id] = stars; saveProgress(); }
    say(`Home safe with ${S.hearts} hearts.`, 'g');
    S.showRoutes = { mine: S.trail.slice(), best: Graph.bestRoute(S.L, S.L.start, S.L.home).route };
    renderAll();

    const dynamic = !!S.L.sabotageEvery;
    const lines = [];
    lines.push(`<p>You lost <strong>${S.lost}</strong> heart${S.lost === 1 ? '' : 's'}${dynamic ? '' : `. The cheapest route loses <strong>${S.bestAtStart}</strong>`}.</p>`);
    if (S.offSteps === 0) lines.push('<p>Every step you took was on a cheapest route at the moment you took it.</p>');
    else lines.push(`<p>${S.offSteps} step${S.offSteps === 1 ? ' was' : 's were'} off the cheapest route, costing you ${S.regret >= 99 ? 'a lot' : S.regret} extra heart${S.regret === 1 ? '' : 's'}.</p>`);
    if (S.hintUsed) lines.push('<p>You used help from Dijkstra or the spyglass, so the most you can earn is 2 stars.</p>');
    if (S.L.cursed && S.scout && S.scout.source === S.L.start && S.scout.conflicts.length) lines.push(`<p>Dijkstra said the best route cost ${S.scout.dist[S.L.home]}. The true best costs ${S.bestAtStart}.</p>`);
    const starImgs = [0, 1, 2].map(i => `<img src="${A('nether_star.png')}" alt="" class="${i < stars ? 'pop' : 'off'}" style="animation-delay:${i * 0.25}s">`).join('');
    const next = S.idx + 1 < LEVELS.length;
    showModal(`
      <h2>Home safe!</h2>
      <div class="big-stars" role="img" aria-label="${stars} of 3 stars">${starImgs}</div>
      ${lines.join('')}
      <div class="callout"><strong>What this shows:</strong> ${LESSONS[S.L.id]}</div>
      <p class="fine">On the map: your route is the red line, the cheapest route is gold.</p>`,
      [
        { label: 'See the map', act: closeModal },
        { label: 'Play again', act: () => { closeModal(); startLevel(S.idx, false); } },
        next ? { label: 'Next level', primary: true, act: () => { closeModal(); startLevel(S.idx + 1); } } : null,
      ].filter(Boolean));
  }

  // ---------- modals ----------
  function showModal(html, buttons) {
    $('modalBody').innerHTML = html;
    const box = $('modalActions');
    box.innerHTML = '';
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'mc-btn' + (b.primary ? ' primary' : '');
      el.textContent = b.label; el.addEventListener('click', b.act);
      box.appendChild(el);
    });
    $('modal').hidden = false;
    const focusEl = box.querySelector('.primary') || box.querySelector('button');
    if (focusEl) focusEl.focus();
  }
  function closeModal() { $('modal').hidden = true; }

  function showIntro() {
    const L = S.L;
    const used = [...new Set(L.edges.flatMap(e => e.items))];
    const legend = used.map(it => `<li><img src="${A(ITEMS[it].img)}" alt="">${ITEMS[it].name}<span class="v ${ITEMS[it].cost > 0 ? 'loss' : 'gain'}">${heartDelta(ITEMS[it].cost)} ♥</span></li>`).join('');
    showModal(`
      <h2>Level ${S.idx + 1}: ${L.name}</h2>
      <p class="story">${L.story}</p>
      <ul>${L.goals.map(g => `<li>${g}</li>`).join('')}</ul>
      <p class="fine">On this map:</p>
      <ul class="legend">${legend}</ul>`,
      [{ label: 'Start', primary: true, act: closeModal }]);
  }

  function showConflict(c) {
    showModal(`
      <h2>Dijkstra just broke</h2>
      <p>The ${nodeName(c.node)} got its torch with cost <strong>${c.old}</strong>. Then a rail from the ${nodeName(c.from)} that gives hearts back offered a way there for <strong>${c.now}</strong>.</p>
      <p>Dijkstra lights a torch only when nothing could make that spot cheaper later. That promise holds only if every trail costs 0 or more. A trail that gives hearts back has a negative weight, and it broke the promise.</p>
      <div class="callout">Finish the plan to see Dijkstra's answer. Then try to beat it.</div>`,
      [{ label: 'Keep going', primary: true, act: closeModal }]);
  }

  // ---------- rendering ----------
  function renderAll() {
    renderBoard(); renderHud(); renderPanel(); renderModes(); renderNav(); renderChat();
  }

  function renderChat() {
    const last = chat.slice(-5);
    $('chat').innerHTML = last.map((m, i) => `<p class="${i < last.length - 2 ? 'old' : ''}">${m}</p>`).join('');
  }

  function renderNav() {
    $('levelNav').innerHTML = LEVELS.map((L, i) => {
      const st = progress[L.id] || 0;
      const stars = [0, 1, 2].map(k => `<img src="${A('nether_star.png')}" alt="" class="${k < st ? '' : 'off'}">`).join('');
      return `<button type="button" class="level-tab" data-level="${i}" aria-current="${S && S.idx === i}" title="${L.name}" aria-label="Level ${i + 1}: ${L.name}, ${st} of 3 stars"><span>${i + 1}</span><span class="mini-stars">${stars}</span></button>`;
    }).join('');
  }

  function renderHud() {
    const h = $('hearts');
    let html = '';
    for (let i = 0; i < S.maxHearts; i++) {
      html += `<img src="${A(i < S.hearts ? 'heart_full.png' : 'heart_container.png')}" alt="">`;
    }
    for (let i = S.maxHearts; i < S.hearts; i++) html += `<img src="${A('heart_absorbing_full.png')}" alt="">`;
    h.innerHTML = html;
    h.setAttribute('aria-label', `${Math.max(0, S.hearts)} hearts`);
    $('stats').innerHTML = `<span>Moves: ${S.moves}</span><span>Hearts lost: ${S.lost}</span>${S.hintUsed ? '<span>Max 2 stars</span>' : ''}`;
  }

  // Tabs, the Walk and Plan cards, and the badge on the board that says what clicking does.
  function renderModes() {
    if (!S) return;
    const planning = S.mode === 'plan';
    const tw = $('tabWalk'), tp = $('tabPlan');
    tw.setAttribute('aria-selected', String(!planning));
    tp.setAttribute('aria-selected', String(planning));
    tw.disabled = S.ended; tp.disabled = S.ended;
    tw.classList.toggle('locked', !S.scoutUnlocked);
    tw.title = S.scoutUnlocked ? '' : 'Unlocks when your plan reaches the house';
    $('walkCard').hidden = planning;
    $('planCard').hidden = !planning;
    $('boardFrame').classList.toggle('planning', planning);

    // Walk card
    const stale = S.scout && S.planStale;
    $('walkStatus').innerHTML = S.ended ? 'Level complete.'
      : !S.scoutUnlocked ? 'Walking unlocks once your plan reaches the house. Open <strong>Plan with Dijkstra</strong>.'
      : stale ? '<strong>The zombie changed the map.</strong> Your plan is out of date.'
      : S.scoutDone ? `Plan ready: the gold footprints show the cheapest route. Click a glowing spot to walk.`
      : `You are at the ${nodeName(S.pos)}. Click a glowing spot to walk there.`;
    $('btnReplan').hidden = !stale || S.ended;
    $('btnHint').disabled = S.ended || !S.scoutUnlocked;

    // Plan card
    if (planning && S.scout) {
      const sc = S.scout;
      const total = S.L.nodes.filter(n => sc.dist[n.id] !== Infinity || Graph.distTo(S.L, n.id)[sc.source] !== Infinity).length;
      const lit = sc.done.length;
      $('planBar').style.width = `${Math.round(100 * (S.scoutDone ? 1 : lit / Math.max(total, 1)))}%`;
      $('planCount').textContent = S.scoutDone ? 'House lit' : `${lit} torch${lit === 1 ? '' : 'es'} lit`;
      let step;
      if (S.scoutDone) step = `<strong>Done.</strong> The cheapest route costs ${sc.dist[S.L.home]} hearts.`;
      else {
        const c = cheapestUnlit();
        step = c.length === 1
          ? `Light the cheapest unlit spot: <strong>${nodeName(c[0])}</strong> (cost ${sc.dist[c[0]]}).`
          : `Light one of the cheapest unlit spots: <strong>${c.map(nodeName).join(' or ')}</strong> (cost ${sc.dist[c[0]]}).`;
        if (S.scoutMistakes === 0 && lit === 0) step += ' Click it on the map.';
      }
      $('planStep').innerHTML = step;
      $('btnAutoStep').disabled = S.scoutDone || !!autoTimer;
      $('btnAutoFinish').disabled = S.scoutDone;
      $('btnAutoFinish').textContent = autoTimer ? 'Pause' : 'Finish the plan for me';
      $('btnAutoFinish').classList.toggle('active', !!autoTimer);
    }
    $('boardMode').textContent = S.ended ? '' : planning ? 'Planning · click the cheapest unlit spot' : 'Walking · click a glowing spot';
  }

  function renderPanel() {
    $('levelName').textContent = `Level ${S.idx + 1}: ${S.L.name}`;

    // Only this level's items, dangers first, most expensive first.
    const used = [...new Set(S.L.edges.flatMap(e => e.items))].sort((x, y) => ITEMS[y].cost - ITEMS[x].cost);
    $('legend').innerHTML = used.map(it => `<li><img src="${A(ITEMS[it].img)}" alt="">${ITEMS[it].name}<span class="v ${ITEMS[it].cost > 0 ? 'loss' : 'gain'}">${heartDelta(ITEMS[it].cost)}</span></li>`).join('');

    const nb = $('notebook');
    nb.hidden = !(S.scout && S.mode === 'plan');
    if (nb.hidden) return;
    const s = S.scout;
    const f = Graph.frontier(S.L, s);
    let hb = f.slice(0, 9).map((id, i) => `<div class="hot-slot" style="left:${(3 + 20 * i) / 182 * 100}%" title="${nodeName(id)}: ${s.dist[id]}"><img src="${A(nodeIcon(id))}" alt="${nodeName(id)}"><span class="n">${s.dist[id]}</span></div>`).join('');
    if (f.length) hb += '<div class="hot-sel"></div>';
    $('hotbar').innerHTML = hb;
    $('hotbar').setAttribute('aria-label', f.length ? 'Frontier: ' + f.map(id => `${nodeName(id)} ${s.dist[id]}`).join(', ') : 'Frontier is empty');
    $('distTable').querySelector('tbody').innerHTML = S.L.nodes.map(n => {
      const done = s.done.includes(n.id), front = f.includes(n.id);
      const cls = [done ? 'done' : '', front ? 'front' : '', S.flashes[n.id] ? 'flash' : ''].join(' ');
      return `<tr class="${cls}"><td><img src="${A(nodeIcon(n.id))}" alt="">${n.name}</td><td>${fmtCost(s.dist[n.id])}</td><td>${s.prev[n.id] ? nodeName(s.prev[n.id]) : '—'}</td><td>${done ? '<span class="lit">Lit</span>' : front ? 'Frontier' : ''}</td></tr>`;
    }).join('');
  }

  function edgeGeom(e) {
    const a = node(e.a), b = node(e.b);
    const dx = b.x - a.x, dy = b.y - a.y;
    return { a, b, len: Math.hypot(dx, dy), ang: Math.atan2(dy, dx) * 180 / Math.PI };
  }

  function renderBoard() {
    const L = S.L;
    const reach = (S.mode === 'walk' && !S.ended && !S.busy && S.scoutUnlocked) ? Graph.outEdges(L, S.pos) : [];
    const reachIds = new Set(reach.map(o => o.to));
    const reachEdges = new Set(reach.map(o => o.edge));
    const s = S.planStale ? null : S.scout; // an out-of-date plan isn't drawn
    const front = s && S.mode === 'plan' ? new Set(Graph.frontier(L, s)) : new Set();
    const planRoute = s && S.scoutDone ? Graph.dijkstraRoute(s, L.home) : null;
    const planEdges = new Set();
    if (planRoute) for (let i = 0; i + 1 < planRoute.length; i++) planEdges.add(planRoute[i] + '>' + planRoute[i + 1]);

    let out = `<defs>
      <pattern id="pGround" width="64" height="64" patternUnits="userSpaceOnUse"><image href="${A(L.ground ? `ground_${L.ground}.png` : 'grass.png')}" width="64" height="64"/></pattern>
      <pattern id="pTrail" width="32" height="32" patternUnits="userSpaceOnUse"><image href="${A(L.path ? `path_${L.path}.png` : 'dirt_path.png')}" width="32" height="32"/></pattern>
      <pattern id="pRail" width="32" height="32" patternUnits="userSpaceOnUse" patternTransform="rotate(90)"><image href="${A('gravel.png')}" width="32" height="32"/><image href="${A('rail.png')}" width="32" height="32"/></pattern>
      <pattern id="pPlank" width="32" height="32" patternUnits="userSpaceOnUse"><image href="${A('oak_planks.png')}" width="32" height="32"/></pattern>
      <radialGradient id="gTorch">
        <stop offset="0" stop-color="#fff6c8" stop-opacity="1"/>
        <stop offset=".2" stop-color="#ffd75e" stop-opacity=".8"/>
        <stop offset=".55" stop-color="#ff9f2e" stop-opacity=".32"/>
        <stop offset="1" stop-color="#ff7a00" stop-opacity="0"/>
      </radialGradient>
      <marker id="mGold" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#f6c544" stroke="#5a3d00" stroke-width="1"/></marker>
    </defs>
    <rect width="1000" height="600" fill="url(#pGround)"/>`;
    if (L.tint) out += `<rect width="1000" height="600" fill="${L.tint}" opacity="${L.tintOpacity ?? 0.38}"/>`;

    // Trails in three layers, so where trails meet, one trail's dark edge never runs across another trail:
    // 1) every trail's edge, as one shape so overlaps don't darken twice; 2) every trail's surface;
    // 3) highlights, sabotage flashes and rail arrows.
    const along = (e, inner) => { const g = edgeGeom(e); return `<g transform="translate(${g.a.x} ${g.a.y}) rotate(${g.ang})">${inner(g)}</g>`; };
    out += '<g opacity=".35">' + L.edges.map(e => along(e, g => `<rect x="-6" y="-18" width="${g.len + 12}" height="36" fill="#000"/>`)).join('') + '</g>';
    out += L.edges.map(e => along(e, g => `<rect x="0" y="-15" width="${g.len}" height="30" fill="url(#${e.rail ? 'pRail' : 'pTrail'})"/>`)).join('');
    for (const e of L.edges) {
      out += along(e, g => {
        let o = '';
        if (reachEdges.has(e)) o += `<rect x="0" y="-15" width="${g.len}" height="30" fill="#ffe066" opacity=".28"/>`;
        if (S.zap === e) o += `<rect class="zap" x="0" y="-18" width="${g.len}" height="36" fill="#ff4d1a" opacity=".8"/>`;
        // One arrow just past each end's tile (labels sit nearer the middle), so the direction always shows.
        if (e.oneway) for (const x of [48, g.len - 48]) o += `<path d="M${x - 9},-11 L${x + 9},0 L${x - 9},11" fill="none" stroke="#ffd24a" stroke-width="5" stroke-linejoin="round"/>`;
        return o;
      });
    }
    // planned footprints and replay routes
    if (s) {
      for (const n of L.nodes) {
        const p = s.prev[n.id];
        if (!p) continue;
        const a = node(p), b = n;
        const onPlan = planEdges.has(p + '>' + n.id);
        out += `<line x1="${a.x}" y1="${a.y}" x2="${(a.x + b.x) / 2}" y2="${(a.y + b.y) / 2}" stroke="#f6c544" stroke-width="${onPlan ? 7 : 3}" stroke-dasharray="${onPlan ? '12 7' : '6 6'}" opacity="${onPlan ? 1 : .7}" marker-end="url(#mGold)"/>`;
        if (onPlan) out += `<line x1="${(a.x + b.x) / 2}" y1="${(a.y + b.y) / 2}" x2="${b.x}" y2="${b.y}" stroke="#f6c544" stroke-width="7" stroke-dasharray="12 7"/>`;
      }
    }
    if (S.showRoutes) {
      const pts = (r, off) => r.map(id => `${node(id).x + off},${node(id).y + off}`).join(' ');
      out += `<polyline points="${pts(S.showRoutes.best, 7)}" fill="none" stroke="#f6c544" stroke-width="7" stroke-linejoin="round" opacity=".95"/>`;
      out += `<polyline points="${pts(S.showRoutes.mine, -7)}" fill="none" stroke="#e5372d" stroke-width="5" stroke-dasharray="10 6" stroke-linejoin="round"/>`;
    }
    // trail labels: items + heart cost
    const labelAt = Graph.layoutLabels(L);
    L.edges.forEach((e, i) => {
      const { x: px, y: py } = labelAt[i];
      const w = Graph.weight(e);
      const stacks = Graph.itemStacks(e.items);
      const n = stacks.length;
      const icons = n * 26;
      const W = Graph.labelWidth(e.items);
      const x0 = -W / 2;
      out += `<g transform="translate(${px} ${py})"><rect x="${x0}" y="-17" width="${W}" height="34" rx="3" fill="#1a120a" opacity=".86" stroke="#000" stroke-width="2"/>`;
      stacks.forEach((st, k) => {
        const ix = x0 + 6 + k * 26;
        out += `<image href="${A(ITEMS[st.item].img)}" x="${ix}" y="-12" width="24" height="24"><title>${st.count > 1 ? st.count + ' × ' : ''}${ITEMS[st.item].name} ${heartDelta(ITEMS[st.item].cost)}${st.count > 1 ? ' each' : ''}</title></image>`;
        if (st.count > 1) out += `<text class="stack-count" x="${ix + 25}" y="13" text-anchor="end">${st.count}</text>`;
      });
      const bx = x0 + 6 + icons + (n ? 6 : 0);
      out += `<image href="${A(w < 0 ? 'heart_absorbing_full.png' : 'heart_full.png')}" x="${bx}" y="-9" width="18" height="18"/>`;
      out += `<text class="badge-text ${w > 0 ? 'loss' : w < 0 ? 'gain' : 'zero'}" x="${bx + 21}" y="6">${heartDelta(w)}</text></g>`;
    });
    // spots
    for (const n of L.nodes) {
      const isReach = reachIds.has(n.id);
      const isHint = S.hintTarget === n.id;
      out += `<g transform="translate(${n.x} ${n.y})">`;
      if (isReach) out += '<rect class="reach-ring" x="-41" y="-41" width="82" height="82"/>';
      if (isHint) out += '<rect x="-46" y="-46" width="92" height="92" fill="none" stroke="#8fd3ff" stroke-width="5"/>';
      if (front.has(n.id)) out += '<rect class="front-ring" x="-40" y="-40" width="80" height="80"/>';
      if (n.home) {
        out += `<image href="${A('house.png')}" x="-50" y="-64" width="100" height="100"/>`;
        out += `<text class="node-label" x="0" y="58" text-anchor="middle">${n.name}</text>`;
      } else {
        out += `<rect x="-30" y="-26" width="64" height="64" fill="#000" opacity=".35"/>
          <image href="${A(n.block)}" x="-32" y="-32" width="64" height="64"/>
          <rect x="-32" y="-32" width="64" height="64" fill="none" stroke="#000" stroke-width="2"/>
          <text class="node-label" x="0" y="54" text-anchor="middle">${n.name}</text>`;
      }
      if (s) {
        const top = n.home ? -84 : -58;
        const d = s.dist[n.id];
        out += `<g transform="translate(0 ${top})"><g class="${S.flashes[n.id] ? 'sign-flash' : ''}" style="transform-box:fill-box;transform-origin:center">
          <rect x="-3" y="-2" width="6" height="20" fill="#6b4a26"/>
          <rect x="-28" y="-28" width="56" height="28" fill="url(#pPlank)" stroke="#3b2a14" stroke-width="2"/>
          <text class="sign-text" x="0" y="-7" text-anchor="middle">${fmtCost(d)}</text></g></g>`;
        if (s.done.includes(n.id)) {
          // Torch light: a soft glow centred on the flame that brightens what's behind it and flickers.
          const tx = n.home ? 26 : 20, ty = n.home ? -66 : -60;
          out += `<circle class="torch-glow" cx="${tx + 24}" cy="${ty + 17}" r="34" fill="url(#gTorch)"/>`;
          out += `<image href="${A('torch.png')}" x="${tx}" y="${ty}" width="48" height="48"/>`;
        }
      }
      out += `<rect class="node-hit" data-id="${n.id}" x="-44" y="-44" width="88" height="104" fill="transparent" tabindex="0" role="button" aria-label="${n.name}${s ? ', signpost ' + fmtCost(s.dist[n.id]) : ''}${isReach ? ', you can walk here' : ''}"/>`;
      out += '</g>';
    }
    // characters
    if (S.zombie) {
      const z = node(S.zombie);
      out += `<image id="zomb" href="${A('zombie.png')}" x="${z.x + ZOMBIE_DX}" y="${z.y + ZOMBIE_DY}" width="${ZOMBIE_W}" height="${ZOMBIE_H}"><title>Zombie</title></image>`;
    }
    const v = node(S.pos);
    const inside = S.ended && S.pos === L.home;
    out += `<image id="vill" href="${A('villager.png')}" x="${v.x + VILLAGER_DX}" y="${v.y + VILLAGER_DY}" width="30" height="58" opacity="${inside ? 0 : 1}"><title>Villager</title></image>`;
    out += '<g id="fx"></g>';
    const board = $('board');
    const focused = board.contains(document.activeElement) && document.activeElement.dataset ? document.activeElement.dataset.id : null;
    board.innerHTML = out;
    if (focused) { const el = board.querySelector(`.node-hit[data-id="${focused}"]`); if (el) el.focus(); }
    S.flashes = {};
    S.zap = null;
  }

  // ---------- wiring ----------
  function wire() {
    const board = $('board');
    board.addEventListener('click', ev => {
      const hit = ev.target.closest('.node-hit');
      if (hit) onNodeClick(hit.dataset.id);
    });
    board.addEventListener('keydown', ev => {
      const hit = ev.target.closest && ev.target.closest('.node-hit');
      if (hit && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); onNodeClick(hit.dataset.id); }
    });
    $('tabWalk').addEventListener('click', openWalk);
    $('tabPlan').addEventListener('click', openPlan);
    $('btnAutoStep').addEventListener('click', autoStep);
    $('btnAutoFinish').addEventListener('click', toggleAutoFinish);
    $('btnReplan').addEventListener('click', openPlan);
    $('btnHint').addEventListener('click', useHint);
    $('btnRestart').addEventListener('click', () => S && startLevel(S.idx, false));
    $('levelNav').addEventListener('click', ev => {
      const b = ev.target.closest('[data-level]');
      if (b) startLevel(Number(b.dataset.level));
    });
    // On compact screens the explanation box sits right under the hearts; on wide screens, under the map.
    const compact = window.matchMedia('(max-width: 960px)');
    const placeChat = () => {
      if (compact.matches) document.querySelector('.hud').after($('chat'));
      else document.querySelector('.board-col').appendChild($('chat'));
    };
    compact.addEventListener('change', placeChat);
    placeChat();
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape' && !$('modal').hidden) closeModal();
    });
  }

  wire();
  startLevel(0);
})();
