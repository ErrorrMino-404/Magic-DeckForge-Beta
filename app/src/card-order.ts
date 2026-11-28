import type { Card } from './types';

export const MANA_ORDERS = [
  { value: 'mana-asc', label: 'Mana crescente' },
  { value: 'mana-desc', label: 'Mana decrescente' },
] as const;

export type ManaOrder = typeof MANA_ORDERS[number]['value'];

const cardNames = new Intl.Collator('it');

export function compareCardNames(a: Card, b: Card): number {
  return cardNames.compare(a.it || a.n, b.it || b.n);
}

export function compareManaValue(a: Card, b: Card, order: ManaOrder): number {
  const difference = order === 'mana-asc' ? a.v - b.v : b.v - a.v;
  return difference || compareCardNames(a, b);
}
