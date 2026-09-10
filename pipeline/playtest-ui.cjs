/*
 * Controllo che il pannello "Prova il mazzo" si giochi davvero nel browser.
 *
 * Uso: node pipeline/playtest-ui.cjs
 *      BASE_URL=... PLAYWRIGHT_MODULE=... CHROMIUM_EXECUTABLE=... node pipeline/playtest-ui.cjs
 *
 * Il motore della prova a mano ha la sua suite (`pipeline/playtest.test.ts`) e
 * copre le regole. Quello che nessun test del motore vede e' la sequenza di
 * gesti: pesca, tieni, posa, lancia, passa. Un pulsante disabilitato quando non
 * dovrebbe, un contatore che non si aggiorna, una mano che non si ridisegna --
 * passano tutte le prove che abbiamo e si rompono solo sotto le dita.
 *
 * Il mazzo di prova e' lo stesso del controllo del goldfish: una magia e
 * novantotto Montagne sotto un comandante monorosso. Serve perche' rende la
 * partita prevedibile -- quasi ogni carta pescata e' una terra, quindi la posa
 * al primo turno e il mana che ne segue si possono affermare senza sperare
 * nella pescata giusta.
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
const timeout = Number(process.env.PLAYTEST_UI_TIMEOUT || 120_000);

let failures = 0;
const ok = (name, cond, detail) => {
  if (cond) { console.log(`  OK   ${name}`); return; }
  failures++;
  console.log(`  FAIL ${name}${detail ? ' -- ' + detail : ''}`);
};

/** Il numero dentro una casella dei riepiloghi ("turno", "mana", ...). */
const tile = async (panel, label) => Number(
  await panel.locator('.tiles div').filter({ hasText: label }).locator('b').textContent());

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
      id: 'playtest-fixture', name: 'Mazzo di prova', format: 'commander',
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

    const panel = page.locator('.block.playtest');
    await panel.waitFor({ state: 'visible', timeout });
    ok('il pannello compare nella scheda del mazzo', true);
    ok('non si pesca finche non lo si chiede',
      await panel.locator('.pt-hand').count() === 0);

    // --- mano di partenza -----------------------------------------------------
    await panel.getByRole('button', { name: /Pesca e gioca per primo/ }).click({ timeout });
    await panel.locator('.pt-hand').waitFor({ state: 'visible', timeout });
    ok('la mano di partenza e di sette carte',
      await panel.locator('.pt-hand li').count() === 7,
      `${await panel.locator('.pt-hand li').count()} carte`);

    // --- mulligan alla londinese ---------------------------------------------
    await panel.getByRole('button', { name: /Mulligan a 6/ }).click({ timeout });
    ok('dopo il mulligan si riguardano sette carte',
      await panel.locator('.pt-hand li').count() === 7);
    const tieni = panel.getByRole('button', { name: /Tengo a 6/ });
    ok('non si tiene finche non si sceglie la carta da mettere sotto',
      await tieni.isDisabled());
    await panel.locator('.pt-pick').first().click({ timeout });
    ok('la carta scelta si vede barrata',
      await panel.locator('.pt-row.picked').count() === 1);
    ok('e adesso si puo tenere', await tieni.isEnabled());

    // Rimescolare riporta alla mano da sette: la partita ricomincia pulita.
    await panel.getByRole('button', { name: /Gioca per secondo/ }).count() === 0;
    await tieni.click({ timeout });

    // --- partita --------------------------------------------------------------
    await panel.locator('.tiles').waitFor({ state: 'visible', timeout });
    ok('tenuta la mano si comincia dal primo turno', await tile(panel, 'turno') === 1);
    ok('la mano tenuta e di sei carte', await tile(panel, 'in mano') === 6,
      `${await tile(panel, 'in mano')} carte`);
    ok('chi parte non ha ancora mana', await tile(panel, 'mana') === 0);

    const gioca = panel.getByRole('button', { name: 'Gioca', exact: true }).first();
    ok('c e una terra da posare', await gioca.count() === 1);
    await gioca.click({ timeout });
    ok('posata la terra arriva il mana', await tile(panel, 'mana') === 1,
      `${await tile(panel, 'mana')} mana`);
    ok('la terra e sul campo', await panel.locator('.pt-board .chip').count() === 1);
    ok('e la mano cala di una carta', await tile(panel, 'in mano') === 5);
    ok('la seconda terra dello stesso turno non si posa',
      await panel.getByRole('button', { name: 'terra posata' }).first().isDisabled());

    // --- turno successivo -----------------------------------------------------
    await panel.getByRole('button', { name: 'Turno 2' }).click({ timeout });
    ok('si passa al secondo turno', await tile(panel, 'turno') === 2);
    ok('al secondo turno si pesca', await tile(panel, 'in mano') === 6);
    await panel.getByRole('button', { name: 'Gioca', exact: true }).first().click({ timeout });
    ok('due terre fanno due mana', await tile(panel, 'mana') === 2);

    await panel.getByRole('button', { name: 'Pesca', exact: true }).click({ timeout });
    ok('la pescata a richiesta aggiunge una carta', await tile(panel, 'in mano') === 6);

    // --- il comandante --------------------------------------------------------
    const cmd = panel.locator('.pt-cmd');
    ok('il comandante e in zona di comando con il suo costo',
      (await cmd.textContent()).includes('Krenko'));
    ok('con due mana Krenko non si lancia ancora',
      await cmd.getByRole('button', { name: 'Lancia' }).isDisabled());

    for (const turno of [3, 4]) {
      await panel.getByRole('button', { name: `Turno ${turno}` }).click({ timeout });
      const posa = panel.getByRole('button', { name: 'Gioca', exact: true }).first();
      if (await posa.count()) await posa.click({ timeout });
    }
    ok('al quarto turno ci sono quattro mana', await tile(panel, 'mana') === 4,
      `${await tile(panel, 'mana')} mana`);
    ok('e adesso Krenko si lancia',
      await cmd.getByRole('button', { name: 'Lancia' }).isEnabled());
    await cmd.getByRole('button', { name: 'Lancia' }).click({ timeout });
    ok('lanciato, il comandante e in campo',
      (await cmd.textContent()).includes('in campo dal turno 4'),
      await cmd.textContent());
    ok('e le quattro Montagne sono TAPpate',
      await panel.locator('.pt-board .chip.tapped').count() === 4,
      `${await panel.locator('.pt-board .chip.tapped').count()} tappate`);
    ok('il mana disponibile e finito', await tile(panel, 'mana') === 0);

    // --- diario ---------------------------------------------------------------
    const log = panel.locator('details.scorehelp');
    ok('il diario esiste ed e chiuso',
      await log.count() === 1 && !(await log.evaluate((el) => el.open)));
    await log.locator('summary').click({ timeout });
    const diario = await log.textContent();
    ok('il diario segna i turni', /Turno 4/.test(diario));
    ok('il diario segna la calata del comandante', /Lancia Krenko/.test(diario));

    // --- igiene generale ------------------------------------------------------
    const body = await panel.textContent();
    ok('nessun NaN o undefined nel pannello',
      !/NaN|undefined|Infinity/.test(body),
      (body.match(/NaN|undefined|Infinity/g) || []).join(', '));
    ok('la curva della mano c e', await panel.locator('.minicurve').count() === 1);
    ok('niente scorrimento orizzontale',
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    ok('nessun errore JavaScript in pagina', errors.length === 0, errors.join(' | '));

    const shot = path.join(os.tmpdir(), 'deckforge-playtest.png');
    await panel.screenshot({ path: shot });
    console.log(`\n  schermata: ${shot}`);
  } finally {
    await context.close();
    await browser.close();
  }

  console.log('\n' + '='.repeat(70));
  console.log(failures ? `FALLITI: ${failures}` : 'tutti i controlli passati');
  if (failures) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
