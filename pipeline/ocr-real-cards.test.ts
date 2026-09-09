// Diagnostica OCR su immagini di carte VERE.
//
// Non serve una fotocamera: scarichiamo da Scryfall le immagini delle carte,
// che riempiono l'inquadratura esattamente come dovrebbe fare il riquadro
// guida, e chiediamo a Tesseract di leggere la stessa fascia del titolo che
// legge l'app. Cosi' si separa il problema: se qui il nome esce, il difetto e'
// nell'inquadratura o nell'illuminazione; se non esce, e' nella
// configurazione dell'OCR.
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// Import per percorso: tesseract.js e' installato sotto app/, e Node risolve
// gli import nudi rispetto al file che importa, non alla cartella di lavoro.
// @ts-expect-error - il pacchetto non espone tipi su questo percorso
import { createWorker, PSM } from '../app/node_modules/tesseract.js/src/index.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'data', 'raw', 'card-images');
const LANGS = join(ROOT, 'app', 'public', 'tesseract');

// Stesse frazioni usate da app/src/camera-geometry.ts.
const TITLE = { x: 0.055, y: 0.042, w: 0.78, h: 0.075 };
// Variante piu' generosa, per capire se la fascia attuale e' troppo stretta.
const TITLE_WIDE = { x: 0.04, y: 0.030, w: 0.84, h: 0.105 };

interface Probe { name: string; expect: string; url: string }

const HEAD = { 'User-Agent': 'MTGDeckForge/0.1', Accept: 'application/json' };

async function scryfall(query: string): Promise<Probe | null> {
  const r = await fetch(`https://api.scryfall.com/cards/search?q=${encodeURIComponent(query)}&include_multilingual=true`, { headers: HEAD });
  if (!r.ok) return null;
  const j = await r.json();
  const c = j.data?.[0];
  const url = c?.image_uris?.normal ?? c?.card_faces?.[0]?.image_uris?.normal;
  if (!c || !url) return null;
  return { name: c.name, expect: c.printed_name ?? c.name, url };
}

async function download(p: Probe): Promise<string> {
  await mkdir(CACHE, { recursive: true });
  const file = join(CACHE, p.expect.replace(/[^a-zA-Z0-9]+/g, '_') + '.jpg');
  if (await stat(file).then(() => true, () => false)) return file;
  const r = await fetch(p.url, { headers: { 'User-Agent': HEAD['User-Agent'] } });
  if (!r.ok) throw new Error(`immagine HTTP ${r.status}`);
  await writeFile(file, Buffer.from(await r.arrayBuffer()));
  // Scryfall chiede di non martellare: 100 ms fra un'immagine e l'altra.
  await new Promise((ok) => setTimeout(ok, 120));
  return file;
}

/** Le immagini "normal" di Scryfall sono 488x680 e la carta riempie il fotogramma. */
const W = 488, H = 680;
const rectFrom = (t: typeof TITLE) => ({
  left: Math.round(W * t.x), top: Math.round(H * t.y),
  width: Math.round(W * t.w), height: Math.round(H * t.h),
});

interface Variant { label: string; whitelist: boolean; psm: PSM; title: typeof TITLE }

const VARIANTS: Variant[] = [
  { label: 'come nell app (whitelist + riga singola)', whitelist: true, psm: PSM.SINGLE_LINE, title: TITLE },
  { label: 'senza whitelist', whitelist: false, psm: PSM.SINGLE_LINE, title: TITLE },
  { label: 'senza whitelist + fascia larga', whitelist: false, psm: PSM.SINGLE_LINE, title: TITLE_WIDE },
  { label: 'senza whitelist + blocco di testo', whitelist: false, psm: PSM.SINGLE_BLOCK, title: TITLE_WIDE },
];

const WHITELIST =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
  + 'ÀÈÉÌÒÙàèéìíîòóùú'
  + " ,.'-’";

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

async function main() {
  console.log('Cerco carte di prova su Scryfall...');
  const queries = [
    '!"Lightning Bolt" lang:en',
    '!"Sol Ring" lang:en',
    '!"Wrath of God" lang:en',
    '!"Lightning Bolt" lang:it',
    '!"Birds of Paradise" lang:it',
    '!"Counterspell" lang:it',
  ];
  const probes: Probe[] = [];
  for (const q of queries) {
    const p = await scryfall(q);
    if (p) probes.push(p);
    await new Promise((ok) => setTimeout(ok, 120));
  }
  console.log(`  carte trovate: ${probes.length}\n`);

  const files = new Map<string, string>();
  for (const p of probes) files.set(p.expect, await download(p));

  for (const v of VARIANTS) {
    const worker = await createWorker(['eng', 'ita'], 1, { langPath: LANGS, gzip: true });
    const params: Record<string, string> = {
      tessedit_pageseg_mode: String(v.psm),
      preserve_interword_spaces: '1',
    };
    if (v.whitelist) params.tessedit_char_whitelist = WHITELIST;
    await worker.setParameters(params as never);

    console.log(`\n=== ${v.label} ===`);
    let ok = 0;
    for (const p of probes) {
      const { data } = await worker.recognize(files.get(p.expect)!, { rectangle: rectFrom(v.title) });
      const read = (data.text || '').replace(/\s+/g, ' ').trim();
      const hit = norm(read) === norm(p.expect) || norm(read).includes(norm(p.expect));
      if (hit) ok++;
      console.log(`  ${hit ? 'OK  ' : 'NO  '} atteso "${p.expect}"`);
      console.log(`       letto "${read}"  (confidenza ${Math.round(data.confidence ?? 0)})`);
    }
    console.log(`  --> ${ok}/${probes.length} corrette`);
    await worker.terminate();
  }
}

main().catch((e) => { console.error('ERRORE:', e); process.exit(1); });
