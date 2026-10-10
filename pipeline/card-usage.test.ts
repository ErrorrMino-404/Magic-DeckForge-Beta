import assert from 'node:assert/strict';
import { deckCardCount, decksForCard, deckMembershipCounts } from '../app/src/card-usage.ts';
import type { SavedDeck } from '../app/src/types.ts';

const deck: SavedDeck = {
  id: 'one', name: 'Shared deck', format: 'commander', commander: 'commander',
  spells: ['spell', 'spell'], lands: ['land'],
  basics: [{ name: 'Plains', color: 'W', count: 7 }, { name: 'Snow-Covered Plains', color: 'W', count: 3 }],
  createdAt: 0, updatedAt: 0,
};
assert.equal(deckCardCount(deck, { o: 'commander', n: 'Commander' }), 1);
assert.equal(deckCardCount(deck, { o: 'spell', n: 'Spell' }), 2);
assert.equal(deckCardCount(deck, { o: 'land', n: 'Land' }), 1);
assert.equal(deckCardCount(deck, { o: 'plains-oracle', n: 'Plains' }), 7);
assert.equal(deckCardCount(deck, { o: 'snow-oracle', n: 'Snow-Covered Plains' }), 3);
assert.equal(deckCardCount(deck, { o: 'absent', n: 'Island' }), 0);
const decks = [deck, { ...deck, id: 'two', commander: 'spell', spells: [] }];
assert.deepEqual(decksForCard(decks, { o: 'spell', n: 'Spell' }).map(({ deck, count, commander }) => [deck.id, count, commander]),
  [['one', 2, false], ['two', 1, true]]);
assert.deepEqual(decksForCard([], { o: 'spell', n: 'Spell' }), []);
const counts = deckMembershipCounts(decks, [{ o: 'spell', n: 'Spell' }, { o: 'plains-oracle', n: 'Plains' }]);
assert.equal(counts.get('spell'), 2, 'Repeated copies count as one deck per badge');
assert.equal(counts.get('plains-oracle'), 2, 'Basic lands also receive membership badges');
assert.equal(counts.get('absent'), undefined);
console.log('PASS: shared membership, commander, quantities, basic lands, snow lands, absent cards.');
