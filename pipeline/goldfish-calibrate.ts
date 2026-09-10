// Misura la distribuzione del referto del goldfish su una collezione realistica,
// per fissare le soglie delle fasce con dei dati invece che a occhio.
//
// Uso: node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/goldfish-calibrate.ts [quanti]
//
// Non e' un test e non fa parte della suite: si rilancia quando si vuole
// rivedere le soglie, e il suo risultato sta scritto in engine/goldfish.ts.
// Le fasce del punteggio erano state fissate cosi', guardando dove cadono i
// valori veri invece di dividere la scala in parti uguali.

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Card } from '../app/src/types.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import { isLandCard, rankCommanders, type OwnedCard } from '../app/src/engine/commander.ts';
import { buildCommanderDeck } from '../app/src/engine/build.ts';
import { goldfish } from '../app/src/engine/goldfish.ts';

const HOW_MANY = Number(process.argv[2] ?? 120);

const { cards }: { cards: Card[] } = JSON.parse(gunzipSync(readFileSync('data/build/cards.json.gz')).toString());
const { tags, byCard } = JSON.parse(gunzipSync(readFileSync('data/build/tags.json.gz')).toString());
const tagIndex = new TagIndex(tags, byCard);
const byName = new Map(cards.map((c) => [c.n, c]));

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

// Una collezione sola, tanti comandanti: e' il caso vero dell'app, dove si
// classificano i comandanti che *questa* collezione regge. Misurare invece una
// collezione diversa per ogni comandante mescolerebbe due variabili.
const rng = mulberry32(90210);
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const nonLands = cards.filter((c) => !isLandCard(c));
const nonBasicLands = cards.filter((c) => isLandCard(c) && !BASICS.includes(c.n));
const collection: OwnedCard[] = [
  ...[...sample(nonLands, 2500, rng), ...sample(nonBasicLands, 40, rng)].map((c) => ({ card: c, qty: 1 })),
  ...BASICS.map((n) => ({ card: byName.get(n)!, qty: 40 })),
];

console.log(`collezione: ${collection.length} righe, ${nonLands.length ? '' : ''}`
  + `${collection.filter((o) => isLandCard(o.card)).length} terre`);

const options = rankCommanders(collection, tagIndex, { assumeBasics: true })
  .filter((o) => o.buildable)
  .slice(0, HOW_MANY);
console.log(`comandanti costruibili misurati: ${options.length}\n`);

interface Row {
  name: string;
  colors: number;
  never: number;
  mulligan: number;
  cmdTurn: number | null;
  stuckOnMana: number;
}
const rows: Row[] = [];

for (const [i, o] of options.entries()) {
  const deck = buildCommanderDeck(collection, o.commander, tagIndex, { assumeBasics: true });
  const r = goldfish(deck, tagIndex, { games: 400, seed: 99 });
  rows.push({
    name: o.commander.n,
    colors: [1, 2, 4, 8, 16].filter((b) => o.commander.i & b).length,
    never: r.commander.never,
    mulligan: r.mulliganRate,
    cmdTurn: r.commander.median,
    stuckOnMana: r.stuckOnMana,
  });
  if ((i + 1) % 20 === 0) process.stdout.write(`  ${i + 1}/${options.length}\n`);
}

const quantile = (xs: number[], q: number) => {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

const report = (label: string, values: number[]) => {
  console.log(`\n${label}`);
  console.log(`  min ${quantile(values, 0)}  q1 ${quantile(values, 0.25)}`
    + `  mediana ${quantile(values, 0.5)}  q3 ${quantile(values, 0.75)}`
    + `  p90 ${quantile(values, 0.9)}  max ${quantile(values, 1)}`);
};

report('comandante mai lanciato entro sei turni (%)', rows.map((r) => r.never));
report('mulligan (%)', rows.map((r) => r.mulligan));
report('turni fermi per mana (%)', rows.map((r) => r.stuckOnMana));

console.log('\ncomandante mai lanciato, per numero di colori:');
for (let n = 1; n <= 5; n++) {
  const group = rows.filter((r) => r.colors === n);
  if (!group.length) continue;
  const v = group.map((r) => r.never);
  console.log(`  ${n} color${n === 1 ? 'e' : 'i'} (${group.length} mazzi):`
    + ` mediana ${quantile(v, 0.5)}%  q1 ${quantile(v, 0.25)}%  q3 ${quantile(v, 0.75)}%`);
}

const worst = rows.slice().sort((a, b) => b.never - a.never).slice(0, 5);
const best = rows.slice().sort((a, b) => a.never - b.never).slice(0, 5);
console.log('\npeggiori:', worst.map((r) => `${r.name} ${r.never}%`).join(', '));
console.log('migliori:', best.map((r) => `${r.name} ${r.never}%`).join(', '));
