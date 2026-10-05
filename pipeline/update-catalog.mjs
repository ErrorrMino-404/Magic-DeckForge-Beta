// Aggiorna i dati Scryfall, ricostruisce l'indice e prepara una build pubblicabile.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const app = fileURLToPath(new URL('../app/', import.meta.url));

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, {
    cwd, stdio: 'inherit', shell: process.platform === 'win32' && command === 'npm.cmd',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} non completato`);
}

try {
  run(process.execPath, [fileURLToPath(new URL('download.mjs', import.meta.url))]);
  run(process.execPath, [fileURLToPath(new URL('fetch-it-names.mjs', import.meta.url))]);
  run(process.execPath, [fileURLToPath(new URL('build-index.mjs', import.meta.url))]);
  run(process.platform === 'win32' ? 'npm.cmd' : 'npm',
    ['run', 'build', '--', '--configLoader', 'runner'], app);
  console.log('\nCatalogo aggiornato. Pubblica app/dist per renderlo disponibile sui dispositivi.');
} catch (error) {
  console.error('\nAggiornamento interrotto:', error.message);
  process.exitCode = 1;
}
