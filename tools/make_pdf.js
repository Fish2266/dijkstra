// Builds villager-escape-printable.pdf from print.html: two pages per level (board, then Dijkstra's notebook),
// then one page of instructions.
// Each board is rendered to a ~290 dpi image first, so the pixel-art textures stay crisp in any PDF viewer
// (viewers smooth small images when they scale them up).
//
// With the site served on port 8765 (python3 -m http.server 8765):
//   node tools/make_pdf.js [out.pdf]
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.resolve(process.argv[2] || 'villager-escape-printable.pdf');
const URL = 'http://localhost:8765/print.html';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1056, height: 816 }, deviceScaleFactor: 3 }); // one page wide, so the PDF isn't shrunk to fit
  page.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') { console.error(m.text()); process.exitCode = 1; } });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.body.dataset.fitted === 'yes');
  // Nothing may overlap the answer key, spill off its sheet, or run past the right margin
  // (anything past the right edge makes Chrome shrink every page of the PDF to fit it).
  const spills = await page.evaluate(() => [...document.querySelectorAll('.sheet')].flatMap((sh, i) => {
    const bad = [], box = sh.getBoundingClientRect();
    const ans = sh.querySelector('.answers');
    for (const el of sh.querySelectorAll(':scope > *, .notebook, .howto-cols > div')) {
      const r = el.getBoundingClientRect();
      if (el.scrollHeight > el.clientHeight + 1 && el.parentElement.classList.contains('howto-cols')) bad.push(`page ${i + 1}: a column overflows`);
      if (r.right > box.right - 20 || r.bottom > box.bottom - 20) bad.push(`page ${i + 1}: ${el.className || el.tagName} runs past the margin`);
      if (ans && el !== ans && !el.contains(ans) && r.bottom > ans.getBoundingClientRect().top + 1) bad.push(`page ${i + 1}: ${el.className || el.tagName} runs into the answer key`);
    }
    for (const h of sh.querySelectorAll('h1')) if (h.scrollWidth > h.clientWidth + 1 || h.scrollHeight > h.clientHeight + 1) bad.push(`page ${i + 1}: title too long`);
    for (const h of sh.querySelectorAll('.hero-title')) if (h.scrollHeight > h.clientHeight + 1) bad.push(`page ${i + 1}: title block too tall`);
    return bad;
  }));
  if (spills.length) { console.error(spills.join('\n')); process.exitCode = 1; }
  const boards = await page.$$('svg.board');
  for (const [i, svg] of boards.entries()) {
    const jpg = await svg.screenshot({ type: 'jpeg', quality: 78 });
    await svg.evaluate((el, src) => {
      const img = new Image();
      img.className = 'board-img';
      img.alt = el.getAttribute('aria-label');
      img.style.cssText = el.getAttribute('style');
      img.src = src;
      el.replaceWith(img);
    }, 'data:image/jpeg;base64,' + jpg.toString('base64'));
    process.stdout.write(`\rboards ${i + 1}/${boards.length}`);
  }
  await page.evaluate(() => Promise.all([...document.images].map(im => im.decode().catch(() => {}))));
  await page.pdf({ path: OUT, width: '11in', height: '8.5in', printBackground: true, preferCSSPageSize: true });
  await browser.close();
  console.log(`\nwrote ${OUT}`);
})();
