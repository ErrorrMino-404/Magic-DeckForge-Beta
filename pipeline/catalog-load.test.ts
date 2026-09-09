// Prova del caricamento del catalogo: i tre modi in cui i dati possono
// arrivare al browser, piu' il caso rotto.
// Uso: node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/catalog-load.test.ts
//
// Perche' esiste: il sito pubblicato non funzionava mentre in locale si', e la
// differenza era proprio qui. Il server di sviluppo dichiara
// `Content-Encoding: gzip` e il browser scompatta da solo; GitHub Pages e Surge
// servono il `.gz` grezzo e tocca all'app. Su Safari iOS prima della 16.4
// `DecompressionStream` non esiste, quindi quel ramo restava senza uscita.

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { decodeCatalog } from '../app/src/db.ts';

let pass = 0, fail = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    pass++;
    console.log(`  OK   ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name}${detail ? ' -- ' + detail : ''}`);
    failures.push(name);
  }
}

interface Catalog { cards: { o?: string; n: string }[] }

const asArrayBuffer = (b: Buffer): ArrayBuffer =>
  b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

const gz = readFileSync('data/build/cards.json.gz');
const plain = Buffer.from(JSON.stringify({ cards: [{ o: 'x', n: 'Sol Ring' }] }));

// 1. Il server ha impostato Content-Encoding: il browser consegna gia' JSON.
{
  const out = await decodeCatalog<Catalog>(asArrayBuffer(plain));
  check('JSON in chiaro', out.cards[0].n === 'Sol Ring');
}

// 2. Il .gz arriva grezzo e il browser sa scompattarlo: la via nativa.
{
  const out = await decodeCatalog<Catalog>(asArrayBuffer(gz));
  check('gzip con DecompressionStream', out.cards.length > 30000, `carte=${out.cards.length}`);
}

// 3. Il .gz arriva grezzo e DecompressionStream non c'e': Safari iOS < 16.4.
{
  const real = globalThis.DecompressionStream;
  // @ts-expect-error: si toglie apposta per simulare il browser che non ce l'ha
  delete globalThis.DecompressionStream;
  try {
    const out = await decodeCatalog<Catalog>(asArrayBuffer(gz));
    check('gzip senza DecompressionStream (ripiego in JavaScript)',
      out.cards.length > 30000, `carte=${out.cards.length}`);
    const solRing = out.cards.find((c) => c.n === 'Sol Ring');
    check('il catalogo del ripiego e integro', !!solRing?.o, 'Sol Ring senza oracle_id');
  } finally {
    globalThis.DecompressionStream = real;
  }
}

// 4. Un file troncato deve fallire, non restituire mezzo catalogo.
{
  const broken = gzipSync(Buffer.from('{"cards":[]}')).subarray(0, 12);
  for (const withApi of [true, false]) {
    const real = globalThis.DecompressionStream;
    // @ts-expect-error: come sopra
    if (!withApi) delete globalThis.DecompressionStream;
    let threw = false;
    try { await decodeCatalog(asArrayBuffer(Buffer.from(broken))) } catch { threw = true }
    globalThis.DecompressionStream = real;
    check(`un .gz troncato solleva un errore (DecompressionStream: ${withApi})`, threw);
  }
}

console.log(`\ntotale: ${pass + fail}   passati: ${pass}   falliti: ${fail}`);
if (failures.length) for (const f of failures) console.log(`  - ${f}`);
process.exit(fail ? 1 : 0);
