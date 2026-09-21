import assert from 'node:assert/strict';
import { collectionExpansions, matchesCollectionFilters as matches, restoreRemoved } from '../app/src/collection-filters.ts';
import type { Card } from '../app/src/types.ts';
const card = (c: number, v: number, l = 1): Card => ({ o: 'x', n: 'X', s: 'abc', m: '', v, t: 'Creature', x: '', c, i: 8, l, r: 0 });
assert(matches(card(10, 2), ['R'], null, null));
assert(matches(card(2, 2), ['R', 'U'], null, null));
assert(!matches(card(16, 2), ['R', 'U'], null, null));
assert(matches(card(0, 0), ['C'], '0', 'commander'));
assert(!matches(card(8, 0), ['C'], null, null));
assert(matches(card(8, 7), [], '7+', null));
assert(matches(card(8, 12), [], '7+', null));
assert(!matches(card(8, 6), [], '7+', null));
assert(!matches(card(8, 2), ['R'], '1', 'commander'));
assert(!matches(card(8, 1, 2), ['R'], '1', 'commander'));
assert(matches(card(8, 1, 2), ['R'], '1', 'modern'));
const expansionCard = { ...card(8, 1, 2), set: 'tst', setName: 'Test Set' };
assert(matches(expansionCard, ['R'], '1', 'modern', 'tst'));
assert(!matches(expansionCard, ['R'], '1', 'modern', 'other'));
assert(!matches(expansionCard, ['U'], '1', 'modern', 'tst'));
assert(matches(card(0, 0), [], null, null, ''));
assert(!matches(card(0, 0), [], null, null, 'tst'));
assert(matches(expansionCard, [], null, null, null));
assert.deepEqual(collectionExpansions([
  { card: expansionCard, owned: { o: 'a', qty: 2, foil: 0, addedAt: 0 } },
  { card: { ...expansionCard, o: 'b' }, owned: { o: 'b', qty: 3, foil: 1, addedAt: 0 } },
  { card: card(0, 0), owned: { o: 'x', qty: 1, foil: 0, addedAt: 0 } },
]), [
  { key: '', label: 'Espansione non disponibile', count: 1 },
  { key: 'tst', label: 'Test Set (TST)', count: 5 },
]);
assert.deepEqual(collectionExpansions([]), []);
const removed = { o: 'x', qty: 1, foil: 1, addedAt: 10 };
assert.deepEqual(restoreRemoved(removed), removed);
assert.notEqual(restoreRemoved(removed), removed);
const current = { o: 'x', qty: 3, foil: 1, addedAt: 99 };
assert.deepEqual(restoreRemoved(removed, current), { o: 'x', qty: 4, foil: 2, addedAt: 99 });
assert.equal(current.qty, 3);
assert.equal(removed.qty, 1);
console.log('PASS: collection filters, expansion counts and missing metadata, combined filters, undo preserving foil and new copies.');
