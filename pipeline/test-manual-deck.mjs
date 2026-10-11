import { build } from '../app/node_modules/esbuild/lib/main.js';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const directory = await mkdtemp(join(tmpdir(), 'deckforge-manual-'));
const file = join(directory, 'manual-deck.cjs');
try {
  const result = await build({ entryPoints: ['pipeline/manual-deck.test.ts'], bundle: true, platform: 'node', format: 'cjs', write: false,
    define: { 'import.meta.env.BASE_URL': '"/"' } });
  await writeFile(file, result.outputFiles[0].contents);
  const child = spawnSync(process.execPath, [file], { stdio: 'inherit' });
  process.exitCode = child.status ?? 1;
} finally {
  await unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
  await rmdir(directory);
}
