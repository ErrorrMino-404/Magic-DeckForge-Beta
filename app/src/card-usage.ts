import type { Card, SavedDeck } from './types';

/** Basic lands are stored by English name, other cards by Oracle ID. */
export function deckCardCount(deck: Pick<SavedDeck, 'commander' | 'spells' | 'lands' | 'basics'>, card: Pick<Card, 'o' | 'n'>): number {
  return Number(deck.commander === card.o)
    + deck.spells.filter(id => id === card.o).length
    + deck.lands.filter(id => id === card.o).length
    + deck.basics.filter(basic => basic.name === card.n).reduce((sum, basic) => sum + basic.count, 0);
}

export function decksForCard(decks: SavedDeck[], card: Pick<Card, 'o' | 'n'>) {
  return decks.map(deck => ({ deck, count: deckCardCount(deck, card), commander: deck.commander === card.o }))
    .filter(usage => usage.count > 0);
}

/** Build collection badges in one pass, rather than scanning every deck per row. */
export function deckMembershipCounts(decks: SavedDeck[], cards: Pick<Card, 'o' | 'n'>[]) {
  const names = new Map(cards.map(card => [card.n, card.o]));
  const counts = new Map<string, number>();
  for (const deck of decks) {
    const ids = new Set([deck.commander, ...deck.spells, ...deck.lands]);
    for (const basic of deck.basics) {
      const id = names.get(basic.name);
      if (id && basic.count > 0) ids.add(id);
    }
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}
