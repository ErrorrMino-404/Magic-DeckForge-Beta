// Trasforma i bulk Scryfall (193 MB) in un indice compatto per il telefono.
// Due file: cards (ricerca + motore) e tags (ruoli funzionali).
import { createReadStream, createWriteStream } from 'node:fs';
import { createGunzip, createGzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { stat, mkdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { euroCents } from '../app/src/card-prices.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const OUT = join(ROOT, 'data', 'build');

// Bitmask: piu' compatte di array di stringhe e confrontabili con una AND.
const COLOR_BIT = { W: 1, U: 2, B: 4, R: 8, G: 16 };
export const FORMATS = ['commander', 'modern', 'pioneer', 'legacy', 'standard', 'pauper', 'vintage'];
const FMT_BIT = Object.fromEntries(FORMATS.map((f, i) => [f, 1 << i]));

// Layout che non sono carte giocabili: fuori dall'indice.
const JUNK_LAYOUTS = new Set([
  'art_series', 'token', 'double_faced_token', 'emblem', 'planar',
  'scheme', 'vanguard', 'augment', 'host', 'reversible_card',
]);

const mask = (arr, table) => (arr || []).reduce((m, k) => m | (table[k] || 0), 0);

function readJsonl(file) {
  return createInterface({ input: createReadStream(file).pipe(createGunzip()) });
}

// Su transform/modal_dfc il testo sta sulle facce, non sulla radice.
function textOf(c) {
  if (c.oracle_text) return c.oracle_text;
  if (c.card_faces) return c.card_faces.map((f) => f.oracle_text || '').filter(Boolean).join('\n//\n');
  return '';
}
function costOf(c) {
  if (c.mana_cost) return c.mana_cost;
  if (c.card_faces) return c.card_faces.map((f) => f.mana_cost || '').filter(Boolean).join(' // ');
  return '';
}

/**
 * Nomi italiani stampati, prodotti da fetch-it-names.mjs. Opzionali: senza
 * quel file l'indice si costruisce lo stesso, solo in inglese.
 */
async function loadItalianNames() {
  const file = join(RAW, 'names-it.json');
  let raw;
  try {
    raw = await readFile(file, 'utf8');
  } catch (e) {
    // Solo il file mancante e' una condizione normale. Qualunque altro errore
    // va propagato: un catch generico qui aveva gia' nascosto un import
    // dimenticato, facendolo passare per "nomi non disponibili".
    if (e.code !== 'ENOENT') throw e;
    console.log('  nomi italiani assenti (esegui pipeline/fetch-it-names.mjs per averli)');
    return {};
  }
  const map = JSON.parse(raw);
  console.log(`  nomi italiani disponibili: ${Object.keys(map).length.toLocaleString()}`);
  return map;
}

async function buildCards() {
  const italian = await loadItalianNames();
  let withItalian = 0;
  let withItalianText = 0;
  const cards = [];
  let seen = 0, dropped = 0;

  for await (const line of readJsonl(join(RAW, 'oracle_cards.jsonl.gz'))) {
    seen++;
    const c = JSON.parse(line);

    if (JUNK_LAYOUTS.has(c.layout)) { dropped++; continue; }
    // Solo carte esistenti su carta: fuori Alchemy e ribilanciate digitali.
    if (!(c.games || []).includes('paper')) { dropped++; continue; }

    const legal = mask(
      FORMATS.filter((f) => c.legalities?.[f] === 'legal'),
      FMT_BIT,
    );
    // Se non e' legale in nessuno dei formati che ci interessano, non serve.
    if (!legal) { dropped++; continue; }

    const card = {
      o: c.oracle_id,
      n: c.name,
      s: c.id,                                   // id stampa: serve per l'immagine
      set: c.set,
      setName: c.set_name,
      m: costOf(c),
      v: c.cmc ?? 0,
      t: c.type_line || '',
      x: textOf(c),
      c: mask(c.colors, COLOR_BIT),              // colori del costo
      i: mask(c.color_identity, COLOR_BIT),      // identita' (vincolo Commander)
      l: legal,
      r: { common: 0, uncommon: 1, rare: 2, mythic: 3 }[c.rarity] ?? 4,
    };
    const price = euroCents(c.prices?.eur);
    if (price !== null) card.eurCents = price;
    if (c.edhrec_rank != null) card.e = c.edhrec_rank;
    if (c.keywords?.length) card.k = c.keywords;
    if (c.produced_mana?.length) card.p = mask(c.produced_mana, COLOR_BIT);
    if (c.power != null) card.pw = c.power;
    if (c.toughness != null) card.tg = c.toughness;
    if (c.game_changer) card.g = 1;              // lista Game Changer (bracket EDH)

    // Nome e testo stampati in italiano. Il nome serve al matcher per
    // riconoscere le carte scansionate in quella lingua; il testo serve a
    // leggerle. Il nome si omette quando coincide con l'inglese.
    const it = italian[c.oracle_id];
    if (it) {
      const [itName, itText] = it;
      if (itName && itName !== card.n) { card.it = itName; withItalian++; }
      if (itText && itText !== card.x) { card.itx = itText; withItalianText++; }
    }

    cards.push(card);
  }

  console.log(`  carte lette ${seen.toLocaleString()} -> tenute ${cards.length.toLocaleString()} (scartate ${dropped.toLocaleString()})`);
  console.log(`  di cui con nome italiano: ${withItalian.toLocaleString()}`);
  console.log(`  di cui con testo italiano: ${withItalianText.toLocaleString()}`);
  return cards;
}

async function buildTags(keepOracle) {
  const tags = [];
  const byCard = {};   // oracle_id -> indici dei tag

  for await (const line of readJsonl(join(RAW, 'oracle_tags.jsonl.gz'))) {
    const t = JSON.parse(line);
    const taggings = (t.taggings || []).filter((g) => keepOracle.has(g.oracle_id));
    if (!taggings.length) continue;

    const idx = tags.length;
    tags.push({ s: t.slug, d: t.description || '' });
    for (const g of taggings) (byCard[g.oracle_id] ||= []).push(idx);
  }

  const links = Object.values(byCard).reduce((a, v) => a + v.length, 0);
  console.log(`  tag tenuti ${tags.length.toLocaleString()}, carte taggate ${Object.keys(byCard).length.toLocaleString()}, collegamenti ${links.toLocaleString()}`);
  return { tags, byCard };
}

async function writeGz(name, obj) {
  const file = join(OUT, name);
  await pipeline(Readable.from([JSON.stringify(obj)]), createGzip({ level: 9 }), createWriteStream(file));
  const { size } = await stat(file);
  console.log(`  ${name.padEnd(16)} ${(size / 1024 / 1024).toFixed(2)} MB`);
  return size;
}

async function main() {
  await mkdir(OUT, { recursive: true });

  console.log('Carte:');
  const cards = await buildCards();

  console.log('\nTag funzionali:');
  const { tags, byCard } = await buildTags(new Set(cards.map((c) => c.o)));

  console.log('\nScritti (gzip):');
  let total = 0;
  total += await writeGz('cards.json.gz', { formats: FORMATS, cards });
  total += await writeGz('tags.json.gz', { tags, byCard });
  console.log(`  ${'TOTALE'.padEnd(16)} ${(total / 1024 / 1024).toFixed(2)} MB sul telefono`);
}

main().catch((e) => { console.error('ERRORE:', e); process.exit(1); });
