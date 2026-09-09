import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { NameMatcher } from '../app/src/matcher.ts';

const { cards } = JSON.parse(gunzipSync(readFileSync('data/build/cards.json.gz')).toString());
const m = new NameMatcher();
const t0 = Date.now();
m.build(cards);
console.log(`indice costruito: ${cards.length.toLocaleString()} nomi in ${Date.now() - t0} ms\n`);

// Errori che l'OCR fa davvero su testo di carta Magic.
const CORRUPT: [string, (s: string) => string][] = [
  ['pulito',        (s) => s],
  ['l->1 / O->0',   (s) => s.replace(/l/g, '1').replace(/O/g, '0')],
  ['rn->m',         (s) => s.replace(/m/g, 'rn')],
  ['manca 1 char',  (s) => s.slice(0, Math.floor(s.length / 2)) + s.slice(Math.floor(s.length / 2) + 1)],
  ['char sbagliato',(s) => s.slice(0, 3) + 'x' + s.slice(4)],
  ['troncato',      (s) => s.slice(0, Math.max(4, Math.floor(s.length * 0.7)))],
  ['tutto maiusc.', (s) => s.toUpperCase()],
  ['rumore ai bordi',(s) => '~ ' + s + ' |'],
];

const SAMPLE = [
  'Sol Ring', 'Lightning Bolt', 'Wrath of God', 'Rhystic Study', 'Counterspell',
  'Birds of Paradise', 'Cyclonic Rift', 'Swords to Plowshares', 'Demonic Tutor',
  'Smothering Tithe', 'Thoughtseize', 'Snapcaster Mage', 'Path to Exile',
  'Aragorn, the Uniter', 'Atraxa, Praetors’ Voice', 'Kozilek, Butcher of Truth',
  'Esper Sentinel', 'Fierce Guardianship', 'Deflecting Swat', 'Ragavan, Nimble Pilferer',
];
const present = SAMPLE.filter((n) => cards.some((c: any) => c.n === n));

let gTop1 = 0, gTop3 = 0, gTot = 0, tSearch = 0;
console.log('tipo di errore        top-1    top-3');
console.log('-'.repeat(40));

for (const [label, fn] of CORRUPT) {
  let top1 = 0, top3 = 0;
  for (const name of present) {
    const s = Date.now();
    const res = m.search(fn(name), 3);
    tSearch += Date.now() - s;
    if (res[0]?.card.n === name) top1++;
    if (res.some((r) => r.card.n === name)) top3++;
  }
  gTop1 += top1; gTop3 += top3; gTot += present.length;
  const pc = (x: number) => `${((x / present.length) * 100).toFixed(0)}%`.padStart(5);
  console.log(`${label.padEnd(20)} ${pc(top1)}    ${pc(top3)}`);
}

console.log('-'.repeat(40));
console.log(`COMPLESSIVO          ${((gTop1/gTot)*100).toFixed(0).padStart(4)}%    ${((gTop3/gTot)*100).toFixed(0).padStart(4)}%`);
console.log(`\nricerca media: ${(tSearch / gTot).toFixed(2)} ms  (${gTot} query)`);

// ---------------------------------------------------------------------------
// Nomi italiani: le carte stampate in italiano portano il nome tradotto, ed e'
// quello che l'OCR legge. Devono risolvere alla stessa carta.
// ---------------------------------------------------------------------------
const withIt = cards.filter((c: any) => c.it);
console.log(`\ncarte con nome italiano: ${withIt.length.toLocaleString()} su ${cards.length.toLocaleString()}`);

const IT_SAMPLE = ['Fulmine', 'Anello Solare', 'Ira di Dio', 'Uccelli del Paradiso',
                   'Controincantesimo', 'Studio Ristico', 'Tutore Demoniaco'];
const itPresent = IT_SAMPLE
  .map((n) => withIt.find((c: any) => c.it === n))
  .filter(Boolean) as any[];

