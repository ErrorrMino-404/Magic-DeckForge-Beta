import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProfiles } from '../profiles';
import BackupControls from '../CollectionImport';
import { cardById, db } from '../db';

import { COLORS, FORMATS, colorsOf, imageUrl, isLegal, type Card, type Owned, type FormatName } from '../types';
import { TYPE_LABEL, countByType, countByTribe, primaryType, tribesOf, type CardType } from '../card-facets';
import { liveQuery } from 'dexie';
import { useNavigation } from '../navigation';
import { useSavedDecks } from '../use-saved-decks';
import { deckMembershipCounts } from '../card-usage';
import FilterPanel from '../FilterPanel';
import ManaText from '../ManaText';
import { COLOR_LABELS, collectionExpansions, matchesCollectionFilters, restoreRemoved } from '../collection-filters';

interface Row { card?: Card; owned: Owned }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Operazione non riuscita.';
}

export default function CollectionView({ focusedCard }: { focusedCard?: string }) {
  const { openCard, navigate } = useNavigation();
  const { decks, error: decksError } = useSavedDecks();
  const { active } = useProfiles();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [colorFilters, setColorFilters] = useState<string[]>([]);
  const [manaFilter, setManaFilter] = useState<string | null>(null);
  const [formatFilter, setFormatFilter] = useState<FormatName | null>(null);
  const [expansionFilter, setExpansionFilter] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Owned[]>([]);
  const [editBusy, setEditBusy] = useState(false);
  const editing = useRef(false);
  const resetFilters = () => {
    setTypeFilter(null); setTribeFilter(null); setColorFilters([]); setManaFilter(null); setFormatFilter(null);
    setExpansionFilter(null);
  };
  const toggleColor = (color: string) => setColorFilters(current => current.includes(color) ? current.filter(c => c !== color) : [...current, color]);
  const [typeFilter, setTypeFilter] = useState<CardType | null>(null);
  const [tribeFilter, setTribeFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const owned = await db.owned.where('profileId').equals(active).reverse().sortBy('addedAt');
      setRows(owned.map((owned) => ({ owned, card: cardById(owned.o) })));
      setError(null);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [active]);

  useEffect(() => {
    const subscription = liveQuery(() => db.owned.where('profileId').equals(active).reverse().sortBy('addedAt')).subscribe({
      next: owned => { setRows(owned.map(owned => ({ owned, card: cardById(owned.o) }))); setLoading(false); setError(null); },
      error: error => { setError(errorMessage(error)); setLoading(false); },
    });
    return () => subscription.unsubscribe();
  }, [active]);

  const bump = useCallback(async (o: Owned, d: number) => {
    if (editing.current) return;
    editing.current = true;
    setEditBusy(true);
    try {
      const deleted = await db.transaction('rw', db.owned, async () => {
        const fresh = await db.owned.get([active, o.o]);
        if (!fresh) return;
        const qty = fresh.qty + d;
        if (qty <= 0) {
          await db.owned.delete([active, fresh.o]);
          return fresh;
        }
        await db.owned.put({ ...fresh, qty, foil: Math.min(fresh.foil, qty) });
      });
      if (deleted) setRemoved(current => [...current, deleted]);
      await load();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      editing.current = false;
      setEditBusy(false);
    }
  }, [load]);

  const undoRemoval = async () => {
    const last = removed[removed.length - 1];
    if (!last || editing.current) return;
    editing.current = true;
    setEditBusy(true);
    try {
      await db.transaction('rw', db.owned, async () => {
        await db.owned.put(restoreRemoved(last, await db.owned.get([active, last.o])));
      });
      setRemoved(current => current.slice(0, -1));
      await load();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      editing.current = false;
      setEditBusy(false);
    }
  };

  const knownRows = useMemo(() => rows.filter((row): row is Row & { card: Card } => row.card !== undefined), [rows]);
  const unknownCount = rows.length - knownRows.length;
  const expansions = useMemo(() => collectionExpansions(knownRows), [knownRows]);
  const filteredRows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return knownRows.filter((r) => {
      if (n && !r.card.n.toLowerCase().includes(n) && !(r.card.it ?? '').toLowerCase().includes(n)) return false;
      if (typeFilter && primaryType(r.card) !== typeFilter) return false;
      if (tribeFilter && !tribesOf(r.card).includes(tribeFilter)) return false;
      return matchesCollectionFilters(r.card, colorFilters, manaFilter, formatFilter, expansionFilter);
    });
  }, [knownRows, q, typeFilter, tribeFilter, colorFilters, manaFilter, formatFilter, expansionFilter]);

  // I conteggi vengono da tutta la collezione, non da cio' che e' filtrato:
  // altrimenti scegliendo "Creature" spariscono le altre voci e non si torna
  // piu' indietro senza azzerare il filtro alla cieca.
  const facets = useMemo(() => {
    const cards = knownRows.map((r) => ({ card: r.card, qty: r.owned.qty }));
    return { types: countByType(cards), tribes: countByTribe(cards, { min: 2, limit: 14 }) };
  }, [knownRows]);

  const stats = useMemo(() => {
    const total = knownRows.reduce((a, r) => a + r.owned.qty, 0);
    const byColor = Object.fromEntries(COLORS.map((c) => [c, 0])) as Record<string, number>;
    let colorless = 0;
    const byFormat = Object.fromEntries(FORMATS.map((f) => [f, 0])) as Record<string, number>;

    for (const r of knownRows) {
      const cs = colorsOf(r.card.i);
      if (!cs.length) colorless += r.owned.qty;
      for (const c of cs) byColor[c] += r.owned.qty;
      for (const f of FORMATS) if (isLegal(r.card, f)) byFormat[f] += r.owned.qty;
    }
    return { total, unique: knownRows.length, byColor, colorless, byFormat };
  }, [knownRows]);

  const shown = focusedCard ? knownRows.filter(row => row.card.o === focusedCard) : filteredRows;
  const usageCounts = useMemo(() => deckMembershipCounts(decks, knownRows.map(row => row.card)), [knownRows, decks]);

  const activeFilters = [
    ...(expansionFilter !== null ? [{ key: 'expansion', label: expansions.find(s => s.key === expansionFilter)?.label || expansionFilter.toUpperCase() || 'Espansione non disponibile', clear: () => setExpansionFilter(null) }] : []),
    ...(typeFilter ? [{ key: 'type', label: TYPE_LABEL[typeFilter], clear: () => setTypeFilter(null) }] : []),
    ...(tribeFilter ? [{ key: 'tribe', label: tribeFilter, clear: () => setTribeFilter(null) }] : []),
    ...colorFilters.map(c => ({ key: c, label: COLOR_LABELS[c], clear: () => toggleColor(c) })),
    ...(manaFilter !== null ? [{ key: 'mana', label: `Mana ${manaFilter}`, clear: () => setManaFilter(null) }] : []),
    ...(formatFilter ? [{ key: 'format', label: formatFilter, clear: () => setFormatFilter(null) }] : []),
  ];
  const lastRemoved = removed[removed.length - 1];
  const removedCard = lastRemoved ? cardById(lastRemoved.o) : undefined;

  if (loading) return <div className="pad"><div className="spinner" /></div>;

  return (
    <div className="coll">
      <div className="dhead"><h2>Collezione</h2><span>Il tuo archivio</span></div>
      <BackupControls onImported={load} busy={backupBusy || editBusy} setBusy={setBackupBusy} />
      {decksError && <p className="err" role="alert">Impossibile leggere i mazzi condivisi.</p>}
      {focusedCard && <p className="hint">Carta selezionata · <button className="linky" onClick={() => navigate('collection')}>Mostra tutta la collezione</button></p>}
      {error && <p className="err" role="alert">Collezione: {error}</p>}
      {unknownCount > 0 && (
        <p className="err" role="status">
          {unknownCount.toLocaleString('it')} ID non presenti nell'indice: conservati nel database e inclusi nei backup.
        </p>
      )}

      {!knownRows.length ? (
        <div className="pad empty">
          <h2>{unknownCount ? 'Nessuna carta riconosciuta' : 'Collezione vuota'}</h2>
          <p>{unknownCount ? 'Le righe sconosciute restano conservate e saranno incluse nei backup.' : "Scansiona la prima carta e comparira' qui."}</p>
          <button className="cta" onClick={() => navigate('scan')}>Scansiona una carta</button>
        </div>
      ) : (
        <>
          <details className="collection-stats">
            <summary><span className="collection-totals">
              <strong>{stats.total.toLocaleString('it')}</strong> carte
              <span> · {stats.unique.toLocaleString('it')} diverse</span>
            </span><span className="stats-toggle">Statistiche</span></summary>
            <div className="stats">
            <div className="color-distribution">
              <div className="color-bar" aria-label="Distribuzione delle presenze di colore: le carte multicolore contano in più segmenti">
                {[...COLORS, 'C'].map((c) => {
                  const count = c === 'C' ? stats.colorless : stats.byColor[c];
                  return count > 0 && <span key={c} className={`p${c}`} style={{ flexGrow: count }} title={`${c}: ${count}`}>
                    <ManaText text={`{${c}}`} />
                  </span>;
                })}
              </div>
              {/* Chiave, non asse. Prima le sei voci erano distribuite a
                  spaziatura uguale sotto una barra con segmenti proporzionali:
                  l'etichetta "R" finiva sopra il segmento grigio dell'incolore.
                  Ogni voce porta ora il proprio pallino e i colori a zero non
                  compaiono, perche' non hanno un segmento da indicare. */}
              <div className="color-legend">{[...COLORS, 'C'].map((c) => {
                const count = c === 'C' ? stats.colorless : stats.byColor[c];
                return count > 0 && (
                  <span key={c} className="legend-item">
                    <ManaText text={`{${c}}`} /> {count.toLocaleString('it')}
                  </span>
                );
              })}</div>
              <small>Le carte multicolore contano in ciascun colore.</small>
            </div>
            <div className="fmts">
              {FORMATS.filter((f) => ['commander', 'modern', 'pioneer', 'legacy'].includes(f)).map((f) => (
                <span key={f}><b>{stats.byFormat[f]}</b>{f}</span>
              ))}
            </div>
          </div>

          </details>

          {!focusedCard && <>
          <div className="filter-toolbar">
            <button className="chip" aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}>
              Filtri{activeFilters.length ? ` (${activeFilters.length})` : ''}
            </button>
            <span role="status">{shown.length.toLocaleString('it')} carte</span>
            {activeFilters.length > 0 && <button className="chip clear" onClick={resetFilters}>Azzera filtri</button>}
          </div>
          {activeFilters.length > 0 && <div className="active-filters" aria-label="Filtri attivi">
            {activeFilters.map(filter => <button key={filter.key} className="chip on" onClick={filter.clear}
              aria-label={`Rimuovi filtro ${filter.label}`}>{filter.label} <span aria-hidden="true">×</span></button>)}
          </div>}
          {filtersOpen && <FilterPanel count={shown.length} onClose={() => setFiltersOpen(false)}>
          <div className="facets">
            <label className="facetlabel" htmlFor="collection-expansion">Espansione</label>
            <select id="collection-expansion" className="filter" value={expansionFilter ?? '__all'}
              onChange={e => setExpansionFilter(e.target.value === '__all' ? null : e.target.value)}>
              <option value="__all">Tutte le espansioni</option>
              {expansions.map(set => <option key={set.key} value={set.key}>{set.label} · {set.count.toLocaleString('it')} copie</option>)}
            </select>
            <small>Edizione della carta nel catalogo. Le quantità possedute non distinguono le ristampe.</small>
            <div className="facetlabel">Colore</div>
            <small>Include almeno uno dei colori scelti, anche nelle carte multicolore.</small>
            <div className="facetrow" role="group" aria-label="Filtra per colore">
              {[...COLORS, 'C'].map(color => <button key={color}
                className={'chip' + (colorFilters.includes(color) ? ' on' : '')}
                aria-pressed={colorFilters.includes(color)} onClick={() => toggleColor(color)}>
                <ManaText text={`{${color}}`} /> {COLOR_LABELS[color]}
              </button>)}
            </div>
            <div className="facetlabel">Valore di mana</div>
            <div className="facetrow" role="group" aria-label="Filtra per valore di mana">
              {['0', '1', '2', '3', '4', '5', '6', '7+'].map(mana => <button key={mana}
                className={'chip' + (manaFilter === mana ? ' on' : '')} aria-pressed={manaFilter === mana}
                onClick={() => setManaFilter(manaFilter === mana ? null : mana)}>
                {mana === '7+' ? '7+' : <ManaText text={`{${mana}}`} />}
              </button>)}
            </div>
            <div className="facetlabel">Legale nel formato</div>
            <div className="facetrow" role="group" aria-label="Filtra per formato">
              {FORMATS.map(format => <button key={format}
                className={'chip' + (formatFilter === format ? ' on' : '')} aria-pressed={formatFilter === format}
                onClick={() => setFormatFilter(formatFilter === format ? null : format)}>{format}</button>)}
            </div>
            <div className="facetlabel">Tipo di carta</div>
            <div className="facetrow" role="group" aria-label="Filtra per tipo">
              {facets.types.map((t) => (
                <button key={t.key}
                  className={'chip' + (typeFilter === t.key ? ' on' : '')}
                  aria-pressed={typeFilter === t.key}
                  onClick={() => setTypeFilter(typeFilter === t.key ? null : t.key as CardType)}>
                  {t.label} <b>{t.count.toLocaleString('it')}</b>
                </button>
              ))}
            </div>

            {facets.tribes.length > 0 && (
              <>
                <div className="facetlabel">Tribu</div>
                <div className="facetrow" role="group" aria-label="Filtra per tribu">
                  {facets.tribes.map((t) => (
                    <button key={t.key}
                      className={'chip' + (tribeFilter === t.key ? ' on' : '')}
                      aria-pressed={tribeFilter === t.key}
                      onClick={() => setTribeFilter(tribeFilter === t.key ? null : t.key)}>
                      {t.label} <b>{t.count.toLocaleString('it')}</b>
                    </button>
                  ))}
                </div>
              </>
            )}

            {activeFilters.length > 0 && (
              <button className="chip clear" onClick={resetFilters}>
                Azzera i filtri ({shown.length.toLocaleString('it')} carte)
              </button>
            )}
          </div>

          </FilterPanel>}

          <input
            className="filter"
            value={q}
            placeholder="Cerca nella collezione…" type="search"
            onChange={(e) => setQ(e.target.value)}
            aria-label="Filtra la collezione"
          />
          </>}



          {shown.length === 0 && <p className="empty">{focusedCard ? 'Non possiedi questa carta nella collezione selezionata.' : 'Nessuna carta corrisponde alla ricerca. Modifica o azzera i filtri.'}</p>}
          <ul className="cards">
            {shown.map(({ card, owned }) => (
              <li key={owned.o}>
                {/* Immagine e nome aprono la scheda; i pulsanti quantita'
                    restano fuori, altrimenti ogni +1 aprirebbe la carta. */}
                <button className="collection-art" onClick={() => openCard(card)}
                  aria-label={`Dettagli di ${card.it || card.n}`}>
                  <img src={imageUrl(card, 'normal')} alt="" loading="lazy" width="104" height="145" />
                </button>
                <button className="collection-details" onClick={() => openCard(card)}
                  aria-label={`Scheda di ${card.it || card.n}`}>
                  <span className="info">
                    <span className="nm">{card.it || card.n}</span>
                    {!!usageCounts.get(card.o) && <span className="usage-badge">In {usageCounts.get(card.o)} {usageCounts.get(card.o) === 1 ? 'mazzo' : 'mazzi'}</span>}
                    {card.it && <span className="alt-name">{card.n}</span>}
                    <span className="tl">{card.t}</span>
                    <span className="tl">{card.set ? `${card.setName || card.set.toUpperCase()} (${card.set.toUpperCase()})` : 'Espansione non disponibile'}</span>
                  </span>
                </button>
                <div className="qty" role="group" aria-label={`Quantità di ${card.it || card.n}`}>
                  <button disabled={backupBusy || editBusy} aria-label={`Diminuisci ${card.n}`} onClick={() => void bump(owned, -1)}><span aria-hidden="true">−</span></button>
                  <b aria-live="polite" aria-atomic="true">{owned.qty}<span className="quantity-label">{owned.qty === 1 ? 'copia' : 'copie'}</span></b>
                  <button disabled={backupBusy || editBusy} aria-label={`Aumenta ${card.n}`} onClick={() => void bump(owned, +1)}><span aria-hidden="true">+</span></button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {lastRemoved && <div className="undo-removal">
        <span role="status">Rimossa {removedCard?.it || removedCard?.n || 'una carta'}.
          {removed.length > 1 && ` ${removed.length} rimozioni annullabili.`}</span>
        <button className="chip" disabled={backupBusy || editBusy} onClick={() => void undoRemoval()}>Annulla</button>
      </div>}
    </div>
  );
}
