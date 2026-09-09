// Copia in locale tutto cio' che serve a Tesseract, cosi' l'app non dipende
// da un CDN. Senza questo il primo scan richiede rete: 5 MB di modello piu'
// il motore wasm, scaricati al volo.
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'app', 'public', 'tesseract');
const NM = join(ROOT, 'app', 'node_modules');

// Solo le varianti LSTM: usiamo il motore neurale, non quello legacy, e
// pesano circa un terzo in meno. Entrambe perche' la SIMD non c'e' ovunque.
// Solo i .wasm.js: sono gli unici nomi che worker.min.js richiede davvero, e
// incorporano il binario in base64 (3,76 MB contro 2,73 del .wasm, rapporto
// 1,38x). Copiare anche i .wasm nudi aggiungeva 5,5 MB che nessuno scarica.
// Entrambe le varianti perche' la SIMD non e' disponibile ovunque.
const FROM_PKG = [
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
];

// Modello "fast" invece dello standard: 1,9 MB contro 10,4. E' quantizzato e
// leggermente meno preciso, ma legge titoli in un font pulito e il matcher
// fuzzy assorbe fino a tre caratteri sbagliati. Se sul campo dovesse deludere,
// basta togliere "_fast" da questo URL e rilanciare lo script.
const LANGS = ['eng', 'ita'];
const langUrl = (l) => `https://tessdata.projectnaptha.com/4.0.0_fast/${l}.traineddata.gz`;
const mb = (n) => (n / 1024 / 1024).toFixed(2) + ' MB';

await mkdir(OUT, { recursive: true });
let total = 0;

for (const [src, dst] of FROM_PKG) {
  const from = join(NM, src);
  await copyFile(from, join(OUT, dst));
  const { size } = await stat(from);
  total += size;
  console.log(`  ${dst.padEnd(34)} ${mb(size)}`);
}

// Inglese e italiano: molte carte sono stampate in italiano e il nome sulla
// carta e' quello tradotto. Senza il secondo modello quelle non si leggono.
for (const lang of LANGS) {
  const name = `${lang}.traineddata.gz`;
  const langFile = join(OUT, name);
  // Nel repository pubblicato i modelli stanno gia' in tesseract/: sono gli
  // stessi file che il sito serve, quindi si copiano invece di riscaricarli.
  if (!(await stat(langFile).then(() => true, () => false))) {
    const shipped = join(ROOT, 'tesseract', name);
    if (await stat(shipped).then(() => true, () => false)) await copyFile(shipped, langFile);
  }
  const fresh = await stat(langFile).then(() => true, () => false);
  if (fresh) {
    const { size } = await stat(langFile);
    total += size;
    console.log(`  ${name.padEnd(34)} ${mb(size)} (gia' presente)`);
  } else {
    process.stdout.write(`  ${name.padEnd(34)} scarico... `);
    const res = await fetch(langUrl(lang));
    if (!res.ok) throw new Error(`modello ${lang}: HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(langFile));
    const { size } = await stat(langFile);
    total += size;
    console.log(mb(size));
  }
}

// Marcatore per il service worker: se manca un file, l'offline e' rotto.
await writeFile(join(OUT, 'manifest.json'), JSON.stringify({
  files: [...FROM_PKG.map(([, d]) => d), ...LANGS.map((l) => `${l}.traineddata.gz`)],
  bytes: total,
}, null, 2));

console.log(`\n  totale OCR offline: ${mb(total)}`);
