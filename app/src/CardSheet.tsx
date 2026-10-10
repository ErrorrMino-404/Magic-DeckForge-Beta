import ManaText from './ManaText';
import CardPrices from './CardPrices';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { db, getTagIndex } from './db';
import { liveQuery } from 'dexie';
import { useProfiles } from './profiles';
import { useNavigation } from './navigation';
import { useSavedDecks } from './use-saved-decks';
import { decksForCard } from './card-usage';
import { ROLE_LABEL, TYPE_LABEL, primaryType, tribesOf } from './card-facets';
import { FORMATS, colorsOf, imageUrl, isLegal, type Card } from './types';

/**
 * Scheda di una carta: immagine grande e testo delle regole.
 *
 * Il testo delle regole e' gia' nell'indice ma finora non compariva da nessuna
 * parte, e senza di esso una lista di nomi non dice cosa faccia il mazzo.
 */

/** Sostituisce i simboli {2}{R} con qualcosa di leggibile in una riga di testo. */
function renderRules(text: string) {
  if (!text) return null;
  return text.split('\n').map((line, i) => (
    <p key={i} className="rule"><ManaText text={line} /></p>
  ));
}

interface Props {
  card: Card;
  required?: number;
  inCollection?: boolean;
  onBack?: () => void;
  onClose: () => void;
}

export default function CardSheet({ card, required, inCollection, onBack, onClose }: Props) {
  const { active, profiles } = useProfiles();
  const { openDeck, openCollection } = useNavigation();
  const { decks, error, loading } = useSavedDecks();
  const usage = useMemo(() => decksForCard(decks, card), [decks, card]);
  const [owned, setOwned] = useState<number | null>(null);
  const [ownedError, setOwnedError] = useState('');
  useEffect(() => {
    const subscription = liveQuery(() => db.owned.get([active, card.o])).subscribe({
      next: row => { setOwned(row?.qty ?? 0); setOwnedError(''); },
      error: error => setOwnedError(String(error)),
    });
    return () => subscription.unsubscribe();
  }, [active, card.o]);
  const [showEnglish, setShowEnglish] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const main = document.querySelector<HTMLElement>('.app-workspace > main');
    const overflow = main?.style.overflow;
    const wasInert = main?.inert ?? false;
    if (main) {
      main.style.overflow = 'hidden';
      main.inert = true;
    }
    closeButton.current?.focus();
    return () => {
      if (main) {
        main.style.overflow = overflow ?? '';
        main.inert = wasInert;
      }
      // Keep focus on a navigation button when the user changes section.
      if (previous?.isConnected && !document.activeElement?.closest('.tabs')) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);
  // Esc chiude, come qualunque finestra modale.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const roles = useMemo(() => {
    const found = getTagIndex().rolesOf(card.o);
    return [...found].map((r) => ROLE_LABEL[r] ?? r);
  }, [card.o]);

  const tribes = tribesOf(card);
  const legal = FORMATS.filter((f) => isLegal(card, f));
  const italian = card.it && card.it !== card.n ? card.it : null;

  return createPortal(
    <div className="modal" role="dialog" aria-label={card.n}>
      <button className="scrim" onClick={onClose} aria-label="Chiudi scheda carta" tabIndex={-1} />

      <div className="cardsheet">
        <div className="sheettop">
          <span>{TYPE_LABEL[primaryType(card)]}</span>
          <button ref={closeButton} className="close" onClick={onClose} aria-label="Chiudi scheda carta">✕</button>
        </div>
        {onBack && <button className="context-back" onClick={onBack}>← Torna alla schermata precedente</button>}

        <div className="csbody">
          <img className="csart" src={imageUrl(card, 'normal')} alt="" loading="lazy" />

          <div className="csmain">
            <h3>{italian ?? card.n}</h3>
            {italian && <p className="csalt">{card.n}</p>}

            <p className="csline">
              <span className="mv"><ManaText text={card.m || '—'} /></span>
              <span>{card.t}</span>
            </p>

            {card.pw != null && card.tg != null && (
              <p className="csline"><b>{card.pw}/{card.tg}</b></p>
            )}

            {/* Il pezzo per cui esiste questa scheda. Si mostra la lingua che
                l'utente ha stampata sulla carta; l'inglese resta a un tocco,
                perche' e' quello che fa fede quando si discute una regola. */}
            <div className="csrules">
              {renderRules(showEnglish ? card.x : (card.itx ?? card.x))
                ?? <p className="rule muted">Nessun testo di regole.</p>}
            </div>

            {card.itx && card.itx !== card.x && (
              <button className="linky" onClick={() => setShowEnglish((v) => !v)}>
                {showEnglish ? 'Mostra il testo italiano' : 'Mostra il testo originale in inglese'}
              </button>
            )}

            {card.g === 1 && (
              <p className="csnote">Nella lista Game Changer di Wizards: alza il bracket del mazzo.</p>
            )}

            <div className="facetrow">
              {colorsOf(card.i).map((c) => <ManaText key={c} text={`{${c}}`} />)}
              {!colorsOf(card.i).length && <ManaText text="{C}" />}
              {roles.map((r) => <span key={r} className="chip static">{r}</span>)}
              {tribes.map((t) => <span key={t} className="chip static tribe">{t}</span>)}
            </div>

            <p className="csline muted">
              {legal.length ? `Legale in ${legal.join(', ')}` : 'Non legale nei formati seguiti'}
              {card.e != null && ` · #${card.e.toLocaleString('it')} su EDHREC`}
            </p>

            <section className="card-connections" aria-label="Collezione e mazzi">
              <h4>La tua collezione</h4>
              {ownedError ? <p role="alert">Quantità non disponibile.</p> : <p>
                {owned === null ? 'Carico la quantità…' : `Possiedi ${owned.toLocaleString('it')} copie`}
                {` · ${profiles.find(profile => profile.id === active)?.name ?? 'Collezione selezionata'}`}
                {required !== undefined && <><br />Richieste nel mazzo aperto: {required}
                  {owned !== null && required > owned && <strong className="err"> · Mancano {required - owned}</strong>}</>}
              </p>}
              {!inCollection && <button className="chip" onClick={() => openCollection(card)}>Vedi nella collezione</button>}
              <h4>{loading ? 'Carico i mazzi…' : `Presente in ${usage.length} ${usage.length === 1 ? 'mazzo' : 'mazzi'}`}</h4>
              {error ? <p className="err" role="alert">Impossibile leggere i mazzi. Riapri la scheda per riprovare.</p> : <>
                {!loading && !usage.length && <p>Nessun mazzo salvato contiene questa carta.</p>}
                <ul className="card-deck-links">{usage.map(({ deck, count, commander }) => <li key={deck.id}>
                  <button onClick={() => openDeck(deck)}><strong>{deck.name}</strong>
                    <span>{commander ? 'Comandante' : 'Nel mazzo'} · {count} {count === 1 ? 'copia' : 'copie'} <span aria-hidden="true">→</span></span></button>
                </li>)}</ul>
              </>}
              <small>Mazzi condivisi tra tutte le persone. La presenza nelle liste non riserva le copie della collezione.</small>
            </section>
            <CardPrices key={card.o} oracle={card.o} />
          </div>
        </div>
      </div>
    </div>,
    document.getElementById('card-overlay') ?? document.body,
  );
}
