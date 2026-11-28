import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createCardSearch } from '../app/src/card-search.ts';
import type { Card, TagDef } from '../app/src/types.ts';

// Senza argomenti verifica il catalogo versionato. Per i dati locali della PWA
// si può passare app/public/data come primo argomento dalla radice del repo.
const directory = process.argv[2] ?? 'data';
function readCatalog(file: string) {
  return JSON.parse(gunzipSync(readFileSync(`${directory}/${file}.json.gz`)).toString('utf8'));
}
const { cards }: { cards: Card[] } = readCatalog('cards');
const { tags, byCard }: { tags: TagDef[]; byCard: Record<string, number[]> } = readCatalog('tags');
const names = new Set(cards.map(card => card.n));
const tagsOf = (id: string) => (byCard[id] ?? []).map(index => tags[index]);

// Query, carte che devono comparire, carte simili da escludere.
const cases: [string, string[], string[]][] = [
  ['  fUlMiNe  ', ['Lightning Bolt'], ['Shock']],
  ['SKY   SUMMONER', ['Talrand, Sky Summoner'], ['Counterspell']],
  ['mi serve pescare carte', ['Divination', 'Opt'], ['Swamp']],
  ['pesca 2 carte', ['Divination', 'Catalog'], ['Opt', 'River Hoopoe']],
  ['pescare due carte', ['Divination'], ['River Hoopoe', 'Illuminated Folio', 'Spare Supplies']],
  ['draw two cards', ['Divination'], ['Opt', 'River Hoopoe']],
  ['distruggere artefatti', ['Abrade'], ['Doom Blade']],
  ['distruggere tutte le creature', ['Wrath of God'], ['Doom Blade']],
  ['neutralizzare magie', ['Counterspell'], ['Wrath of God']],
  ['creare pedine Goblin', ['Dragon Fodder'], ['Raise the Alarm']],
  ['creare pedine Soldato', ['Raise the Alarm'], ['Dragon Fodder']],
  ['esiliare una creatura', ['Swords to Plowshares'], ['Unsummon']],
  ['rimbalzare una creatura', ['Unsummon'], ['Doom Blade']],
  ['ramp', ['Sol Ring'], ['Forest']],
  ['produrre mana verde', ['Forest', 'Birds of Paradise'], ['Island', 'Sol Ring']],
  ['produrre mana incolore', ['Sol Ring'], ['Forest', 'Birds of Paradise']],
  ['creature con volare', ['Birds of Paradise'], ['Levitation']],
  ['guadagnare punti vita', ['Healing Salve'], ['Opt']],
  ['sacrificare una creatura', ['Viscera Seer'], ['Swamp']],
  ['infliggere 3 danni', ['Lightning Bolt'], ['Shock']],
];

for (const [query, included, excluded] of cases) {
  const results = new Set(cards.filter(createCardSearch(query, tagsOf)).map(card => card.n));
  for (const name of [...included, ...excluded]) assert(names.has(name), `Carta di controllo assente: ${name}`);
  for (const name of included) assert(results.has(name), `«${query}» deve includere ${name}`);
  for (const name of excluded) assert(!results.has(name), `«${query}» deve escludere ${name}`);
}
assert.equal(cards.filter(createCardSearch('zzxxqqvv', tagsOf)).length, 0);
assert.equal(cards.filter(createCardSearch('   ', tagsOf)).length, cards.length);
console.log(`PASS: ${cases.length + 2} casi di ricerca su ${cards.length} carte (${directory}).`);
