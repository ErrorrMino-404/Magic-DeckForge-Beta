import { COLOR_BIT, isLegal, type Card, type FormatName, type Owned } from './types';
import { isCommander, isLegendary } from './engine/commander';

export const COLOR_LABELS: Record<string, string> = {
  W: 'Bianco', U: 'Blu', B: 'Nero', R: 'Rosso', G: 'Verde', C: 'Incolore',
};

export const LEGEND_FILTERS = {
  all: 'Tutte', legendary: 'Leggendarie', ordinary: 'Non leggendarie', commander: 'Possibili comandanti',
} as const;
export type LegendFilter = keyof typeof LEGEND_FILTERS;

export function matchesCollectionFilters(card: Card, colors: string[], mana: string | null, format: FormatName | null, expansion: string | null = null, legend: LegendFilter = 'all') {
  if (legend === 'legendary' && !isLegendary(card)) return false;
  if (legend === 'ordinary' && isLegendary(card)) return false;
  if (legend === 'commander' && !isCommander(card)) return false;
  if (expansion !== null && (card.set || '') !== expansion) return false;
  if (colors.length && !colors.some(color => color === 'C' ? card.c === 0 : (card.c & COLOR_BIT[color]) !== 0)) return false;
  if (mana !== null && (mana === '7+' ? card.v < 7 : card.v !== Number(mana))) return false;
  return !format || isLegal(card, format);
}

export function expansionLabel(card: Card) {
  const code = card.set?.toUpperCase();
  if (card.setName && code) return `${card.setName} (${code})`;
  return card.setName || code || 'Espansione non disponibile';
}

export function collectionExpansions(rows: { card: Card; owned: Owned }[]) {
  const sets = new Map<string, { key: string; label: string; count: number }>();
  for (const { card, owned } of rows) {
    const key = card.set || '';
    const entry = sets.get(key) ?? {
      key, label: key ? expansionLabel(card) : 'Espansione non disponibile', count: 0,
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
