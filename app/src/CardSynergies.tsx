import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import { CARDS, db, getTagIndex } from './db';
import { suggestCardSynergies, type CardSuggestion } from './engine/card-synergies';
import { imageUrl, type Card } from './types';
import { isCommander } from './engine/commander';

interface Props {
  card: Card;
  profileId: string;
  onOpen: (card: Card) => void;
}

export default function CardSynergies({ card, profileId, onOpen }: Props) {
  const [owned, setOwned] = useState<ReadonlyMap<string, number> | null>(null);
  const [suggestions, setSuggestions] = useState<CardSuggestion[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const subscription = liveQuery(async () => {
      const rows = await db.owned.where('profileId').equals(profileId).toArray();
      return new Map(rows.filter(row => row.qty > 0).map(row => [row.o, row.qty]));
    }).subscribe({ next: setOwned, error: () => setError(true) });
    return () => subscription.unsubscribe();
  }, [profileId]);

  useEffect(() => {
    if (!owned) return;
    let active = true;
    void suggestCardSynergies(card, CARDS, getTagIndex(), owned).then(
      result => { if (active) setSuggestions(result); },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [card, owned]);

  const status = error ? 'Impossibile caricare i suggerimenti.'
    : !suggestions ? 'Cerco carte in sinergia…'
      : !suggestions.length ? 'Nessun abbinamento rilevato per questa carta.' : null;

  return <section className="card-connections" aria-label="Carte in sinergia">
    <h4>Carte in sinergia</h4>
    {isCommander(card) && <p>Carte giocabili con {card.it || card.n} come comandante.</p>}
    {status ? <p role={error ? 'alert' : 'status'}>{status}</p> : <ul className="card-deck-links card-synergy-links">
      {suggestions?.map(suggestion => <li key={suggestion.card.o}>
        <button type="button" onClick={() => onOpen(suggestion.card)}>
          <img src={imageUrl(suggestion.card)} alt="" loading="lazy" width="36" height="50" />
          <span className="synergy-copy">
            <strong>{suggestion.card.it || suggestion.card.n}</strong>
            <span>{suggestion.reason}</span>
            <small>{suggestion.qty ? `${suggestion.qty} ${suggestion.qty === 1 ? 'copia' : 'copie'} in collezione` : 'Nel catalogo'}</small>
          </span>
          <span aria-hidden="true">→</span>
        </button>
      </li>)}
    </ul>}
  </section>;
}
