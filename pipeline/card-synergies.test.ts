import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { suggestCardSynergies } from '../app/src/engine/card-synergies.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import type { Card } from '../app/src/types.ts';

const readCatalog = (name: string) => JSON.parse(gunzipSync(readFileSync(`data/${name}.json.gz`)).toString());
const cards: Card[] = readCatalog('cards').cards;
const data = readCatalog('tags');
const tags = new TagIndex(data.tags, data.byCard);
const byName = (name: string) => {
  const card = cards.find(c => c.n === name);
  assert.ok(card, name);
  return card;
};
const spider = byName('Spider-Man 2099');
const candidates = ['Spider-Punk', 'Spider-Mobile', 'Wall Crawl', 'Return of the Wildspeaker',
  'Mikaeus, the Unhallowed', 'Think Twice'].map(byName);
const results = await suggestCardSynergies(spider, candidates, tags, new Map(), candidates.length);
assert.deepEqual(results.map(r => r.card.n).sort(), ['Spider-Mobile', 'Spider-Punk', 'Think Twice']);
assert.match(results[0].reason, /fuori della mano/);

// Isolate the tribal rule from Commander color and format restrictions.
const human = { ...spider, t: 'Creature — Human', x: '' };
assert.deepEqual(await suggestCardSynergies(human, candidates, tags, new Map()), []);
console.log('PASS: Spider-Man 2099, Commander identity, Flashback, Spider bonuses and non-Human exclusions.');

async function checkPartners(selected: string, expected: string[], excluded: string[]) {
  const pool = [...expected, ...excluded].map(byName);
  const matches = await suggestCardSynergies(byName(selected), pool, tags, new Map(), pool.length);
  assert.deepEqual(matches.map(row => row.card.n).sort(), [...expected].sort(), selected);
  return matches;
}

await checkPartners('Prince Imrahil the Fair', ['Consider', 'Mind Stone'], ['Faithless Looting', 'Phial of Galadriel']);
await checkPartners('Gimli, Mournful Avenger', ['Siege-Gang Commander'], ['Mind Stone']);
await checkPartners('Gandalf, Spark Starter', ["Conjurer's Closet", 'Panharmonicon'], ['Ephemerate']);
await checkPartners('Gandalf the Grey', ['Consider', 'Blasphemous Act'], ['Reanimate']);
await checkPartners('Guttersnipe', ['Consider', 'Reanimate'], ['Island']);
await checkPartners('Lunar Mystic', ['Consider'], ['Reanimate']);
await checkPartners('Spellweaver Volute', ['Reanimate'], ['Consider']);
const faramir = await checkPartners('Faramir, Field Commander',
  ['Phial of Galadriel', 'Psychosis Crawler', "Gideon's Memorial"], []);
assert.match(faramir.find(row => row.card.n === 'Phial of Galadriel')!.reason, /mano vuota/);
console.log('PASS: second draw, empty-hand replacement, sacrifice, blink, tokens and spell types across eight more cards.');
