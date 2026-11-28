import type { Card } from './types';
import { THEMES } from './engine/cube';
import { commanderThemeNotes } from './engine/theme';
import {
  BRACKET_RULES, COMBO_CAVEAT, DECK_SIZE, ROLES, TagIndex, cardScore, classifyBracket,
  deckTotal, isBasicLand, isLandCard, roleTargetFor, synergyCtx,
  type Bracket, type BuiltDeck, type Role,
} from './engine';

/**
 * Modifica a mano di un mazzo gia' costruito.
 *
 * Le statistiche non si aggiornano da sole: curva, ruoli e media sono derivate
 * dalle carte, e vanno ricalcolate a ogni scambio. Farlo qui, in una funzione
 * pura, evita che la schermata mostri la curva di un mazzo che non esiste piu'.
 */

export interface DeckParts {
  themeId?: string;
  commander: Card;
  spells: Card[];
  lands: Card[];
  basics: BuiltDeck['basics'];
  poolSize?: number;
  /** Note che non dipendono dalle carte (indice incompleto, avvisi dell'AI). */
  keep?: string[];
  /**
   * Il bracket a cui il mazzo puntava, quando ne aveva uno. Si chiama diverso
   * dal campo `bracket` di BuiltDeck apposta: quello e' il referto calcolato,
   * questo la richiesta di partenza, e confonderli significherebbe passare un
   * oggetto dove serve un numero a ogni spread di un mazzo gia' costruito.
   */
  bracketTarget?: Bracket;
}

/** Ricalcola tutto quello che dipende dalle carte. Non tocca la selezione. */
export function restat(parts: DeckParts, tags: TagIndex): BuiltDeck {
  const { commander, spells, lands, basics } = parts;

  const curve = new Array(8).fill(0);
  for (const c of spells) curve[Math.min(7, Math.max(0, Math.round(c.v)))]++;
  const avgMv = spells.length ? spells.reduce((a, c) => a + c.v, 0) / spells.length : 0;

  const roleTarget = roleTargetFor(parts.bracketTarget, commander);
  const roles = Object.fromEntries(ROLES.map((role) => {
    let got = 0;
    for (const c of spells) if (tags.rolesOf(c.o).has(role)) got++;
    return [role, { got, target: roleTarget[role] }];
  })) as BuiltDeck['roles'];

  const notes = [...(parts.keep ?? [])];
  const theme = THEMES.find(t => t.id === parts.themeId);
  if (theme) notes.push(...commanderThemeNotes(theme, [commander, ...spells, ...lands]));
  for (const role of ROLES) {
    const { got, target } = roles[role];
    if (target && got < target) notes.push(`${role}: ${got}/${target} - sotto obiettivo`);
  }

  // Il bracket si ricalcola sulle carte, come tutto il resto: togliere a mano
  // l'unico Game Changer deve far scendere l'etichetta subito, altrimenti la
  // schermata mostrerebbe il bracket di un mazzo che non esiste piu'.
  const bracket = classifyBracket([commander, ...spells, ...lands], tags, parts.bracketTarget);
  if (parts.bracketTarget !== undefined) {
    notes.push(`bracket ${parts.bracketTarget} (${BRACKET_RULES[parts.bracketTarget].name}): ${COMBO_CAVEAT}`);
    for (const violation of bracket.violations) notes.push(violation);
  }

  const deck: BuiltDeck = {
    ...(theme ? { themeId: theme.id } : {}),
    commander, spells, lands, basics, roles, bracket, curve, avgMv,
    // Le fonti di mana le calcola solo il costruttore, che conosce il pool
    // intero. Dopo una modifica a mano sarebbero un numero stantio, e un
    // numero stantio e' peggio di nessun numero.
    sources: {}, score: 0, poolSize: parts.poolSize ?? 0, notes,
  };

  const total = deckTotal(deck);
  if (total !== DECK_SIZE) {
    const gap = DECK_SIZE - total;
    notes.push(gap > 0
      ? `mazzo incompleto: ${total}/100, manca${gap === 1 ? ' 1 carta' : `no ${gap} carte`}`
      : `mazzo oltre le 100 carte: ${total}/100`);
  }
  return deck;
}

