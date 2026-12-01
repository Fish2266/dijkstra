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
  await walk('A');
  check((await p.textContent('#chat')).includes('Plan first'), 'L3 blocks walking before planning');
  await p.click('#btnScout');
  await light('S'); await light('C');
  check((await p.textContent('#chat')).includes('Not yet'), 'L3 explains a wrong torch');
  for (const id of ['B', 'A', 'C', 'E']) await light(id);
  await shot('06-l3-scouting');
  await light('H');
  await p.waitForTimeout(300);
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
  await walk('C'); await walk('D');
  check((await p.textContent('#chat')).includes('poured lava'), 'L4 zombie sabotages after 2 moves');
  await shot('10-l4-sabotage');

  await start(4);
  await shot('11-l5-start');
  await p.click('#btnScout');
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

  // Hard levels: playing the best strategy must earn 3 stars.
  const walkAll = async ids => { for (const id of ids) await walk(id); await p.waitForTimeout(800); };
  const idx = id => p.evaluate(i => LEVELS.findIndex(l => l.id === i), id);

  await start(await idx('labyrinth'));
  await shot('17-labyrinth');
  await walkAll(await p.evaluate(() => Graph.bestRoute(LEVELS.find(l => l.id === 'labyrinth'), 'S', 'H').route.slice(1)));
  check(await stars() === 3, 'Labyrinth: best route earns 3 stars');
  await p.click('#modalActions button');

  await start(await idx('deep-mine'));
  await p.click('#btnScout');
  const order = await p.evaluate(() => {
    const L = LEVELS.find(l => l.id === 'deep-mine'), s = Graph.dijkstraStart(L, L.start), out = [];
    while (!s.done.includes(L.home)) { const u = Graph.frontier(L, s)[0]; Graph.dijkstraLight(L, s, u); out.push(u); }
    return out;
  });
  for (const id of order) await light(id);
  await p.waitForTimeout(300);
  await shot('18-deep-mine-planned');
  await walkAll(await p.evaluate(() => Graph.bestRoute(LEVELS.find(l => l.id === 'deep-mine'), 'S', 'H').route.slice(1)));
  check(await stars() === 3, `Deep Mine: hand-planned route earns 3 stars (lit ${order.length} torches)`);
  await p.click('#modalActions button');

  await start(await idx('blood-moon'));
  // The zombie's sabotage is deterministic, so the re-planning route can be worked out ahead of time.
  const smartRoute = await p.evaluate(() => {
    const lv = JSON.parse(JSON.stringify(LEVELS.find(l => l.id === 'blood-moon')));
    let pos = lv.start, zombie = null, moves = 0; const out = [];
    while (pos !== lv.home) {
      const next = Graph.stepOptions(lv, pos, zombie).steps[0];
      zombie = pos; pos = next.to; moves++; out.push(pos);
      if (pos !== lv.home && moves % lv.sabotageEvery === 0) { const e = Graph.pickSabotage(lv, pos); if (e) e.items.push('lava'); }
    }
    return out;
  });
  for (const id of smartRoute.slice(0, 2)) await walk(id);
  await shot('19-blood-moon');
  await walkAll(smartRoute.slice(2));
  check(await stars() === 3, `Blood Moon: re-planning every step earns 3 stars (${smartRoute.length} moves)`);
  await p.click('#modalActions button');

  await start(await idx('nether-rails'));
  await shot('20-nether-rails');
  await walkAll(await p.evaluate(() => Graph.bestRoute(LEVELS.find(l => l.id === 'nether-rails'), 'S', 'H').route.slice(1)));
  check(await stars() === 3, 'Nether Rails: true best route earns 3 stars');
  await p.click('#modalActions button');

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

  await p.click('#btnWatch');
  await p.waitForTimeout(7500);
  check((await p.textContent('#stats')).includes('Max 2 stars'), 'Watching Dijkstra caps stars at 2');

  for (const [w, h, n] of [[1024, 768, '15-tablet'], [400, 860, '16-phone']]) {
    await p.setViewportSize({ width: w, height: h });
    await p.waitForTimeout(300);
    await p.screenshot({ path: OUT + n + '.png', fullPage: true });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: no sideways page scroll`);
  }
  check(errs.length === 0, 'No console errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
