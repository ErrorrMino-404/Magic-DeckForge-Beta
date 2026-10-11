/*
 * Production phone-scanner smoke test.
 *
 * Usage:
 *   node pipeline/phone-smoke.cjs
 *   PLAYWRIGHT_MODULE=... BASE_URL=... CHROMIUM_EXECUTABLE=... node pipeline/phone-smoke.cjs
 *
 * The test uses a fresh Playwright context and a synthetic canvas camera. It
 * never opens the user's browser profile or the real browser database.
 */

const fs = require('node:fs');
const path = require('node:path');

// I percorsi di ripiego si ricavano dall'ambiente invece di essere scritti a
// mano: risolvono agli stessi file, e il sorgente non porta in giro il nome
// utente della macchina su cui e' stato scritto.
function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    'playwright',
    process.env.USERPROFILE && path.join(process.env.USERPROFILE,
      '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'node',
      'node_modules', 'playwright'),
  ].filter(Boolean);
  let last;
  for (const candidate of candidates) {
    try { return require(candidate); } catch (error) { last = error; }
  }
  throw last || new Error('Playwright is not available');
}

const { chromium } = loadPlaywright();
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4180';
const CHROMIUM_EXECUTABLE = process.env.CHROMIUM_EXECUTABLE
  || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium-1234',
    'chrome-win64', 'chrome.exe');
const timeout = Number(process.env.PHONE_SMOKE_TIMEOUT || 90_000);
const baseOrigin = new URL(BASE_URL).origin;

