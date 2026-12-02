// Headless playtest: plays every level, captures screenshots, reports console errors.
// Usage: python3 -m http.server 8765   (in the project root, separate terminal)
//        node tools/playtest.js [screenshot-folder]
const { chromium } = require('playwright');
const fs = require('fs');

const OUT = (process.argv[2] || 'playtest-shots') + '/';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const p = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = [];
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('pageerror', e => errs.push(String(e)));
  await p.goto('http://localhost:8765/');
  await p.waitForTimeout(700);

  const shot = n => p.screenshot({ path: OUT + n + '.png' });
  const start = async i => { await p.click(`.level-tab[data-level="${i}"]`); await p.click('#modalActions .primary'); };
  const walk = async id => { await p.click(`.node-hit[data-id="${id}"]`, { force: true }); await p.waitForTimeout(1350); };
  const light = async id => { await p.click(`.node-hit[data-id="${id}"]`, { force: true }); await p.waitForTimeout(120); };
  const modal = async () => (await p.textContent('#modalBody')).replace(/\s+/g, ' ').trim();
  const stars = async () => (await p.$$('.big-stars img.pop')).length;
  let failed = 0;
  const check = (cond, msg) => { if (!cond) failed++; console.log((cond ? 'PASS ' : 'FAIL ') + msg); };

  check(await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px "Pack Font"') && [...document.fonts].some(f => f.family.includes('Pack Font') && f.status === 'loaded'); }),
    'The pack font loads');
  await shot('01-intro');
  await p.click('#modalActions .primary');
  await shot('02-l1-start');
  for (const id of ['A', 'C', 'H']) await walk(id);
  await p.waitForTimeout(1500);
  check(await stars() === 3, 'L1 optimal route earns 3 stars');
  await shot('03-l1-win');
  await p.click('#modalActions button');
  await shot('04-l1-routes');

  await start(1);
  await shot('05-l2-start');
  for (const id of ['A', 'C', 'E', 'H']) await walk(id);
  await p.waitForTimeout(800);
  check(await stars() === 1, 'L2 greedy route earns 1 star');
  await p.click('#modalActions button');

  await start(2);
  check(await p.getAttribute('#tabPlan', 'aria-selected') === 'true', 'L3 opens in the Plan tab');
  await p.click('#tabWalk');
  check(await p.getAttribute('#tabWalk', 'aria-selected') === 'true' && await p.$$eval('#board .node-hit[aria-label*="you can walk here"]', n => n.length) > 0, 'L3 lets you walk before planning');
  await p.click('#tabPlan');
  check((await p.textContent('#planStep')).includes('Village Square'), 'Plan card names the spot to light first');
  await light('S'); await light('C');
  check((await p.textContent('#chat')).includes('Not yet'), 'L3 explains a wrong torch');
  for (const id of ['B', 'A', 'C', 'E']) await light(id);
  await shot('06-l3-scouting');
  await light('H');
  await p.waitForTimeout(300);
  check(await p.getAttribute('#tabWalk', 'aria-selected') === 'true', 'Lighting the house switches to the Walk tab');
  check(await p.$$eval('.torch-glow', els => els.length) >= 6, 'Lit torches glow');
  await shot('07-l3-planned');
  for (const id of ['A', 'C', 'E', 'H']) await walk(id);
  await p.waitForTimeout(800);
  check(await stars() === 3, 'L3 planned route earns 3 stars');
  await p.click('#modalActions button');

  await start(3);
  await shot('08-l4-start');
  await walk('A'); await walk('S');
  check((await modal()).includes('zombie got you'), 'L4 walking back into the zombie ends the run');
  await shot('09-l4-caught');
  await p.click('#modalActions .primary');
  await p.click('#tabPlan');
  await p.click('#btnAutoStep');
  check((await p.textContent('#stats')).includes('Max 2 stars'), 'Lighting a torch for you limits stars to 2');
  await p.click('#btnAutoFinish');
  await p.waitForTimeout(9000);
  await walk('C'); await walk('D');
  check((await p.textContent('#chat')).includes('poured lava'), 'L4 zombie sabotages after 2 moves');
  check(await p.isVisible('#btnReplan') && (await p.textContent('#walkStatus')).includes('out of date'), 'A map change marks the plan out of date and offers a re-plan');
  await p.click('#btnReplan');
  check(await p.getAttribute('#tabPlan', 'aria-selected') === 'true' && (await p.textContent('#planCount')).includes('0 torches'), 'Re-plan starts a fresh plan from where you stand');
  await shot('10-l4-sabotage');

  await start(4);
  await shot('11-l5-start');
  await p.click('#tabPlan');
  for (const id of ['S', 'A', 'B']) await light(id);
  await p.waitForTimeout(500);
  check((await modal()).includes('Dijkstra just broke'), 'L5 explains the negative-edge failure');
  await shot('12-l5-broke');
  await p.click('#modalActions .primary');
  for (const id of ['C', 'H']) await light(id);
  await shot('13-l5-dijkstra-answer');
  for (const id of ['B', 'A', 'C', 'H']) await walk(id);
  await p.waitForTimeout(800);
  check((await modal()).includes('Dijkstra said the best route cost 7') && await stars() === 3,
    'L5 true best route beats Dijkstra and earns 3 stars');
  await shot('14-l5-win');
  await p.click('#modalActions button');

  // Levels 6 and up: playing the best strategy must earn 3 stars. Plans by hand where the level requires it,
  // re-plans every step on zombie levels (the zombie's sabotage is deterministic, so the route can be worked
  // out ahead), and takes the true best route on rail levels.
  const walkAll = async ids => { for (const id of ids) await walk(id); await p.waitForTimeout(800); };
  const closeModalIfOpen = async () => { if (await p.isVisible('#modal')) await p.click('#modalActions .primary'); };
  const hardIds = await p.evaluate(() => LEVELS.slice(5).map(l => l.id));
  for (const id of hardIds) {
    const i = await p.evaluate(x => LEVELS.findIndex(l => l.id === x), id);
    await start(i);
    await shot(`level-${String(i + 1).padStart(2, '0')}-${id}`);
    const plan = await p.evaluate(x => {
      const L0 = LEVELS.find(l => l.id === x);
      const order = [];
      if (L0.scoutRequired) {
        const s = Graph.dijkstraStart(L0, L0.start);
        while (!s.done.includes(L0.home)) { const u = Graph.frontier(L0, s)[0]; Graph.dijkstraLight(L0, s, u); order.push(u); }
      }
      if (!L0.sabotageEvery) return { order, route: Graph.bestRoute(L0, L0.start, L0.home).route.slice(1) };
      const lv = JSON.parse(JSON.stringify(L0));
      let pos = lv.start, zombie = null, moves = 0; const route = [];
      while (pos !== lv.home && moves < 40) {
        const next = Graph.stepOptions(lv, pos, zombie).steps[0];
        zombie = pos; pos = next.to; moves++; route.push(pos);
        if (pos !== lv.home && moves % lv.sabotageEvery === 0) { const e = Graph.pickSabotage(lv, pos); if (e) e.items.push('lava'); }
      }
      return { order, route };
    }, id);
    if (plan.order.length) {
      for (const u of plan.order) { await light(u); await p.waitForTimeout(350); await closeModalIfOpen(); }
      await p.waitForTimeout(300);
    }
    await walkAll(plan.route);
    const got = await stars();
    check(got === 3, `${id}: best play earns 3 stars (${plan.order.length ? 'planned ' + plan.order.length + ' torches, ' : ''}${plan.route.length} moves, got ${got})`);
    if (await p.isVisible('#modal')) await p.click('#modalActions button');
  }

  // The zombie climbs out of the ground on the first move, then shambles after the villager.
  await start(0);
  await p.click('.node-hit[data-id="A"]', { force: true });
  await p.waitForTimeout(450);
  check(await p.$('clipPath#zombieRise') !== null, 'Zombie climbs out of the ground on the first move');
  await p.waitForTimeout(900);
  const zx = async () => Number(await p.getAttribute('#zomb', 'x'));
  const before = await zx();
  await p.click('.node-hit[data-id="C"]', { force: true });
  await p.waitForTimeout(650);
  const mid = await zx();
  await p.waitForTimeout(800);
  const after = await zx();
  check(mid > before && after > mid, `Zombie walks after the villager (x ${before} -> ${mid.toFixed(0)} -> ${after})`);

  // Restarting mid-walk must not let the old walk change the new run.
  await start(0);
  await p.click('.node-hit[data-id="A"]', { force: true });
  await p.waitForTimeout(200);
  await p.click('#btnRestart');
  await p.waitForTimeout(1200);
  check((await p.textContent('#stats')).includes('Moves: 0'), 'Restart mid-walk leaves a clean level');

  await p.click('#tabPlan');
  await p.click('#btnAutoFinish');
  await p.waitForTimeout(6500);
  check((await p.textContent('#stats')).includes('Max 2 stars'), 'Finishing the plan for you caps stars at 2');
  check(await p.getAttribute('#tabWalk', 'aria-selected') === 'true', 'Finished plan hands over to the Walk tab');

  for (const [w, h, n] of [[1024, 768, '15-tablet'], [400, 860, '16-phone']]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(300);
    // Compact layout (960px and below): explanation right under the hearts. Wider: under the map.
    const underHearts = await p.evaluate(() => document.querySelector('.hud').nextElementSibling.id === 'chat');
    check(underHearts === (w <= 960), `${n}: explanation sits ${w <= 960 ? 'right under the hearts' : 'under the map'}`);
    await p.screenshot({ path: OUT + n + '.png', fullPage: true });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: no sideways page scroll`);
  }
  const distinct = [...new Set(errs)];
  await p.setViewportSize({ width: 1400, height: 900 });
  await p.waitForTimeout(300);
  check(await p.evaluate(() => document.getElementById('chat').parentElement.classList.contains('board-col')), 'Wide screen: explanation stays under the map');
  check(errs.length === 0, 'No console errors' + (errs.length ? ` (${errs.length}): ` + distinct.slice(0, 5).join(' | ') : ''));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
