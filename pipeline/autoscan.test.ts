// Soglie della scansione automatica: fanno scattare l'OCR quando serve, e
// soprattutto NON lo fanno scattare quando non serve. Ogni scatto a vuoto e'
// un secondo di CPU e un po' di batteria buttati.
import { AUTO, frameIsReadable, signatureDistance, type FrameProbe } from '../app/src/scanner.ts';

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, detail = '') => {
  if (cond) { pass++; console.log(`  OK   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ' -- ' + detail : ''}`); }
};

const probe = (over: Partial<FrameProbe> = {}): FrameProbe => ({
  mean: 130, contrast: 120, edges: 40, signature: new Uint8Array(512), ...over,
});

console.log('=== quando NON deve scattare ===');
check('muro vuoto (nessun bordo)', !frameIsReadable(probe({ edges: 1 })));
check('immagine mossa (bordi sfumati)', !frameIsReadable(probe({ edges: AUTO.edges - 1 })));
check('troppo buio', !frameIsReadable(probe({ mean: AUTO.meanMin - 1 })));
check('bruciato dal riflesso', !frameIsReadable(probe({ mean: AUTO.meanMax + 1 })));
check('immagine piatta', !frameIsReadable(probe({ contrast: AUTO.contrastMin - 1 })));

console.log('\n=== quando DEVE scattare ===');
check('titolo nitido e ben esposto', frameIsReadable(probe()));
check('appena sopra ogni soglia', frameIsReadable(probe({
  mean: AUTO.meanMin, contrast: AUTO.contrastMin, edges: AUTO.edges,
})));
check('carta scura ma leggibile', frameIsReadable(probe({ mean: 70, contrast: 90, edges: 25 })));

console.log('\n=== impronta: fermo contro mosso ===');
const a = new Uint8Array(512);
for (let i = 0; i < a.length; i++) a[i] = (i * 37) % 256;

const identica = a.slice();
check('stessa immagine -> distanza 0', signatureDistance(a, identica) === 0);

// Micro-tremolio della mano: qualche livello di differenza per pixel.
const tremolio = a.slice();
for (let i = 0; i < tremolio.length; i++) tremolio[i] = Math.min(255, tremolio[i] + (i % 5));
const dTrem = signatureDistance(a, tremolio);
check(`mano ferma resta sotto la soglia (distanza ${dTrem} <= ${AUTO.still})`, dTrem <= AUTO.still);

// Carta cambiata: immagine completamente diversa.
const diversa = new Uint8Array(512);
for (let i = 0; i < diversa.length; i++) diversa[i] = (i * 91 + 128) % 256;
const dDiv = signatureDistance(a, diversa);
check(`carta cambiata supera la soglia di ritentativo (distanza ${dDiv} >= ${AUTO.changed})`, dDiv >= AUTO.changed);
check('impronte di lunghezza diversa non passano per ferme', signatureDistance(a, new Uint8Array(8)) > AUTO.still);

console.log('\n=== tempi ===');
const attesa = AUTO.period * AUTO.frames;
check(`attesa prima dello scatto ragionevole (${attesa} ms)`, attesa >= 400 && attesa <= 900);
check('la soglia di ritentativo e piu larga di quella di fermo',
  AUTO.changed > AUTO.still,
  'altrimenti un micro-tremolio conterebbe come carta nuova e riscatterebbe a vuoto');

console.log(`\ntotale: ${pass + fail}   passati: ${pass}   falliti: ${fail}`);
if (fail) process.exitCode = 1;