/** Se una carta va nella sezione magie o nella sezione terre del mazzo. */
export const sectionOf = (c: Card): 'spells' | 'lands' => (isLandCard(c) ? 'lands' : 'spells');

export interface Alternative {
  card: Card;
  score: number;
  /** Ruoli in comune con la carta che sostituirebbe: sono la ragione dello scambio. */
  shared: Role[];
}

/**
 * Le carte che potrebbero prendere il posto di questa.
 *
 * Ordinate per punteggio, ma con le carte che coprono gli stessi ruoli davanti:
 * sostituire una rimozione con una bomba da otto mana alza il punteggio e
 * peggiora il mazzo, e chi sceglie deve vedere prima gli scambi alla pari.
 */
export function alternativesFor(
  target: Card,
  deck: BuiltDeck,
  pool: Card[],
  tags: TagIndex,
  limit = 12,
): Alternative[] {
  const ctx = synergyCtx(tags, deck.commander);
  const inDeck = new Set([deck.commander.o, ...deck.spells.map((c) => c.o), ...deck.lands.map((c) => c.o)]);
  const wantLand = sectionOf(target) === 'lands';
  const targetRoles = tags.rolesOf(target.o);

  return pool
    .filter((c) => !inDeck.has(c.o) && !isBasicLand(c) && (sectionOf(c) === 'lands') === wantLand)
    .map((card) => {
      const shared = [...tags.rolesOf(card.o)].filter((r) => targetRoles.has(r));
      return { card, score: cardScore(ctx, card), shared };
    })
    .sort((a, b) => (b.shared.length ? 1 : 0) - (a.shared.length ? 1 : 0) || b.score - a.score)
    .slice(0, limit);
}

/** Toglie una carta dal mazzo. Il totale scende: e' l'utente a decidere se riempirlo. */
export function removeCard(deck: BuiltDeck, card: Card, tags: TagIndex): BuiltDeck {
  const section = sectionOf(card);
  return restat({
    ...deck,
    bracketTarget: deck.bracket.target,
    [section]: deck[section].filter((c) => c.o !== card.o),
  } as DeckParts, tags);
}

/** Sostituisce una carta con un'altra, nella stessa posizione della lista. */
export function replaceCard(deck: BuiltDeck, out: Card, into: Card, tags: TagIndex): BuiltDeck {
  const section = sectionOf(out);
  const list = deck[section].slice();
  const at = list.findIndex((c) => c.o === out.o);
  if (at < 0) return deck;
  // Una carta gia' nel mazzo non puo' rientrare: Commander e' singleton.
  if (deck.spells.some((c) => c.o === into.o) || deck.lands.some((c) => c.o === into.o)) return deck;

  if (sectionOf(into) === section) {
    list[at] = into;
    return restat({ ...deck, bracketTarget: deck.bracket.target, [section]: list } as DeckParts, tags);
  }
  // Scambio fra sezioni diverse: si toglie di qua e si aggiunge di la'.
  list.splice(at, 1);
  const other = sectionOf(into);
  return restat({
    ...deck, bracketTarget: deck.bracket.target,
    [section]: list, [other]: [...deck[other], into],
  } as DeckParts, tags);
}

/** Aggiunge una carta nella sua sezione. Usata per riempire uno slot lasciato libero. */
export function addCard(deck: BuiltDeck, card: Card, tags: TagIndex): BuiltDeck {
  if (deck.spells.some((c) => c.o === card.o) || deck.lands.some((c) => c.o === card.o)) return deck;
  const section = sectionOf(card);
  return restat({
    ...deck, bracketTarget: deck.bracket.target, [section]: [...deck[section], card],
  } as DeckParts, tags);
}

/** Cambia il numero di copie di una terra base. Zero la toglie dalla lista. */
export function setBasicCount(deck: BuiltDeck, name: string, count: number, tags: TagIndex): BuiltDeck {
  const n = Math.max(0, Math.min(99, Math.round(count)));
  const basics = deck.basics
    .map((b) => (b.name === name ? { ...b, count: n } : b))
    .filter((b) => b.count > 0);
  return restat({ ...deck, bracketTarget: deck.bracket.target, basics }, tags);
}
