import ManaText from './ManaText';
import { expansionLabel } from './collection-filters';
import CardPrices from './CardPrices';
import CardSynergies from './CardSynergies';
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
  backLabel?: string;
  onClose: () => void;
  onOpenRelated: (card: Card) => void;
}

export default function CardSheet({ card, required, inCollection, onBack, backLabel, onClose, onOpenRelated }: Props) {
  const { active, profiles } = useProfiles();
  const { openDeck, openCollection } = useNavigation();
  const { decks, error, loading } = useSavedDecks();
  const usage = useMemo(() => decksForCard(decks, card), [decks, card]);
  const [owned, setOwned] = useState<number | null>(null);
  const [foil, setFoil] = useState(0);
  const [ownedError, setOwnedError] = useState('');
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const subscription = liveQuery(() => db.owned.get([active, card.o])).subscribe({
      next: row => { setOwned(row?.qty ?? 0); setFoil(row?.foil ?? 0); setOwnedError(''); },
      error: error => setOwnedError(String(error)),
    });
    return () => subscription.unsubscribe();
  }, [active, card.o]);
  /**
   * Copie e foil si correggono dalla scheda, senza tornare alla lista. Le foil
   * sono un sottoinsieme delle copie: non superano mai il totale, e togliendo
   * l'ultima copia la riga sparisce dalla collezione come nella lista.
   */
  const change = async (field: 'qty' | 'foil', delta: number) => {
    if (editing) return;
    setEditing(true);
    try {
      await db.transaction('rw', db.owned, async () => {
        const row = await db.owned.get([active, card.o]);
        if (field === 'foil') {
          if (!row) return;
          await db.owned.put({ ...row, foil: Math.max(0, Math.min(row.qty, row.foil + delta)) });
          return;
        }
        const qty = (row?.qty ?? 0) + delta;
        if (qty <= 0) { if (row) await db.owned.delete([active, card.o]); return; }
        await db.owned.put(row ? { ...row, qty, foil: Math.min(row.foil, qty) }
          : { profileId: active, o: card.o, qty, foil: 0, addedAt: Date.now() });
      });
    } catch (error) {
      setOwnedError(String(error));
    } finally {
      setEditing(false);
    }
  };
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
  const italian = card.it && card.it !== card.n ? card.it : null;

  return createPortal(
    <div className="modal" role="dialog" aria-label={card.n}>
      <button className="scrim" onClick={onClose} aria-label="Chiudi scheda carta" tabIndex={-1} />

      <div className="cardsheet">
        <div className="sheettop">
          <span>{TYPE_LABEL[primaryType(card)]}</span>
          <button ref={closeButton} className="close" onClick={onClose} aria-label="Chiudi scheda carta">✕</button>
        </div>
        {onBack && <button className="context-back" onClick={onBack}>← {backLabel ?? 'Torna alla schermata precedente'}</button>}

        <div className="csbody">
          <figure className="cs-hero">
            <img className="csart" src={imageUrl(card, 'normal')} alt={`Immagine di ${card.n}`} loading="lazy" width="488" height="680" />
            {italian && <figcaption>Immagine della stampa inglese</figcaption>}
          </figure>

          <div className="csmain">
            <div className="cs-title">
              <h3>{italian ?? card.n}</h3>
              {card.m && <span className="cs-cost"><ManaText text={card.m} /></span>}
            </div>
            {italian && <p className="csalt">{card.n}</p>}

            <p className="csline cs-type">
              <span>{card.t}</span>
              {card.pw != null && card.tg != null && <b>{card.pw}/{card.tg}</b>}
              {card.g === 1 && <span className="gc-badge">Game Changer</span>}
            </p>

            <p className="csline">Espansione della stampa in catalogo · {expansionLabel(card)}</p>

            <section className="cs-owned" aria-label="Copie nella collezione">
              {ownedError ? <p role="alert" className="err">Quantità non disponibile.</p> : <>
                <div className="stepper-box">
                  <span>Copie</span>
                  <div className="stepper">
                    <button type="button" disabled={editing || !owned} aria-label={`Togli una copia di ${card.n}`} onClick={() => void change('qty', -1)}>−</button>
                    <b aria-live="polite">{owned ?? '…'}</b>
                    <button type="button" disabled={editing || owned === null} aria-label={`Aggiungi una copia di ${card.n}`} onClick={() => void change('qty', 1)}>+</button>
                  </div>
                </div>
                <div className="stepper-box">
                  <span>di cui foil</span>
                  <div className="stepper">
                    <button type="button" disabled={editing || foil <= 0} aria-label={`Togli una foil di ${card.n}`} onClick={() => void change('foil', -1)}>−</button>
                    <b aria-live="polite" className={foil ? undefined : 'zero'}>{foil}</b>
                    <button type="button" disabled={editing || !owned || foil >= (owned ?? 0)} aria-label={`Aggiungi una foil di ${card.n}`} onClick={() => void change('foil', 1)}>+</button>
                  </div>
                </div>
              </>}
            </section>
            <p className="csline muted">
              {profiles.find(profile => profile.id === active)?.name ?? 'Collezione selezionata'}
              {required !== undefined && <> · richieste nel mazzo aperto: {required}
                {owned !== null && required > owned && <strong className="err"> · mancano {required - owned}</strong>}</>}
            </p>
            {!inCollection && <button className="chip" onClick={() => openCollection(card)}>Vedi nella collezione</button>}

            {/* Il pezzo per cui esiste questa scheda. Si mostra la lingua che
                l'utente ha stampata sulla carta; l'inglese resta a un tocco,
                perche' e' quello che fa fede quando si discute una regola. */}
            <div className="cs-rules-head">
              <h4>Testo delle regole</h4>
              {card.itx && card.itx !== card.x && <div className="seg" role="group" aria-label="Lingua del testo">
                <button type="button" aria-pressed={!showEnglish} onClick={() => setShowEnglish(false)}>IT</button>
                <button type="button" aria-pressed={showEnglish} onClick={() => setShowEnglish(true)}>EN</button>
              </div>}
            </div>
            <div className="csrules">
              {renderRules(showEnglish ? card.x : (card.itx ?? card.x))
                ?? <p className="rule muted">Nessun testo di regole.</p>}
              {card.itx && card.itx !== card.x && <small className="muted">{showEnglish ? 'Testo Oracle in inglese: è quello che fa fede.' : 'Testo stampato in italiano. Per le regole fa fede l’inglese.'}</small>}
            </div>

            {card.g === 1 && (
              <p className="csnote">Nella lista Game Changer di Wizards: alza il bracket del mazzo.</p>
            )}

            {(roles.length > 0 || tribes.length > 0) && <>
              <h4 className="cs-h">Ruoli nel motore</h4>
              <div className="facetrow">
                {roles.map((r) => <span key={r} className="chip static role">{r}</span>)}
                {tribes.map((t) => <span key={t} className="chip static tribe">{t}</span>)}
              </div>
            </>}

            <CardSynergies card={card} profileId={active} onOpen={onOpenRelated} />

            <h4 className="cs-h">Legalità</h4>
            <ul className="legality" aria-label="Legalità nei formati">
              {FORMATS.map(f => <li key={f} className={isLegal(card, f) ? 'ok' : 'no'}>
                <span aria-hidden="true">{isLegal(card, f) ? '✓' : '✕'}</span>
                <span className="fmt">{f}</span>
                <span className="state">{isLegal(card, f) ? 'legale' : 'non legale'}</span>
              </li>)}
            </ul>
            {card.e != null && <p className="csline muted">#{card.e.toLocaleString('it')} su EDHREC · identità <span className="ids">{colorsOf(card.i).map((c) => <ManaText key={c} text={`{${c}}`} />)}{!colorsOf(card.i).length && <ManaText text="{C}" />}</span></p>}

            <CardPrices key={card.o} oracle={card.o} owned={owned ?? 0} foil={foil} />

            <section className="card-connections" aria-label="Mazzi">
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
          </div>
        </div>
      </div>
    </div>,
    document.getElementById('card-overlay') ?? document.body,
  );
}