console.log(`\nnome italiano letto           -> carta riconosciuta`);
console.log('-'.repeat(62));
let itOk = 0;
for (const card of itPresent) {
  const res = m.search(card.it, 1);
  const hit = res[0]?.card.o === card.o;
  if (hit) itOk++;
  console.log(`${card.it.padEnd(29)} -> ${res[0] ? res[0].card.n : 'NESSUN RISULTATO'}`
    + `${hit ? '' : '   <-- SBAGLIATO'}  [${res[0]?.lang ?? '-'}]`);
}
console.log(`\nnomi italiani puliti: ${itOk}/${itPresent.length}`);

// Gli stessi errori OCR, ma sui nomi italiani.
console.log(`\ntipo di errore (italiano)  top-1`);
let itTop1 = 0, itTot = 0;
for (const [label, fn] of CORRUPT) {
  let ok = 0;
  for (const card of itPresent) {
    const res = m.search(fn(card.it), 3);
    if (res[0]?.card.o === card.o) ok++;
  }
  itTop1 += ok; itTot += itPresent.length;
  console.log(`  ${label.padEnd(24)} ${((ok / itPresent.length) * 100).toFixed(0).padStart(4)}%`);
}
console.log(`\nITALIANO COMPLESSIVO ${((itTop1 / itTot) * 100).toFixed(0)}%`);

// Una carta scansionata in italiano non deve produrre due voci distinte.
const dup = m.search('Fulmine', 5);
const ids = new Set(dup.map((d) => d.card.o));
console.log(`\ncandidati per "Fulmine": ${dup.length} risultati, ${ids.size} carte diverse`
  + `${dup.length === ids.size ? ' (nessun doppione)' : ' <-- DOPPIONI'}`);

// ---------------------------------------------------------------------------
// Doppia faccia: la carta in mano mostra solo la faccia anteriore, quindi e'
// quella che si legge e si digita. Deve bastare a trovarla.
// ---------------------------------------------------------------------------
console.log(`\n=== carte a doppia faccia ===`);
const dfc = cards.filter((c: any) => c.n.includes(' // '));
console.log(`  nell indice: ${dfc.length.toLocaleString()}`);

// PRNG deterministico e campionamento, cosi' il risultato e' ripetibile.
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function sample<T>(arr: T[], n: number, rng: () => number): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(n, copy.length));
}

let frontOk = 0, backOk = 0, wholeOk = 0, provate = 0;
const rngD = mulberry32(9);
for (const card of sample(dfc, 300, rngD)) {
  const [front, back] = card.n.split(' // ');
  if (!front || !back) continue;
  provate++;
  if (m.search(front, 3)[0]?.card.o === card.o) frontOk++;
  if (m.search(back, 3)[0]?.card.o === card.o) backOk++;
  if (m.search(card.n, 3)[0]?.card.o === card.o) wholeOk++;
}
const pc = (x: number) => ((x / provate) * 100).toFixed(0) + '%';
console.log(`  su ${provate} campionate:`);
console.log(`    solo faccia anteriore : ${pc(frontOk)}`);
console.log(`    solo faccia posteriore: ${pc(backOk)}`);
console.log(`    nome intero           : ${pc(wholeOk)}`);

// Le facce italiane, quando ci sono.
const dfcIt = cards.filter((c: any) => c.it && c.it.includes(' // '));
if (dfcIt.length) {
  let itFront = 0, n = 0;
  for (const card of sample(dfcIt, 200, mulberry32(11))) {
    const front = card.it.split(' // ')[0];
    if (!front) continue;
    n++;
    if (m.search(front, 3)[0]?.card.o === card.o) itFront++;
  }
  console.log(`\n  doppie facce con nome italiano: ${dfcIt.length.toLocaleString()}`);
  console.log(`    faccia anteriore italiana: ${((itFront / n) * 100).toFixed(0)}% su ${n}`);
}
