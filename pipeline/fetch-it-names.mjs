// Nomi italiani stampati sulle carte.
//
// Stanno solo nel bulk all_cards (374 MB compressi), l'unico con tutte le
// lingue. Lo attraversiamo in streaming senza mai salvarlo su disco: teniamo
// solo la mappa oracle_id -> nome italiano, che sta in pochi MB e basta a
// build-index.mjs per arricchire l'indice.
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, stat } from 'node:fs/promises';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const OUT = join(RAW, 'names-it.json');
const STAMP = join(RAW, '.names-it.stamp');

const HEADERS = { 'User-Agent': 'MTGDeckForge/0.1', Accept: 'application/json' };
const mb = (n) => (n / 1024 / 1024).toFixed(0) + ' MB';

async function main() {
  await mkdir(RAW, { recursive: true });

  const res = await fetch('https://api.scryfall.com/bulk-data', { headers: HEADERS });
  if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
  const entry = (await res.json()).data.find((d) => d.type === 'all_cards');
  if (!entry) throw new Error('bulk all_cards non trovato');

  // Il file e' enorme: se la nostra mappa e' gia' aggiornata, si salta.
  const stamp = await readFile(STAMP, 'utf8').catch(() => null);
  const have = await stat(OUT).then(() => true, () => false);
  if (stamp === entry.updated_at && have) {
    const { size } = await stat(OUT);
    console.log(`  = names-it.json gia' aggiornato (${entry.updated_at.slice(0, 10)}, ${mb(size)})`);
    return;
  }

  console.log(`  attraverso all_cards (${mb(entry.compressed_size)} compressi) senza salvarlo...`);
  const dl = await fetch(entry.jsonl_download_uri, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
  if (!dl.ok) throw new Error(`all_cards HTTP ${dl.status}`);

  const rl = createInterface({ input: Readable.fromWeb(dl.body).pipe(createGunzip()) });

  // Una carta puo' avere piu' stampe italiane: il nome e' lo stesso, teniamo
  // la prima e ignoriamo le successive.
  const names = new Map();
  let seen = 0, italian = 0;

  for await (const line of rl) {
    seen++;
    // Filtro grezzo prima di parsare: il JSON.parse su milioni di righe e'
    // il collo di bottiglia, e le carte italiane sono una frazione minima.
    if (!line.includes('"lang":"it"')) continue;

    let c;
    try { c = JSON.parse(line); } catch { continue; }
    if (c.lang !== 'it') continue;
    italian++;

    const printed = c.printed_name
      || c.card_faces?.map((f) => f.printed_name).filter(Boolean).join(' // ');
    if (!printed || !c.oracle_id) continue;

    // Anche il testo tradotto: e' quello che l'utente legge sulla carta che ha
    // in mano. Si tiene separato dal nome perche' pesa molto di piu' e la
    // pipeline deve poter decidere se portarselo sul telefono.
    const text = c.printed_text
      || c.card_faces?.map((f) => f.printed_text).filter(Boolean).join('\n//\n')
      || '';
    // Quanto una stampa e' DAVVERO tradotta: quante facce hanno un nome
    // diverso da quello inglese.
    //
    // Serve perche' certe stampe italiane riportano il nome inglese dentro
    // printed_name. "Purging Stormbrood // Absorb Essence" ha due stampe
    // italiane: la #213 con "Erede della Tempesta Purificatore", la #315 con
    // "Purging Stormbrood". Prendere la prima che capita significava salvare
    // meta' carta in inglese, e quel nome non si sarebbe mai potuto cercare.
    const translated = c.printed_name
      ? (c.printed_name === c.name ? 0 : 1)
      : (c.card_faces || []).filter((f) => f.printed_name && f.printed_name !== f.name).length;

    // Le stampe vecchie spesso non riportano printed_text: se ne arriva una
    // successiva che ce l'ha, sostituisce quella muta. Senza questo passaggio
    // migliaia di carte restavano senza testo solo per l'ordine del file.
    const existing = names.get(c.oracle_id);
    if (!existing) {
      names.set(c.oracle_id, [printed, text, translated]);
    } else {
      // Il nome piu' tradotto vince; a parita', si tiene quello che c'e' gia'.
      if (translated > existing[2]) { existing[0] = printed; existing[2] = translated; }
      if (!existing[1] && text) existing[1] = text;
    }

    if (italian % 5000 === 0) process.stdout.write(`\r  righe ${seen.toLocaleString()} · italiane ${italian.toLocaleString()} · nomi ${names.size.toLocaleString()}`);
  }

  process.stdout.write('\r' + ' '.repeat(78) + '\r');
  console.log(`  righe lette ${seen.toLocaleString()}, carte italiane ${italian.toLocaleString()}, nomi unici ${names.size.toLocaleString()}`);

  // Scrittura atomica: un'interruzione non deve lasciare un file mezzo scritto
  // che le esecuzioni successive scambierebbero per valido.
  const tmp = OUT + '.tmp';
  await new Promise((ok, ko) => {
    const w = createWriteStream(tmp);
    w.on('error', ko);
    w.on('finish', ok);
    // Formato: oracle_id -> [nome, testo]. La coppia sta in un array e non in
    // un oggetto per non ripetere due chiavi su trentamila voci.
    w.write('{\n');
    let first = true;
    for (const [id, pair] of names) {
      w.write(`${first ? '' : ',\n'}${JSON.stringify(id)}:${JSON.stringify(pair)}`);
      first = false;
    }
    w.end('\n}\n');
  });
  await rename(tmp, OUT);
  await (await import('node:fs/promises')).writeFile(STAMP, entry.updated_at);

  const { size } = await stat(OUT);
  console.log(`  scritto data/raw/names-it.json (${mb(size)})`);
}

main().catch((e) => { console.error('\nERRORE:', e.message); process.exit(1); });
