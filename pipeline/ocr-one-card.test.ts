// Diagnostica end-to-end su UNA carta: immagine reale -> OCR -> matcher.
// Uso: node ... pipeline/ocr-one-card.test.ts "Bombur, Gentle Dreamer" it
import { mkdir, writeFile, stat } from "node:fs/promises";
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error - pacchetto senza tipi su questo percorso
import { createWorker, PSM } from '../app/node_modules/tesseract.js/src/index.js';
import { NameMatcher } from '../app/src/matcher.ts';
import type { Card } from '../app/src/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'data', 'raw', 'card-images');
const LANGS = join(ROOT, 'app', 'public', 'tesseract');
const HEAD = { 'User-Agent': 'MTGDeckForge/0.1', Accept: 'application/json' };

const TITLE = { x: 0.055, y: 0.042, w: 0.78, h: 0.075 };
const WHITELIST =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
  + 'ÀÈÉÌÒÙàèéìíîòóùú' + " ,.'-’";

const wanted = process.argv[2] ?? 'Bombur, Gentle Dreamer';
const lang = process.argv[3] ?? 'it';

const r = await fetch(
  `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`!"${wanted}" lang:${lang}`)}&include_multilingual=true`,
  { headers: HEAD },
);
const card = (await r.json()).data?.[0];
if (!card) { console.error('carta non trovata su Scryfall'); process.exit(1); }

const printed: string = card.printed_name ?? card.name;
const url: string = card.image_uris?.normal ?? card.card_faces?.[0]?.image_uris?.normal;
console.log(`carta: "${printed}"  (${card.name})  set ${card.set.toUpperCase()}  lingua ${card.lang}`);

await mkdir(CACHE, { recursive: true });
const file = join(CACHE, printed.replace(/[^a-zA-Z0-9]+/g, '_') + '_' + lang + '.jpg');
if (!(await stat(file).then(() => true, () => false))) {
  const img = await fetch(url, { headers: { 'User-Agent': HEAD['User-Agent'] } });
  await writeFile(file, Buffer.from(await img.arrayBuffer()));
}

// Le immagini "normal" di Scryfall sono 488x680.
const W = 488, H = 680;
const rect = {
  left: Math.round(W * TITLE.x), top: Math.round(H * TITLE.y),
  width: Math.round(W * TITLE.w), height: Math.round(H * TITLE.h),
};
console.log(`fascia letta: ${rect.width}x${rect.height} px a (${rect.left},${rect.top})\n`);

const worker = await createWorker(['eng', 'ita'], 1, { langPath: LANGS, gzip: true });

const { cards }: { cards: Card[] } = JSON.parse(gunzipSync(readFileSync(join(ROOT, 'data/build/cards.json.gz'))).toString());
const m = new NameMatcher();
m.build(cards);

for (const withList of [true, false]) {
  const params: Record<string, string> = {
    tessedit_pageseg_mode: String(PSM.SINGLE_LINE),
    preserve_interword_spaces: '1',
  };
  if (withList) params.tessedit_char_whitelist = WHITELIST;
  else params.tessedit_char_whitelist = '';
  await worker.setParameters(params as never);

  const { data } = await worker.recognize(file, { rectangle: rect });
  const read = (data.text || '').replace(/\s+/g, ' ').trim();
  console.log(`=== ${withList ? 'con whitelist' : 'senza whitelist'} ===`);
  console.log(`  OCR ha letto: "${read}"   (confidenza ${Math.round(data.confidence ?? 0)})`);

  const hits = m.search(read, 5);
  if (!hits.length) console.log('  matcher: NESSUN CANDIDATO');
  else hits.forEach((h, i) => console.log(
    `  ${i === 0 ? '->' : '  '} ${h.matched}${h.lang === 'it' ? ' (' + h.card.n + ')' : ''}  ${Math.round(h.score * 100)}%`));
  console.log(`  esito: ${hits[0]?.card.n === card.name ? 'CORRETTO' : 'SBAGLIATO'}\n`);
}

// Se l'OCR fosse perfetto, il matcher ce la farebbe?
console.log('=== controllo: matcher col nome perfetto ===');
const ideal = m.search(printed, 3);
ideal.forEach((h, i) => console.log(`  ${i === 0 ? '->' : '  '} ${h.matched}  ${Math.round(h.score * 100)}%`));

await worker.terminate();
