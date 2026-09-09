import type { Card } from './types';

/**
 * Tipo e tribu' di una carta, ricavati dalla type line.
 *
 * L'indice tiene la type line in inglese: e' l'unica forma che Scryfall
 * garantisce su ogni stampa, mentre quella tradotta esiste solo per le carte
 * effettivamente stampate in italiano. Traduciamo noi le etichette, che sono
 * una manciata e non cambiano mai.
 */

export type CardType =
  | 'creature' | 'instant' | 'sorcery' | 'enchantment'
  | 'artifact' | 'planeswalker' | 'battle' | 'land' | 'other';

export const TYPE_LABEL: Record<CardType, string> = {
  creature: 'Creature',
  instant: 'Istantanei',
  sorcery: 'Stregonerie',
  enchantment: 'Incantesimi',
  artifact: 'Artefatti',
  planeswalker: 'Planeswalker',
  battle: 'Battaglie',
  land: 'Terre',
  other: 'Altro',
};

/** L'ordine in cui i giocatori si aspettano di vedere i tipi in una lista. */
export const TYPE_ORDER: CardType[] = [
  'creature', 'planeswalker', 'instant', 'sorcery',
  'enchantment', 'artifact', 'battle', 'land', 'other',
];

/** Solo la faccia anteriore: una doppia-faccia si gioca per quella. */
export const frontFace = (c: Card): string => c.t.split(' // ')[0];

/**
 * Tipo principale: quello che decide COME si gioca la carta.
 *
 * La terra vince su tutto. Una "Artifact Land" si gioca come terra, non come
 * artefatto, e nelle liste conta fra le terre; lo stesso vale per una "Land
 * Creature". Non e' pignoleria: il motore in `isLandCard` considera terra
 * qualunque cosa abbia "Land" nella riga di tipo, e se qui rispondessimo
 * diversamente il riepilogo per tipo contraddirebbe il conteggio delle terre
 * mostrato nello stesso schermo.
 */
export function primaryType(c: Card): CardType {
  const t = frontFace(c);
  if (/\bLand\b/.test(t)) return 'land';
  if (/\bCreature\b/.test(t)) return 'creature';
  if (/\bPlaneswalker\b/.test(t)) return 'planeswalker';
  if (/\bInstant\b/.test(t)) return 'instant';
  if (/\bSorcery\b/.test(t)) return 'sorcery';
  if (/\bBattle\b/.test(t)) return 'battle';
  if (/\bEnchantment\b/.test(t)) return 'enchantment';
  if (/\bArtifact\b/.test(t)) return 'artifact';
  return 'other';
}

/**
 * Tribu' della carta: i sottotipi dopo il trattino lungo, ma solo se e' una
 * creatura. "Enchantment - Aura" ha un sottotipo che non e' una tribu', e
 * contarlo riempirebbe l'elenco di rumore.
 */
export function tribesOf(c: Card): string[] {
  const front = frontFace(c);
  // Si guarda la riga di tipo, non `primaryType`: una "Land Creature — Dryad"
  // conta fra le terre per la composizione del mazzo, ma resta una Driade per
  // le tribu', e chi costruisce tribale la vuole vedere.
  if (!/\bCreature\b/.test(front)) return [];
  const m = /—\s*(.+)$/.exec(front);
  if (!m) return [];
  return m[1].trim().split(/\s+/).filter((w) => /^[A-Z]/.test(w));
}

export interface FacetCount { key: string; label: string; count: number }

/** Quante carte per tipo, nell'ordine atteso e senza le voci a zero. */
export function countByType(cards: { card: Card; qty: number }[]): FacetCount[] {
  const tally = new Map<CardType, number>();
  for (const { card, qty } of cards) {
    const t = primaryType(card);
    tally.set(t, (tally.get(t) ?? 0) + qty);
  }
  return TYPE_ORDER
    .filter((t) => tally.has(t))
    .map((t) => ({ key: t, label: TYPE_LABEL[t], count: tally.get(t)! }));
}

/**
 * Quante creature per tribu', dalla piu' numerosa. Una creatura con due
 * sottotipi conta per entrambi: un Goblin Guerriero e' sia Goblin che
 * Guerriero, ed entrambi sono tribu' su cui si costruiscono mazzi.
 */
export function countByTribe(
  cards: { card: Card; qty: number }[],
  opts: { min?: number; limit?: number } = {},
): FacetCount[] {
  const min = opts.min ?? 2;
  const tally = new Map<string, number>();
  for (const { card, qty } of cards) {
    for (const tribe of tribesOf(card)) tally.set(tribe, (tally.get(tribe) ?? 0) + qty);
  }
  const out = [...tally.entries()]
    .filter(([, n]) => n >= min)
    .map(([key, count]) => ({ key, label: key, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** Nomi dei ruoli in italiano, condivisi fra scheda carta e dettaglio mazzo. */
export const ROLE_LABEL: Record<string, string> = {
  ramp: 'mana extra', draw: 'pescata', removal: 'rimozioni', sweeper: 'pulizia campo',
  protection: 'protezione', tutor: 'ricerca carte', recursion: 'recupero', counter: 'neutralizza',
};
