// Run from repository root:
// node --experimental-transform-types --loader ./pipeline/ts-extension-loader.mjs pipeline/archetypes.test.ts
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card, TagDef } from '../app/src/types.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import { ARCHETYPES, classifyCommander, classifyDeck, cardArchetypeScore } from '../app/src/engine/archetypes.ts';

const { cards }: { cards: Card[] } = JSON.parse(gunzipSync(readFileSync('data/build/cards.json.gz')).toString());
const { tags, byCard }: { tags: TagDef[]; byCard: Record<string, number[]> } =
  JSON.parse(gunzipSync(readFileSync('data/build/tags.json.gz')).toString());
const index = new TagIndex(tags, byCard);
function card(name: string): Card {
  const found = cards.find((c) => c.n === name);
  assert.ok(found, `Missing catalog fixture: ${name}`);
  return found;
}

test('every archetype tag exists in the local catalog', () => {
  for (const def of ARCHETYPES) for (const slug of Object.keys(def.tags)) {
    assert.ok(index.knowsSlug(slug), `${def.key}: ${slug}`);
  }
});

test('Uril and Brago retain their primary archetypes', () => {
  assert.equal(classifyCommander(index, card('Uril, the Miststalker')).matches[0]?.key, 'voltron');
  assert.equal(classifyCommander(index, card('Brago, King Eternal')).matches[0]?.key, 'blink');
});

test('a complete deck without Vampires does not inherit Edgar\'s tribe', () => {
  const commander = card('Edgar Markov');
  const creatures = cards.filter((c) => /\bCreature\b/.test(c.t)
    && !/Vampire/i.test(c.t + c.x) && (c.i & ~commander.i) === 0 && (c.l & 1) !== 0).slice(0, 30);
  assert.equal(creatures.length, 30);
  const rest = [...creatures, ...Array.from({ length: 69 }, () => card('Plains'))];
  assert.equal(classifyDeck(index, commander, rest).tribe, null);
});

test('a deck without creatures does not inherit the commander tribe', () => {
  const edgar = card('Edgar Markov');
  assert.equal(classifyDeck(index, edgar, Array(99).fill(card('Plains'))).tribe, null);
  assert.equal(classifyDeck(index, edgar, []).tribe, null);
  assert.equal(classifyCommander(index, edgar).tribe, 'Vampire');
});

test('a deck with Vampire support retains the tribe', () => {
  const vampires = cards.filter((c) => /\bCreature\b/.test(c.t) && /\bVampire\b/.test(c.t)
    && c.n !== 'Edgar Markov').slice(0, 8);
  assert.equal(vampires.length, 8);
  assert.equal(classifyDeck(index, card('Edgar Markov'), vampires).tribe, 'Vampire');
});

for (const name of ['Grand Arbiter Augustin IV', 'Thalia, Guardian of Thraben']) {
  test(`${name}'s spell tax is recognized by the Stax filter`, () => {
    assert.ok(classifyCommander(index, card(name)).matches.some((m) => m.key === 'stax'));
  });
}

test('adding a relevant tag cannot reduce archetype confidence', () => {
  const uril = card('Uril, the Miststalker');
  const def = ARCHETYPES.find((a) => a.key === 'voltron')!;
  const added = index.idOf('gains-hexproof');
  assert.notEqual(added, undefined);
  assert.ok(!index.has(uril.o, 'gains-hexproof'));
  // Both variants share exactly the same IDF corpus. This is a scoring
  // perturbation, not a recommendation to change Uril's catalog tags.
  const augmented = new TagIndex(tags, { ...byCard,
    auditBefore: [...byCard[uril.o]], auditAfter: [...byCard[uril.o], added!],
  });
  const before = cardArchetypeScore(augmented, { ...uril, o: 'auditBefore' }, def);
  const after = cardArchetypeScore(augmented, { ...uril, o: 'auditAfter' }, def);
  assert.ok(after >= before, `confidence decreased: ${before} -> ${after}`);
});

test('self taxes and temporary taxes alone do not imply Stax', () => {
  const def = ARCHETYPES.find((a) => a.key === 'stax')!;
  for (const name of ['Alabaster Leech', 'Geist-Fueled Scarecrow', 'Soul Partition', 'Tax Collector']) {
    assert.ok(cardArchetypeScore(index, card(name), def) < 0.15, name);
  }
});
