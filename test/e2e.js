'use strict';
// Plays through the whole test on a phone-sized screen with a faked clock.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (file.endsWith(path.sep)) file += 'index.html';
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    res.end(data);
  });
});

async function session(context, url, { choice, replay }) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.clock.install();
  await page.goto(url);
  assert.match(await page.innerText('#hint'), /tap to place notes/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/start.png` });

  await page.mouse.move(40, 500);
  await page.mouse.down();
  await page.mouse.move(350, 200, { steps: 20 });
  await page.mouse.up();
  assert.strictEqual(await page.$eval('#hint', (el) => el.style.opacity), '0', 'instruction fades after the first note');
  assert.ok(await page.evaluate(() => melody.filter((d) => d !== null).length) >= 10, 'drag paints notes');

  // Skip most of the three minutes, then watch the last few seconds pass.
  await page.evaluate(() => { played = 176000; });
  await page.clock.runFor(2000);
  assert.ok(await page.isHidden('#end'), 'buttons are not shown early');
  assert.strictEqual(await page.evaluate(() => level), 5, 'all layers unlocked');
  await page.clock.runFor(6000);
  await page.waitForSelector('#end', { state: 'visible' });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/end.png` });

  if (replay) await page.click('#replay');
  await page.clock.runFor(4000);
  await page.click(`#${choice}`);
  assert.strictEqual(await page.textContent('#word'), choice === 'keep' ? 'kept' : 'gone');
  assert.ok(!/\d|second|result/i.test(await page.innerText('#after')), 'player sees no measurements');
  assert.deepStrictEqual(errors, []);
  await page.close();
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const context = await browser.newContext(devices['Pixel 7']);
  try {
    await session(context, url, { choice: 'delete', replay: true });
    let page = await context.newPage();
    await page.goto(url);
    assert.ok(await page.isHidden('#kept'), 'deleted melody is gone');
    await page.close();

    await session(context, url, { choice: 'keep', replay: false });
    page = await context.newPage();
    await page.goto(url);
    assert.ok(await page.isVisible('#kept'), 'kept melody survives a reload');
    await page.goto(`${url}results/`);
    const data = await page.evaluate(() => JSON.parse(localStorage.getItem('half-a-song.results')));
    assert.deepStrictEqual(data.map((r) => [r.choice, r.replayed]), [['delete', true], ['keep', false]]);
    for (const r of data) assert.ok(r.ms >= 4000 && r.ms < 8000, `press time ${r.ms}`);
    assert.strictEqual(await page.locator('#rows tr').count(), 2);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/results.png` });
    console.log('all checks passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
