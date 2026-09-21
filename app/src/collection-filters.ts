import { COLOR_BIT, isLegal, type Card, type FormatName, type Owned } from './types';

export const COLOR_LABELS: Record<string, string> = {
  W: 'Bianco', U: 'Blu', B: 'Nero', R: 'Rosso', G: 'Verde', C: 'Incolore',
};

export function matchesCollectionFilters(card: Card, colors: string[], mana: string | null, format: FormatName | null, expansion: string | null = null) {
  if (expansion !== null && (card.set || '') !== expansion) return false;
  if (colors.length && !colors.some(color => color === 'C' ? card.c === 0 : (card.c & COLOR_BIT[color]) !== 0)) return false;
  if (mana !== null && (mana === '7+' ? card.v < 7 : card.v !== Number(mana))) return false;
  return !format || isLegal(card, format);
}

export function collectionExpansions(rows: { card: Card; owned: Owned }[]) {
  const sets = new Map<string, { key: string; label: string; count: number }>();
  for (const { card, owned } of rows) {
    const key = card.set || '';
    const entry = sets.get(key) ?? {
      key, label: key ? `${card.setName || key.toUpperCase()} (${key.toUpperCase()})` : 'Espansione non disponibile', count: 0,
    };
    entry.count += owned.qty;
    sets.set(key, entry);
  }
  return [...sets.values()].sort((a, b) => a.label.localeCompare(b.label, 'it'));
}

/** Undo restores removed copies without overwriting subsequent scans/imports. */
export function restoreRemoved(removed: Owned, current?: Owned): Owned {
  if (!current) return { ...removed };
  return { ...current, qty: current.qty + removed.qty, foil: current.foil + removed.foil };
}
