// Isolated browser data only; run against the Vite development server.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const runtime = path.join(process.env.USERPROFILE, '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(runtime, 'playwright'));
(async () => {
  console.log('Launching browser');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1234/chrome-win64/chrome.exe'), headless: true });
  try {
    console.log('Browser ready');
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.BASE_URL || 'http://127.0.0.1:5181');
    console.log('Page loaded');
    // Development StrictMode can race the initial default-profile insert.
    await page.locator('.tabs, .err').first().waitFor({ timeout: 90000 });
    if (await page.locator('.err').count()) await page.reload();
    await page.getByRole('button', { name: 'Collezione', exact: true }).waitFor({ timeout: 90000 });
    console.log('Catalog ready');
    await page.evaluate(async () => {
      const { db, CARDS } = await import('/src/db.ts');
      const names = ['Atraxa, Praetors\' Voice', 'Lightning Bolt', 'Sol Ring', 'Birds of Paradise', 'Swords to Plowshares', 'Counterspell'];
      const cards = names.map(name => CARDS.find(c => c.n === name));
      if (cards.some(c => !c)) throw new Error('Demo card missing');
      await db.owned.bulkPut(cards.map((c, i) => ({ profileId: 'default', o: c.o, qty: i === 0 ? 1 : 4, foil: 0, addedAt: Date.now() - i * 1000 })));
    });
    await page.getByRole('button', { name: 'Collezione', exact: true }).click();
    // La vista predefinita e' la griglia di immagini: ogni carta apre la scheda.
    await page.locator('.card-grid li').first().waitFor();
    assert.equal(await page.locator('.card-grid li').count(), 6);
    await page.getByRole('button', { name: 'Colore: Rosso' }).click();
    assert.equal(await page.locator('.card-grid li').count(), 1);
    await page.getByRole('button', { name: 'Colore: Rosso' }).click();
    // Le quantita' si modificano dalla lista.
    await page.getByRole('button', { name: 'Lista con quantità' }).click();
    await page.locator('.cards li').first().waitFor();
    console.log('Collection ready');
    const first = page.locator('.cards li').first();
    await first.getByRole('button', { name: /^Aumenta/ }).click();
    await page.waitForFunction(() => document.querySelector('.cards .qty b')?.textContent === '2copie');
    await first.getByRole('button', { name: /^Diminuisci/ }).click();
    await page.waitForFunction(() => document.querySelector('.cards .qty b')?.textContent === '1copia');
    await first.getByRole('button', { name: /^Diminuisci/ }).click();
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.cards li').length === 6);
    await first.locator('.collection-art').click();
    await page.locator('.cardsheet').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.cardsheet').waitFor({ state: 'hidden' });
    await page.getByRole('searchbox').fill('Lightning');
    assert.equal(await page.locator('.cards li').count(), 1);
    await page.getByRole('searchbox').fill('');
    const out = path.resolve('design/qa-collection');
    console.log('Interactions passed');
    fs.mkdirSync(out, { recursive: true });
    for (const [name, width, height] of [['desktop', 1280, 1000], ['mobile', 390, 844], ['small-mobile', 320, 780]]) {
      await page.setViewportSize({ width, height });
      await page.locator('main').evaluate(el => { el.scrollTop = 0; });
      await page.waitForFunction(() => Array.from(document.querySelectorAll('.collection-art img')).filter(img => img.getBoundingClientRect().top < innerHeight).every(img => img.complete && img.naturalWidth > 0), undefined, { timeout: 60000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const layout = await first.evaluate(el => {
        const art = el.querySelector('img').getBoundingClientRect();
        const details = el.querySelector('.collection-details').getBoundingClientRect();
        const qty = el.querySelector('.qty').getBoundingClientRect();
        return { art: art.width, noOverlap: details.bottom <= qty.top, fits: el.scrollWidth <= el.clientWidth };
      });
      assert.ok(layout.art >= 88 && layout.noOverlap && layout.fits, JSON.stringify(layout));
      await page.screenshot({ path: path.join(out, name + '.png') });
    }
    assert.deepEqual(errors, []);
    console.log('PASS: quantity, removal/undo, detail sheet, search, loaded artwork, responsive layout at 1280/390/320px, no browser errors.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
