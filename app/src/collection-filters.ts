import { COLOR_BIT, isLegal, type Card, type FormatName, type Owned } from './types';

export const COLOR_LABELS: Record<string, string> = {
  W: 'Bianco', U: 'Blu', B: 'Nero', R: 'Rosso', G: 'Verde', C: 'Incolore',
};

export function matchesCollectionFilters(card: Card, colors: string[], mana: string | null, format: FormatName | null) {
  if (colors.length && !colors.some(color => color === 'C' ? card.c === 0 : (card.c & COLOR_BIT[color]) !== 0)) return false;
  if (mana !== null && (mana === '7+' ? card.v < 7 : card.v !== Number(mana))) return false;
  return !format || isLegal(card, format);
}

/** Undo restores removed copies without overwriting subsequent scans/imports. */
export function restoreRemoved(removed: Owned, current?: Owned): Owned {
  if (!current) return { ...removed };
  return { ...current, qty: current.qty + removed.qty, foil: current.foil + removed.foil };
}
