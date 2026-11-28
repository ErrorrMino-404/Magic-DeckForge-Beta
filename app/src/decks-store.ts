import { db } from './db';
import type { BuiltDeck } from './engine';
import type { Card, SavedDeck } from './types';

/**
 * Salvataggio dei mazzi.
 *
 * Un mazzo salvato contiene solo oracle_id, mai copie delle carte: l'indice si
 * aggiorna (set nuovi, legalita' che cambiano) e un mazzo deve riflettere
 * l'indice corrente, non una fotografia del giorno in cui fu costruito. Il
 * prezzo e' che una carta puo' sparire dall'indice: `rehydrate` lo dice invece
 * di far finta di niente.
 */

export const MAX_DECKS = 500;
/** 100 e' il massimo legale; il margine assorbe mazzi malformati senza crash. */
export const MAX_DECK_CARDS = 250;

export function newDeckId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Nome predefinito: il comandante, che e' come i giocatori chiamano i mazzi. */
export function defaultDeckName(deck: BuiltDeck): string {
  return deck.commander.n;
}

/** Da mazzo costruito a mazzo salvabile. Pura: nessun accesso al database. */
export function toSaved(deck: BuiltDeck, name: string, now = Date.now(), id = newDeckId()): SavedDeck {
  const clean = name.trim().slice(0, 120) || defaultDeckName(deck);
  return {
    id,
    name: clean,
    format: 'commander',
    commander: deck.commander.o,
    spells: deck.spells.map((c) => c.o),
    lands: deck.lands.map((c) => c.o),
    basics: deck.basics.map((b) => ({ name: b.name, color: b.color, count: b.count })),
    bracket: deck.bracket.target,
    ...(deck.themeId ? { themeId: deck.themeId } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export interface Rehydrated {
  commander: Card | undefined;
  spells: Card[];
  lands: Card[];
  basics: SavedDeck['basics'];
  /** oracle_id non piu' presenti nell'indice: carte rimosse o indice piu' vecchio. */
  missing: string[];
  total: number;
}

/** Da mazzo salvato a carte vere. Pura: riceve l'indice, non lo va a cercare. */
export function rehydrate(saved: SavedDeck, byId: Map<string, Card>): Rehydrated {
  const missing: string[] = [];
  const pick = (ids: string[]): Card[] => {
    const out: Card[] = [];
    for (const id of ids) {
      const c = byId.get(id);
      if (c) out.push(c);
      else missing.push(id);
    }
    return out;
  };

  const commander = byId.get(saved.commander);
  if (!commander) missing.push(saved.commander);
  const spells = pick(saved.spells);
  const lands = pick(saved.lands);
  const basicCount = saved.basics.reduce((a, b) => a + b.count, 0);

  return {
    commander,
    spells,
    lands,
    basics: saved.basics,
    missing,
    total: (commander ? 1 : 0) + spells.length + lands.length + basicCount,
  };
}

// --- accesso al database ----------------------------------------------------

export async function listDecks(): Promise<SavedDeck[]> {
  return db.decks.orderBy('updatedAt').reverse().toArray();
}

export async function saveDeck(deck: BuiltDeck, name: string): Promise<SavedDeck> {
  const row = toSaved(deck, name);
  await db.transaction('rw', db.decks, async () => {
    const count = await db.decks.count();
    if (count >= MAX_DECKS) throw new Error(`Hai gia' ${MAX_DECKS} mazzi salvati: cancellane qualcuno.`);
    await db.decks.put(row);
  });
  return row;
}

/** Update the same deck; do not overwrite a newer edit or resurrect a deleted row. */
export async function updateDeck(deck: BuiltDeck, name: string, previous: Pick<SavedDeck, 'id' | 'updatedAt'>): Promise<SavedDeck> {
  return db.transaction('rw', db.decks, async () => {
    const current = await db.decks.get(previous.id);
    if (!current) throw new Error('Questo mazzo è stato eliminato. Salva una copia con un nuovo nome.');
    if (current.updatedAt !== previous.updatedAt) throw new Error('Il mazzo è cambiato in un’altra scheda. Salva una copia per conservare le tue modifiche.');
    const row = { ...toSaved(deck, name, Math.max(Date.now(), current.updatedAt + 1), current.id), createdAt: current.createdAt };
    await db.decks.put(row);
    return row;
  });
}

export async function renameDeck(id: string, name: string): Promise<void> {
  const clean = name.trim().slice(0, 120);
  if (!clean) throw new Error('Il nome non puo essere vuoto.');
  await db.transaction('rw', db.decks, async () => {
    const current = await db.decks.get(id);
    if (!current) throw new Error('Mazzo non trovato.');
    await db.decks.update(id, { name: clean, updatedAt: Math.max(Date.now(), current.updatedAt + 1) });
  });
}

export async function deleteDeck(id: string): Promise<void> {
  await db.decks.delete(id);
}