function ok(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForText(locator, re, ms = timeout) {
  await locator.waitFor({ state: 'visible', timeout: ms });
  await locator.page().waitForFunction(
    ({ selector, source }) => new RegExp(source).test(document.querySelector(selector)?.textContent || ''),
    { selector: await locator.evaluate(el => {
      if (el.id) return `#${CSS.escape(el.id)}`;
      if (el.className && typeof el.className === 'string') return `.${el.className.trim().split(/\s+/).join('.')}`;
      return el.tagName.toLowerCase();
    }), source: re.source },
    { timeout: ms },
  );
}

const fakeCameraInit = () => {
  window.__phoneSmokeCameraMode = 'deny';
  const media = navigator.mediaDevices || (navigator.mediaDevices = {});
  Object.defineProperty(media, 'getUserMedia', {
    configurable: true,
    writable: true,
    value: async () => {
      if (window.__phoneSmokeCameraMode === 'deny') {
        throw new DOMException('Permission denied by phone-smoke test', 'NotAllowedError');
      }

      const videoWidth = 375;
      const videoHeight = 500;
      const canvas = document.createElement('canvas');
      canvas.width = videoWidth;
      canvas.height = videoHeight;
      const ctx = canvas.getContext('2d');
      const stage = document.querySelector('.stage');
      const width = stage?.clientWidth || 351;
      const height = stage?.clientHeight || 468;

      // Keep this in lockstep with camera-geometry.ts. The stage uses
      // object-fit: cover, so sourceCardRect is the inverse crop rectangle.
      const ratio = 63 / 88;
      const cardH = Math.min(height * 0.78, width * 0.78 / ratio);
      const cardW = cardH * ratio;
      const cardX = (width - cardW) / 2;
      const cardY = (height - cardH) / 2;
      const scale = Math.max(width / videoWidth, height / videoHeight);
      const source = {
        x: (cardX + (videoWidth * scale - width) / 2) / scale,
        y: (cardY + (videoHeight * scale - height) / 2) / scale,
        w: cardW / scale,
        h: cardH / scale,
      };
      const title = { x: 0.055, y: 0.042, w: 0.78, h: 0.075 };
      const sx = source.x + source.w * title.x;
      const sy = source.y + source.h * title.y;
      const sw = source.w * title.w;
      const sh = source.h * title.h;

      ctx.fillStyle = '#141414';
      ctx.fillRect(0, 0, videoWidth, videoHeight);
      ctx.fillStyle = '#f4f0e5';
      ctx.fillRect(source.x, source.y, source.w, source.h);
      ctx.fillStyle = '#fffdf5';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = '#111111';
      ctx.font = 'bold 20px Arial';
      ctx.textBaseline = 'middle';
      ctx.fillText('Lightning Bolt', sx + 5, sy + sh / 2, sw - 10);

      const stream = canvas.captureStream(30);
      return stream;
    },
  });
};

async function main() {
  ok(fs.existsSync(CHROMIUM_EXECUTABLE), `Chromium executable not found: ${CHROMIUM_EXECUTABLE}`);
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROMIUM_EXECUTABLE,
  });
  const context = await browser.newContext({
    viewport: { width: 375, height: 500 },
    serviceWorkers: 'allow',
  });
  const evidence = {
    baseUrl: BASE_URL,
    viewport: { width: 375, height: 500 },
    serviceWorker: null,
    offlineReopen: null,
    cameraDenied: null,
    cameraRetry: null,
    ocr: null,
    externalRequests: [],
    localRequests: [],
  };

  await context.route('**/*', async route => {
    const url = route.request().url();
    const parsed = new URL(url);
    if (parsed.origin !== baseOrigin) {
      evidence.externalRequests.push({ url, resourceType: route.request().resourceType() });
      await route.abort();
      return;
    }
    evidence.localRequests.push(url);
    await route.continue();
  });

  const page = await context.newPage();

  try {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout });
    const offlineStatus = page.locator('.offline-status');
    await offlineStatus.waitFor({ state: 'visible', timeout });

    await page.waitForFunction(() => document.querySelector('.offline-status')?.textContent === 'Disponibile offline', null, { timeout });
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout });
    evidence.serviceWorker = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        controller: navigator.serviceWorker.controller?.scriptURL || null,
        scope: registration?.scope || null,
        active: registration?.active?.state || null,
        status: document.querySelector('.offline-status')?.textContent || '',
      };
    });
    ok(evidence.serviceWorker.controller, 'service worker controller was not established');
    ok(evidence.serviceWorker.active === 'activated', `service worker was not activated: ${evidence.serviceWorker.active}`);

    // Close the online page before touching the camera. This makes the next
    // page's OCR worker a first-ever worker in this isolated context while
    // the service worker and all precached OCR files are already available.
    await page.close();
    await context.setOffline(true);
    const cold = await context.newPage();
    await cold.addInitScript(fakeCameraInit);
    await cold.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout });
    await cold.waitForFunction(() => document.querySelector('.offline-status')?.textContent === 'Disponibile offline', null, { timeout });
    const coldStatus = await cold.locator('.offline-status').textContent();
    evidence.offlineReopen = { status: coldStatus, loaded: true, ocrWasCold: true };
    ok(coldStatus === 'Disponibile offline', `cold offline reopen status was ${coldStatus}`);

    const startButton = cold.getByRole('button', { name: 'Avvia fotocamera' });
    await startButton.click();
    const alert = cold.getByRole('alert');
    await alert.waitFor({ state: 'visible', timeout: 10_000 });
    evidence.cameraDenied = await alert.textContent();
    ok(/permission|NotAllowed|fotocamera|camera/i.test(evidence.cameraDenied || ''),
      `camera denial did not reach the error UI: ${evidence.cameraDenied}`);


    // Manual search also works while camera access is denied.
    await cold.getByRole('button', { name: 'Cerca per nome', exact: true }).click();
    await cold.getByRole('textbox').fill('Fulmine');
    await cold.getByRole('button', { name: 'Aggiungi alla collezione: Fulmine', exact: true }).click();
    await cold.getByRole('button', { name: 'Annulla aggiunta', exact: true }).click();
    await cold.getByRole('status').filter({ hasText: 'Aggiunta annullata' }).waitFor({ state: 'visible' });

    await cold.evaluate(() => { window.__phoneSmokeCameraMode = 'grant'; });
    await cold.getByRole('button', { name: 'Avvia fotocamera' }).click();
    await cold.locator('.guide').waitFor({ state: 'visible', timeout: 15_000 });
    evidence.cameraRetry = {
      guideVisible: true,
      secureContext: await cold.evaluate(() => window.isSecureContext),
      video: await cold.locator('video').evaluate(v => ({ width: v.videoWidth, height: v.videoHeight })),
    };
    ok(evidence.cameraRetry.secureContext, 'camera retry did not run in a secure context');
    ok(evidence.cameraRetry.video.width === 375 && evidence.cameraRetry.video.height === 500,
      `synthetic video dimensions were ${JSON.stringify(evidence.cameraRetry.video)}`);

    await cold.getByRole('button', { name: 'Scansione automatica attiva', exact: true }).click();
    await cold.getByRole('button', { name: 'Scansiona la carta', exact: true }).click();
    await cold.locator('.raw').waitFor({ state: 'visible', timeout });
    const raw = await cold.locator('.raw').textContent();
    await cold.getByRole('button', { name: /Lightning Bolt/ }).first().waitFor({ state: 'visible', timeout });
    evidence.ocr = {
      raw,
      hit: await cold.locator('.hits .nm').first().textContent(),
      localOcrRequests: evidence.localRequests.filter(u => /\/tesseract\//.test(u)),
    };
    ok(/lightning/i.test(raw || ''), `OCR raw text did not contain Lightning: ${raw}`);
    ok((evidence.ocr.hit || '').trim() === 'Lightning Bolt', `matcher hit was ${evidence.ocr.hit}`);
    ok(evidence.ocr.localOcrRequests.some(u => /worker\.min\.js/.test(u)), 'local OCR worker was not requested');
    ok(evidence.ocr.localOcrRequests.some(u => /eng\.traineddata\.gz/.test(u)), 'local English traineddata was not requested');

    await cold.getByRole('button', { name: /Lightning Bolt/ }).first().click();
    await cold.getByRole('status').filter({ hasText: /Fulmine|Lightning Bolt/ }).waitFor({ state: 'visible', timeout: 10_000 });
    const screenshotPath = process.env.PHONE_SMOKE_SCREENSHOT ||
      require('node:path').join(require('node:os').tmpdir(), 'mtg-deckforge-phone-smoke.png');
    await cold.screenshot({ path: screenshotPath, fullPage: true });
    evidence.offlineReopen.screenshot = screenshotPath;
    await cold.close();


    // A second cold page proves that a confirmed scan survived in IndexedDB.
    const collection = await context.newPage();
    await collection.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout });
    await collection.getByRole('button', { name: 'Collezione', exact: true }).click();
    // La collezione si apre a griglia: le quantita' si leggono dalla lista.
    await collection.getByRole('button', { name: 'Lista con quantità', exact: true }).click();
    const savedRow = collection.locator('.cards li').filter({ hasText: 'Lightning Bolt' });
    await savedRow.waitFor({ state: 'visible', timeout });
    ok(await savedRow.locator('.qty b').textContent() === '1', 'scanned card did not persist');
    await collection.locator('.backup-panel summary').click();
    const downloadPromise = collection.waitForEvent('download');
    await collection.getByRole('button', { name: 'Esporta backup JSON' }).click();
    const download = await downloadPromise;
    const backup = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    ok(backup.version === 2 && backup.owned.length === 1 && Array.isArray(backup.decks), 'export lost collection or decks');
    await collection.getByRole('button', { name: 'Aumenta Lightning Bolt' }).click();
    await collection.waitForFunction(() => document.querySelector('.qty b')?.textContent === '2');
    await collection.locator('#collection-backup-file').setInputFiles({
      name: 'restore.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
    });
    await collection.getByRole('status').filter({ hasText: /importati/ }).waitFor({ state: 'visible', timeout });
    ok(await savedRow.locator('.qty b').textContent() === '1', 'backup did not restore quantity');
    await collection.locator('#collection-backup-file').setInputFiles({
      name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{broken'),
    });
    await collection.getByRole('alert').filter({ hasText: /JSON/ }).waitFor({ state: 'visible', timeout });
    ok(await savedRow.locator('.qty b').textContent() === '1', 'invalid backup mutated collection');
    evidence.collection = { persistedOffline: true, exportRestore: true, invalidImportPreservesData: true };

    // Import a saved deck fixture to exercise actions without altering user data.
    const cards = JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(require('node:path').join(__dirname, '../app/public/data/cards.json.gz'))));
    const commander = cards.cards.find(c => c.t.startsWith('Legendary Creature') && (c.l & 1));
    ok(commander, 'fixture commander missing');
    backup.decks = [{ id: 'ui-fixture', name: 'Mazzo di prova', format: 'commander',
      commander: commander.o, spells: [backup.owned[0].o], lands: [],
      basics: [{ name: 'Mountain', color: 'R', count: 98 }], createdAt: 1, updatedAt: 1 }];
    await collection.locator('#collection-backup-file').setInputFiles({
      name: 'decks.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
    });
    await collection.getByRole('status').filter({ hasText: /1 mazzi importati/ }).waitFor({ state: 'visible', timeout });
    await collection.getByRole('button', { name: 'Mazzi', exact: true }).click();
    await collection.locator('.deck-start').waitFor({ state: 'visible' });
    await collection.locator('.deck-menu summary').click();
    await collection.getByRole('button', { name: 'Rinomina', exact: true }).click();
    await collection.getByRole('textbox', { name: 'Nome del mazzo' }).fill('Mazzo rinominato');
    await collection.getByRole('button', { name: 'Salva nome' }).click();
    await collection.getByRole('dialog').waitFor({ state: 'hidden' });
    await collection.locator('.saved .open').filter({ hasText: 'Mazzo rinominato' }).click();
    await collection.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async text => { window.__copiedList = text; } } }));
    await collection.getByRole('button', { name: 'Copia lista' }).click();
    await collection.getByRole('status').filter({ hasText: 'Lista copiata' }).waitFor({ state: 'visible' });
    ok(await collection.evaluate(() => window.__copiedList.split('\n').length === 3), 'clipboard list incomplete');
    await collection.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } } }));
    await collection.getByRole('button', { name: 'Copia lista' }).click();
    await collection.getByRole('alert').filter({ hasText: 'Copia non riuscita' }).waitFor({ state: 'visible' });
    await collection.getByRole('button', { name: 'Salva mazzo', exact: true }).click();
    await collection.getByRole('textbox', { name: 'Nome del mazzo' }).fill('Secondo mazzo');
    await collection.getByRole('dialog').getByRole('button', { name: 'Salva mazzo', exact: true }).click();
    await collection.getByRole('status').filter({ hasText: 'Mazzo salvato' }).waitFor({ state: 'visible' });
    await collection.getByRole('button', { name: 'indietro', exact: true }).click();
    ok(await collection.locator('.saved').count() === 2, 'save did not create deck');
    const second = collection.locator('.saved').filter({ hasText: 'Secondo mazzo' });
    await second.locator('summary').click();
    await second.getByRole('button', { name: 'Elimina', exact: true }).click();
    await collection.getByRole('dialog').getByRole('button', { name: 'Annulla', exact: true }).click();
    ok(await collection.locator('.saved').count() === 2, 'cancel deleted deck');
    await second.locator('summary').click();
    await second.getByRole('button', { name: 'Elimina', exact: true }).click();
    await collection.screenshot({ path: require('node:path').join(require('node:os').tmpdir(), 'deckforge-ui-dialog.png') });
    await collection.getByRole('dialog').getByRole('button', { name: 'Elimina mazzo', exact: true }).click();
    await collection.getByRole('dialog').waitFor({ state: 'hidden' });
    ok(await collection.locator('.saved').count() === 1, 'confirmed deletion failed');
    ok(await collection.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
    await collection.screenshot({ path: require('node:path').join(require('node:os').tmpdir(), 'deckforge-ui-decks.png') });
    evidence.ui = { manualWithoutCamera: true, undoAddition: true, renameSaveDelete: true, clipboardSuccessAndFailure: true };

    await collection.close();

    const forbiddenExternal = evidence.externalRequests.filter(({ url }) => !/https?:\/\/(?:cards\.)?scryfall\.io\//i.test(url));
    ok(forbiddenExternal.length === 0,
      `unexpected external/CDN requests: ${JSON.stringify(forbiddenExternal)}`);

    console.log(JSON.stringify({ ok: true, ...evidence }, null, 2));
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch(error => {
  console.error(JSON.stringify({ ok: false, error: error?.stack || String(error) }, null, 2));
  process.exitCode = 1;
});
