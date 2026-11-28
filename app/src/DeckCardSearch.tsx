import { useMemo, useState } from 'react';
import { CARDS, tagsOf } from './db';
import { createCardSearch } from './card-search';
import { isCommander, playableUnder, type BuiltDeck, type OwnedCard } from './engine';
import { additionError, copiesInDeck } from './manual-deck';
import { imageUrl, type Card } from './types';
import ManaText from './ManaText';
import { catalogPrice, CARD_ORDERS, compareCardNames, compareCardOrder, type CardOrder } from './card-order';

export default function DeckCardSearch({ deck, owned, onChoose, onInspect }: {
  deck?: BuiltDeck; owned: OwnedCard[]; onChoose: (card: Card) => void; onInspect?: (card: Card) => void;
}) {
  const [query, setQuery] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [mana, setMana] = useState('all');
  const [order, setOrder] = useState<'name' | CardOrder>('name');
  const stock = useMemo(() => new Map(owned.map(row => [row.card.o, row.qty])), [owned]);
  const matches = useMemo(() => {
    const search = createCardSearch(query, tagsOf);
    return CARDS.filter(card => (deck ? playableUnder(card, deck.commander) : isCommander(card))
      && (!ownedOnly || (stock.get(card.o) ?? 0) > 0)
      && (mana === 'all' || (mana === '7+' ? card.v >= 7 : card.v === Number(mana)))
      && search(card) > 0)
      .sort((a, b) => order === 'name' ? compareCardNames(a, b) : compareCardOrder(a, b, order));
  }, [query, deck?.commander.o, ownedOnly, stock, mana, order]);
  const [limit, setLimit] = useState(24);
  return <section className="deck-catalog" aria-label={deck ? 'Aggiungi carte dal catalogo' : 'Scegli il comandante'}>
    <h3>{deck ? 'Scegli le carte' : 'Scegli il comandante'}</h3>
    <p className="hint">{deck ? 'Carte legali in Commander e compatibili con i colori del comandante. Puoi aggiungere anche carte che non possiedi.'
      : 'Parti da un comandante del catalogo, anche senza una collezione. Questa versione gestisce un solo comandante.'}</p>
    <div className="catalog-filters">
      <label>Nome o effetto<input type="search" value={query} placeholder="Es. pescare carte" onChange={event => { setQuery(event.target.value); setLimit(24); }} /></label>
      <label>Valore di mana<select value={mana} onChange={event => { setMana(event.target.value); setLimit(24); }}>
        <option value="all">Tutti</option>{['0', '1', '2', '3', '4', '5', '6', '7+'].map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Ordina per<select value={order} onChange={event => { setOrder(event.target.value as typeof order); setLimit(24); }}>
        <option value="name">Nome</option>
        {CARD_ORDERS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="catalog-owned"><input type="checkbox" checked={ownedOnly} onChange={event => { setOwnedOnly(event.target.checked); setLimit(24); }} />Solo carte possedute</label>
    </div>
    <p role="status" className="hint">{matches.length} risultati · mostrati {Math.min(limit, matches.length)}</p>
    {!matches.length && <p>Nessuna carta trovata. Modifica la ricerca o i filtri.</p>}
    <ul className="catalog-results">{matches.slice(0, limit).map(card => {
      const reason = deck ? additionError(deck, card) : null;
      return <li key={card.o}>
        <img src={imageUrl(card)} alt="" loading="lazy" width="48" height="67" />
        <div><strong>{card.it || card.n}</strong>{card.it && <small>{card.n}</small>}
          <span><ManaText text={card.m} /> · {card.t}</span>
          {order.startsWith('price-') && <small>{catalogPrice(card)}</small>}
          <small>Possiedi {stock.get(card.o) ?? 0}{deck && ` · Nel mazzo ${copiesInDeck(deck, card)}`}</small>
          {reason && <small>{reason}</small>}
        </div>
        <div className="catalog-actions">
          <button className="chip" disabled={!!reason} title={reason ?? undefined} onClick={() => onChoose(card)} aria-label={`${deck ? 'Aggiungi' : 'Scegli comandante'} ${card.n}`}>{deck ? '+ Aggiungi' : 'Scegli'}</button>
          {onInspect && <button className="linky" onClick={() => onInspect(card)} aria-label={`Dettagli di ${card.n}`}>Dettagli</button>}
        </div>
      </li>;
    })}</ul>
    {matches.length > limit && <button className="chip" onClick={() => setLimit(value => value + 24)}>Mostra altre 24</button>}
  </section>;
}
