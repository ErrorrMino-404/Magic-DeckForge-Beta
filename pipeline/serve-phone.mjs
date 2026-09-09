import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const app = fileURLToPath(new URL('../app/', import.meta.url));
const preview = process.argv.includes('--preview');
const child = spawn(process.execPath, [
  fileURLToPath(new URL('../app/node_modules/vite/bin/vite.js', import.meta.url)),
  ...(preview ? ['preview', '--host', '0.0.0.0', '--port', '4173', '--strictPort'] : ['--host', '0.0.0.0']),
], { cwd: app, env: { ...process.env, VITE_HTTPS: '1' }, stdio: 'inherit' });
child.on('exit', code => { process.exitCode = code ?? 1; });
