import type { Card } from './types';
import { basicColor, isBasicLand, isCommander, playableUnder } from './engine/commander';
import { deckTotal, type BuiltDeck } from './engine/build';
import type { TagIndex } from './engine/tagindex';
import { restat, sectionOf } from './deck-edit';

export function emptyCommanderDeck(commander: Card, tags: TagIndex): BuiltDeck {
  if (!isCommander(commander)) throw new Error('Questa carta non può essere il comandante.');
  return restat({ commander, spells: [], lands: [], basics: [] }, tags);
}

export function copyLimit(card: Card): number {
  if (isBasicLand(card) || /a deck can have any number of cards named /i.test(card.x)) return 99;
  const match = card.x.match(/a deck can have up to (\w+) cards named /i);
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  return match ? Math.min(99, words[match[1].toLowerCase()] ?? (Number(match[1]) || 1)) : 1;
}

export function copiesInDeck(deck: BuiltDeck, card: Card): number {
  if (deck.commander.o === card.o) return 1;
  return deck.spells.filter(c => c.o === card.o).length + deck.lands.filter(c => c.o === card.o).length
    + deck.basics.filter(b => b.name === card.n).reduce((sum, b) => sum + b.count, 0);
}

export function additionError(deck: BuiltDeck, card: Card): string | null {
  if (!playableUnder(card, deck.commander)) return 'Non compatibile con il comandante o non legale in Commander.';
  if (deckTotal(deck) >= 100) return 'Il mazzo ha già 100 carte. Rimuovi una carta per aggiungerne un’altra.';
  if (copiesInDeck(deck, card) >= copyLimit(card)) return 'Hai raggiunto il limite di copie di questa carta.';
  if (isBasicLand(card) && !basicColor(card)) return 'Terra base non supportata dal catalogo.';
  return null;
}

/** Revalidate at mutation time, including rapid repeated clicks. */
export function addManualCard(deck: BuiltDeck, card: Card, tags: TagIndex): BuiltDeck {
  const error = additionError(deck, card);
  if (error) throw new Error(error);
  if (isBasicLand(card)) {
    const existing = deck.basics.find(b => b.name === card.n);
    const basics = existing ? deck.basics.map(b => b.name === card.n ? { ...b, count: b.count + 1 } : b)
      : [...deck.basics, { name: card.n, color: basicColor(card)!, count: 1 }];
    return restat({ ...deck, bracketTarget: deck.bracket.target, basics }, tags);
  }
  const section = sectionOf(card);
  return restat({ ...deck, bracketTarget: deck.bracket.target, [section]: [...deck[section], card] }, tags);
}

export function removeManualCard(deck: BuiltDeck, card: Card, tags: TagIndex): BuiltDeck {
  if (deck.commander.o === card.o) return deck;
  if (isBasicLand(card)) return restat({ ...deck, bracketTarget: deck.bracket.target,
    basics: deck.basics.map(b => b.name === card.n ? { ...b, count: b.count - 1 } : b).filter(b => b.count > 0),
  }, tags);
  const section = sectionOf(card);
  const index = deck[section].findIndex(c => c.o === card.o);
  if (index < 0) return deck;
  return restat({ ...deck, bracketTarget: deck.bracket.target,
    [section]: deck[section].filter((_, i) => i !== index),
  }, tags);
}

export function manaGroups(cards: Card[]) {
  return Array.from({ length: 8 }, (_, mana) => ({ mana, label: mana === 7 ? 'Mana 7+' : `Mana ${mana}`,
    cards: cards.filter(card => Math.min(7, Math.max(0, Math.floor(card.v))) === mana)
      .sort((a, b) => a.v - b.v || (a.it || a.n).localeCompare(b.it || b.n, 'it')),
  })).filter(group => group.cards.length);
}

export function cardQuantities(cards: Card[]) {
  const rows = new Map<string, { card: Card; count: number }>();
  for (const card of cards) {
    const existing = rows.get(card.o);
    if (existing) existing.count++;
    else rows.set(card.o, { card, count: 1 });
  }
  return [...rows.values()];
}
