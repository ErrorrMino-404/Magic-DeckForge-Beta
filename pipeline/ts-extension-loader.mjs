// Hook di risoluzione ESM minimale, solo per eseguire i test da riga di comando.
//
// I moduli sotto app/src/engine/ si importano fra loro senza estensione
// (es. "from './tagindex'" in build.ts, commander.ts, score.ts) - funziona
// con qualunque bundler (Vite/tsc) ma il resolver ESM nativo di Node richiede
// un'estensione esplicita e fallisce con ERR_MODULE_NOT_FOUND. Questo hook
// prova ad aggiungere ".ts" quando la risoluzione di default fallisce.
//
// Non modifica alcun file sotto app/src/engine/: e' solo infrastruttura di test.
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    const missing = err?.code === 'ERR_MODULE_NOT_FOUND' || err?.code === 'ERR_UNSUPPORTED_DIR_IMPORT';
    if (missing && specifier.startsWith('.')) {
      try {
        return await nextResolve(`${specifier}.ts`, context);
      } catch (inner) {
        // Anche le cartelle si importano per nome ("from '../engine'"): senza
        // questo il barrel index.ts non si risolverebbe.
        if (inner?.code !== 'ERR_MODULE_NOT_FOUND' && inner?.code !== 'ERR_UNSUPPORTED_DIR_IMPORT') throw inner;
        return nextResolve(`${specifier}/index.ts`, context);
      }
    }
    throw err;
  }
}
