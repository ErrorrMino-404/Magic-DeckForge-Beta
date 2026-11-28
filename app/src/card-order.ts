import type { Card } from './types';

export const MANA_ORDERS = [
  { value: 'mana-asc', label: 'Mana crescente' },
  { value: 'mana-desc', label: 'Mana decrescente' },
] as const;

export type ManaOrder = typeof MANA_ORDERS[number]['value'];

export const CARD_ORDERS = [
  ...MANA_ORDERS,
  { value: 'price-asc', label: 'Prezzo crescente (€)' },
  { value: 'price-desc', label: 'Prezzo decrescente (€)' },
] as const;
export type CardOrder = typeof CARD_ORDERS[number]['value'];

const euros = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
export function catalogPrice(card: Card): string {
  return card.eurCents == null ? 'Prezzo non disponibile' : euros.format(card.eurCents / 100);
}

export function compareCardOrder(a: Card, b: Card, order: CardOrder): number {
  if (order === 'mana-asc' || order === 'mana-desc') return compareManaValue(a, b, order);
  if (a.eurCents == null && b.eurCents == null) return compareCardNames(a, b);
  if (a.eurCents == null) return 1;
  if (b.eurCents == null) return -1;
  const delta = a.eurCents - b.eurCents;
  return (order === 'price-asc' ? delta : -delta) || compareCardNames(a, b);
}

const cardNames = new Intl.Collator('it');

export function compareCardNames(a: Card, b: Card): number {
  return cardNames.compare(a.it || a.n, b.it || b.n);
}

export function compareManaValue(a: Card, b: Card, order: ManaOrder): number {
  const difference = order === 'mana-asc' ? a.v - b.v : b.v - a.v;
  return difference || compareCardNames(a, b);
}
