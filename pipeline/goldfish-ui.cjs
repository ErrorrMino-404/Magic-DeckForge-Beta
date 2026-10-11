/*
 * Controllo che il pannello "Il mazzo parte?" si disegni davvero nel browser.
 *
 * Uso: node pipeline/goldfish-ui.cjs
 *      BASE_URL=... PLAYWRIGHT_MODULE=... CHROMIUM_EXECUTABLE=... node pipeline/goldfish-ui.cjs
 *
 * Serve perche' il typecheck e i test del motore non vedono la resa: un
 * pannello che divide per zero, o che stampa "NaN%" su un mazzo storto, passa
 * tutte le prove che abbiamo e si rompe solo sotto gli occhi di chi lo usa.
 *
 * Il mazzo di prova e' volutamente assurdo -- una magia sola e novantotto
 * Montagne -- e spreme il referto in un modo preciso: la base di terre e'
 * *perfetta* per un comandante monorosso, quindi il comandante deve scendere
 * puntuale, ma in mano non c'e' nulla da lanciare, quindi i turni fermi devono
 * finire tutti sul costo e nessuno sul colore. Se le due voci fossero
 * scambiate, questo mazzo lo direbbe.
 *
 * Usa un contesto Playwright pulito: non tocca il profilo ne' il database di
 * chi lo lancia.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'playwright'];
  try {
    candidates.push(path.join(
      execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
  } catch { /* npm -g non disponibile: restano gli altri candidati */ }
  let last;
  for (const candidate of candidates.filter(Boolean)) {
    try { return require(candidate); } catch (error) { last = error; }
  }
  throw last || new Error('Playwright non disponibile');
}

const { chromium } = loadPlaywright();
const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173/Magic-DeckForge-Beta/';
const EXECUTABLE = process.env.CHROMIUM_EXECUTABLE
  || path.join(process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers', 'chromium');
const timeout = Number(process.env.GOLDFISH_UI_TIMEOUT || 120_000);

let failures = 0;
const ok = (name, cond, detail) => {
  if (cond) { console.log(`  OK   ${name}`); return; }
  failures++;
  console.log(`  FAIL ${name}${detail ? ' -- ' + detail : ''}`);
};

(async () => {
  const cardsPath = path.join(__dirname, '../app/public/data/cards.json.gz');
  const { cards } = JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(cardsPath)));
  const commander = cards.find((c) => c.n === 'Krenko, Mob Boss')
    || cards.find((c) => c.t.startsWith('Legendary Creature') && (c.l & 1));
  const spell = cards.find((c) => c.n === 'Lightning Bolt');
  if (!commander || !spell) throw new Error('carte di prova assenti dall indice');

  const backup = {
    version: 2,
    exportedAt: Date.now(),
    owned: [
      { o: commander.o, qty: 1, foil: 0, addedAt: 1 },
      { o: spell.o, qty: 1, foil: 0, addedAt: 1 },
    ],
    decks: [{
      id: 'goldfish-fixture', name: 'Mazzo di prova', format: 'commander',
      commander: commander.o, spells: [spell.o], lands: [],
      basics: [{ name: 'Mountain', color: 'R', count: 98 }],
      createdAt: 1, updatedAt: 1,
    }],
  };

  const browser = await chromium.launch({ executablePath: EXECUTABLE });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  try {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout });
    await page.getByRole('button', { name: 'Collezione', exact: true }).click({ timeout });

    await page.locator('.backup-panel summary').click({ timeout });
    await page.locator('#collection-backup-file').setInputFiles({
      name: 'fixture.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    });
    await page.getByRole('status').filter({ hasText: /importat/ }).waitFor({ state: 'visible', timeout });

    await page.getByRole('button', { name: 'Mazzi', exact: true }).click({ timeout });
    await page.locator('.saved .open').filter({ hasText: 'Mazzo di prova' }).click({ timeout });
    await page.locator('.deck-analysis > summary').click({ timeout });

    const panel = page.locator('.block').filter({ hasText: 'Il mazzo parte?' });
    await panel.waitFor({ state: 'visible', timeout });
    ok('il pannello compare nella scheda del mazzo', true);

    const verdict = (await panel.locator('.verdict > b').textContent()).trim();
    const BANDS = ['scende puntuale', 'scende quasi sempre', 'tarda spesso', 'resta in zona di comando'];
    ok('il verdetto e una delle fasce previste', BANDS.includes(verdict), verdict);

    const body = await panel.textContent();
    ok('nessun NaN o undefined nel referto',
      !/NaN|undefined|Infinity/.test(body),
      (body.match(/NaN|undefined|Infinity/g) || []).join(', '));
    ok('la ripartizione dei turni fermi e scritta', /turni senza una magia/.test(body));
    ok('le barre per turno ci sono',
      await panel.locator('.turnbars').count() === 2,
      `trovate ${await panel.locator('.turnbars').count()}`);

    const legend = panel.locator('details.scorehelp');
    ok('la legenda esiste ed e chiusa', await legend.count() === 1
      && !(await legend.evaluate((el) => el.open)));
    await legend.locator('summary').click();
    const legendText = await legend.textContent();
    ok('la legenda spiega tutte e quattro le fasce',
      BANDS.every((b) => legendText.includes(b)));
    ok('la legenda dichiara i limiti della simulazione',
      /Nessun avversario/.test(legendText));

    // Novantotto Montagne sotto un comandante {2}{R}{R}: il mana e' ineccepibile
    // e il verdetto deve dirlo.
    ok('con una base perfetta il comandante scende puntuale',
      verdict === 'scende puntuale', verdict);

    // Ma in mano non c'e' niente da lanciare: i turni fermi sono tutti colpa
    // delle carte, non del colore. E' la prova che le due voci non sono
    // scambiate, che a occhio sarebbe invisibile.
    const split = body.match(/(\d+(?:[.,]\d+)?)%\s*il mana bastava[\s\S]*?(\d+(?:[.,]\d+)?)%\s*costava/);
    ok('la ripartizione e leggibile', split !== null, body.slice(0, 160));
    if (split) {
      const [, byColor, byCost] = split.map((v) => String(v).replace(',', '.'));
      ok('con la mano vuota di magie la colpa e del costo, non del colore',
        Number(byCost) > 90 && Number(byColor) < 10,
        `colore ${byColor}% / costo ${byCost}%`);
    }

    ok('niente scorrimento orizzontale',
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    ok('nessun errore JavaScript in pagina', errors.length === 0, errors.join(' | '));

    const shot = path.join(os.tmpdir(), 'deckforge-goldfish.png');
    await panel.screenshot({ path: shot });
    console.log(`\n  verdetto: "${verdict}"`);
    console.log(`  schermata: ${shot}`);
  } finally {
    await context.close();
    await browser.close();
  }

  console.log('\n' + '='.repeat(70));
  console.log(failures ? `FALLITI: ${failures}` : 'tutti i controlli passati');
  if (failures) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
