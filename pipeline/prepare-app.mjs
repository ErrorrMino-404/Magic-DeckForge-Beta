import { stat, copyFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const run = name => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(name, import.meta.url))], { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(name + ' non completato');
};
const exists = async url => stat(url).then(() => true, () => false);
const names = ['cards.json.gz', 'tags.json.gz'];
const built = n => new URL('../data/build/' + n, import.meta.url);
// I cataloghi compilati stanno in data/build, che non e' versionato. Nel
// repository pubblicato ci sono pero' gia' in data/: sono gli stessi file che
// il sito serve. Riusarli evita di riscaricare 100 MB da Scryfall solo per
// ricompilare l'app.
const published = n => new URL('../data/' + n, import.meta.url);
if (!(await Promise.all(names.map(n => exists(built(n))))).every(Boolean)) {
  if ((await Promise.all(names.map(n => exists(published(n))))).every(Boolean)) {
    await mkdir(new URL('../data/build/', import.meta.url), { recursive: true });
    for (const n of names) await copyFile(published(n), built(n));
  } else {
    run('download.mjs'); run('build-index.mjs');
  }
}
await mkdir(new URL('../app/public/data/', import.meta.url), { recursive: true });
for (const n of names) await copyFile(built(n), new URL('../app/public/data/' + n, import.meta.url));
run('bundle-ocr.mjs');
