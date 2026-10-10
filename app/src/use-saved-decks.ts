import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { db } from './db';
import type { SavedDeck } from './types';

export function useSavedDecks() {
  const [decks, setDecks] = useState<SavedDeck[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const subscription = liveQuery(() => db.decks.orderBy('updatedAt').reverse().toArray()).subscribe({
      next: rows => { setDecks(rows); setError(''); setLoading(false); },
      error: error => { setError(String(error)); setLoading(false); },
    });
    return () => subscription.unsubscribe();
  }, []);
  return { decks, error, loading };
}
