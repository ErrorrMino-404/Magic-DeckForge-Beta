import assert from 'node:assert/strict';
import type { Card } from '../app/src/types.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import { buildCommanderDeck, deckTotal } from '../app/src/engine/build.ts';
import { isLandCard, rankCommanders, type OwnedCard } from '../app/src/engine/commander.ts';

const tags = new TagIndex([], {});

function card(overrides: Partial<Card> = {}): Card {
  return {
    o: 'card', n: 'Card', s: 'aaaaa', m: '{1}', v: 1, t: 'Sorcery', x: '',
    c: 0, i: 0, l: 1, r: 0, ...overrides,
  };
}

const commander = card({
  o: 'commander', n: 'Owned Commander', m: '{2}{W}', v: 3,
  t: 'Legendary Creature - Human', c: 1, i: 1,
});
const colorlessCommander = card({
  o: 'colorless-commander', n: 'Owned Colorless Commander', m: '{5}', v: 5,
  t: 'Legendary Creature - Artifact', c: 0, i: 0,
});

function spells(prefix: string, count: number, identity = 1): OwnedCard[] {
  return Array.from({ length: count }, (_, index) => ({
    card: card({ o: `${prefix}-${index}`, n: `${prefix} ${index}`, m: '{W}', v: 1, i: identity, c: identity }),
    qty: 1,
  }));
}

const plains = card({ o: 'plains', n: 'Plains', m: '', v: 0, t: 'Basic Land - Plains', i: 1, p: 1 });
const snowPlains = card({ o: 'snow-plains', n: 'Snow-Covered Plains', m: '', v: 0, t: 'Basic Snow Land - Plains', i: 1, p: 1 });
const wastes = card({ o: 'wastes', n: 'Wastes', m: '', v: 0, t: 'Basic Land - Wastes', i: 0, p: 0 });

// A spell-only inventory must stay incomplete instead of receiving fictional basics.
{
  const owned = [{ card: commander, qty: 1 }, ...spells('spell-only', 60)];
  const deck = buildCommanderDeck(owned, commander, tags);
  assert.equal(deckTotal(deck), 61);
  assert.equal(deck.basics.length, 0);
  assert.equal(rankCommanders(owned, tags)[0].buildable, false);
  assert.ok(deck.notes.some((note) => note.startsWith('mazzo incompleto: 61/100')));
}

// The requested commander must be both owned and Commander-legal.
{
  assert.throws(() => buildCommanderDeck(spells('not-owned', 60), commander, tags), /posseduto e legale/);
  assert.throws(() => buildCommanderDeck([{ card: card({ o: 'illegal', t: 'Creature' }), qty: 1 }], card({ o: 'illegal', t: 'Creature' }), tags), /posseduto e legale/);
}

// Invalid collection rows cannot create spells or basic-land capacity.
{
  const owned = [
    { card: commander, qty: 1 },
    ...spells('zero-qty', 60),
    { card: plains, qty: 0 },
    { card: snowPlains, qty: 1.5 },
  ];
  const deck = buildCommanderDeck(owned, commander, tags);
  assert.equal(deckTotal(deck), 61);
  assert.equal(deck.basics.length, 0);
}

// Actual basic quantities, including Snow-Covered variants, complete a legal 100-card deck.
{
  const owned = [
    { card: commander, qty: 1 },
    ...spells('white-spell', 60),
    { card: plains, qty: 24 },
    { card: snowPlains, qty: 15 },
  ];
  const deck = buildCommanderDeck(owned, commander, tags);
  assert.equal(deckTotal(deck), 100);
  assert.equal(deck.spells.length, 60);
  assert.equal(deck.basics.reduce((sum, basic) => sum + basic.count, 0), 39);
  assert.equal(rankCommanders(owned, tags)[0].buildable, true);
  const available = new Map([[plains.n, 24], [snowPlains.n, 15]]);
  for (const basic of deck.basics) assert.ok(basic.count <= (available.get(basic.name) ?? 0));
  assert.equal(deck.avgMv, deck.spells.reduce((sum, spell) => sum + spell.v, 0) / deck.spells.length);
  assert.ok(Number.isFinite(deck.score));
}

// Wastes is inventory-backed too; it is not an unlimited colorless fallback.
{
  const owned = [
    { card: colorlessCommander, qty: 1 },
    ...spells('artifact-spell', 60, 0),
    { card: wastes, qty: 39 },
  ];
  const deck = buildCommanderDeck(owned, colorlessCommander, tags);
  assert.equal(deckTotal(deck), 100);
  assert.deepEqual(deck.basics, [{ name: 'Wastes', color: 'C', count: 39 }]);
}

assert.equal(isLandCard(card({ t: 'Sorcery // Land' })), false);
console.log('owned engine regressions passed');
