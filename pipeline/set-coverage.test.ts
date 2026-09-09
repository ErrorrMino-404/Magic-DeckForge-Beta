// Copertura di un set: l'indice locale contiene tutte le carte? Hanno il nome
// italiano? Il matcher le riconosce? Uso: ... pipeline/set-coverage.test.ts hob
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NameMatcher } from '../app/src/matcher.ts';
import type { Card } from '../app/src/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HEAD = { 'User-Agent': 'MTGDeckForge/0.1', Accept: 'application/json' };
const SET = (process.argv[2] ?? 'hob').toLowerCase();

/** Scarica tutte le pagine di una ricerca Scryfall, rispettando il rate limit. */
async function searchAll(q: string): Promise<any[]> {
  const out: any[] = [];
  let url: string | null =
    `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=prints&include_multilingual=true`;
  while (url) {
    const r: Response = await fetch(url, { headers: HEAD });
    if (!r.ok) { if (r.status === 404) break; throw new Error(`HTTP ${r.status} su ${q}`); }
    const j: any = await r.json();
    out.push(...(j.data ?? []));
    url = j.has_more ? j.next_page : null;
    await new Promise((ok) => setTimeout(ok, 110));
  }
  return out;
}

const { cards }: { cards: Card[] } = JSON.parse(
  gunzipSync(readFileSync(join(ROOT, 'data/build/cards.json.gz'))).toString());
const byOracle = new Map(cards.map((c) => [c.o, c]));

const m = new NameMatcher();
m.build(cards);

console.log(`Set "${SET.toUpperCase()}" — confronto Scryfall contro l'indice locale\n`);

const en = await searchAll(`set:${SET} lang:en`);
const it = await searchAll(`set:${SET} lang:it`);

// unique=prints puo' ripetere lo stesso oracle: raggruppiamo.
const enByOracle = new Map<string, any>();
for (const c of en) if (c.oracle_id && !enByOracle.has(c.oracle_id)) enByOracle.set(c.oracle_id, c);
const itByOracle = new Map<string, string>();
for (const c of it) {
  const printed = c.printed_name ?? c.card_faces?.map((f: any) => f.printed_name).filter(Boolean).join(' // ');
  if (c.oracle_id && printed && !itByOracle.has(c.oracle_id)) itByOracle.set(c.oracle_id, printed);
}

console.log(`  su Scryfall: ${enByOracle.size} carte distinte in inglese, ${itByOracle.size} con nome italiano`);

const missing: string[] = [];
const noItalian: string[] = [];
let present = 0;
for (const [oracle, c] of enByOracle) {
  const local = byOracle.get(oracle);
  if (!local) { missing.push(c.name); continue; }
  present++;
  if (itByOracle.has(oracle) && !local.it) noItalian.push(c.name);
}

console.log(`  nel mio indice: ${present}/${enByOracle.size}`);
console.log(`  mancanti: ${missing.length}`);
if (missing.length) console.log('    ' + missing.slice(0, 15).join('\n    ') + (missing.length > 15 ? `\n    ...e altre ${missing.length - 15}` : ''));
console.log(`  presenti ma senza nome italiano pur avendolo su Scryfall: ${noItalian.length}`);
if (noItalian.length) console.log('    ' + noItalian.slice(0, 15).join('\n    '));

// Il matcher riconosce i nomi italiani di questo set?
console.log(`\n  --- matcher sui nomi italiani del set ---`);
let ok = 0, tested = 0;
const wrong: string[] = [];
for (const [oracle, printed] of itByOracle) {
  if (!byOracle.has(oracle)) continue;
  tested++;
  const hit = m.search(printed, 1)[0];
  if (hit?.card.o === oracle) ok++;
  else wrong.push(`${printed}  ->  ${hit ? hit.matched : 'nessun risultato'}`);
}
console.log(`  riconosciuti: ${ok}/${tested}`);
if (wrong.length) console.log('    ' + wrong.slice(0, 12).join('\n    '));

// E in inglese, per confronto?
let okEn = 0, testedEn = 0;
for (const [oracle, c] of enByOracle) {
  if (!byOracle.has(oracle)) continue;
  testedEn++;
  if (m.search(c.name, 1)[0]?.card.o === oracle) okEn++;
}
console.log(`  stessi nomi in inglese: ${okEn}/${testedEn}`);
