// Scarica i bulk data di Scryfall. Risolve gli URL dal manifest, cosi' non
// scadono mai, e salta i file gia' aggiornati confrontando updated_at.
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, stat, rename, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const STAMP = join(RAW, '.manifest.json');

// Scryfall chiede uno User-Agent identificabile e un Accept esplicito.
const HEADERS = { 'User-Agent': 'MTGDeckForge/0.1', Accept: 'application/json' };

// I tre bulk che ci servono. all_cards (392MB) e default_cards (78MB) non
// servono: oracle_cards basta per il motore, unique_artwork per lo scanner.
const WANTED = ['oracle_cards', 'oracle_tags', 'unique_artwork'];

const mb = (n) => (n / 1024 / 1024).toFixed(1) + ' MB';

async function main() {
  await mkdir(RAW, { recursive: true });

  const res = await fetch('https://api.scryfall.com/bulk-data', { headers: HEADERS });
  if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
  const { data } = await res.json();

  let stamps = {};
  try { stamps = JSON.parse(await readFile(STAMP, 'utf8')); } catch {}

  for (const type of WANTED) {
    const entry = data.find((d) => d.type === type);
    if (!entry) throw new Error(`bulk "${type}" non trovato nel manifest`);

    const file = join(RAW, `${type}.jsonl.gz`);
    const fresh = stamps[type] === entry.updated_at && await stat(file).then(() => true, () => false);
    if (fresh) {
      console.log(`  = ${type.padEnd(15)} gia' aggiornato (${entry.updated_at.slice(0, 10)})`);
      continue;
    }

    process.stdout.write(`  > ${type.padEnd(15)} ${mb(entry.compressed_size)} ... `);
    const dl = await fetch(entry.jsonl_download_uri, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
    if (!dl.ok) throw new Error(`${type} HTTP ${dl.status}`);
    const temp = `${file}.tmp`;
    try {
      await pipeline(Readable.fromWeb(dl.body), createWriteStream(temp));
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    console.log('fatto');

    stamps[type] = entry.updated_at;
    await writeFile(STAMP, JSON.stringify(stamps, null, 2));
  }

  console.log('\nDati grezzi pronti in data/raw/');
}

main().catch((e) => { console.error('\nERRORE:', e.message); process.exit(1); });
