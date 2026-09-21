import { build } from '../app/node_modules/esbuild/lib/main.js';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const temp = await mkdtemp(join(tmpdir(), 'deckforge-test-'));
try {
  for (const entry of ['pipeline/profiles-cube.test.ts', 'pipeline/backup.test.ts', 'pipeline/collection-filters.test.ts']) {
    const result = await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, define: { 'import.meta.env.BASE_URL': '"/"' } });
    const file = join(temp, 'test.cjs'); await writeFile(file, result.outputFiles[0].contents);
    const child = spawnSync(process.execPath, [file], { stdio: 'inherit' });
    if (child.status !== 0) { process.exitCode = child.status ?? 1; break; }
  }
} finally { await rm(temp, { recursive: true, force: true }); }
