import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProfiles } from '../profiles';
import BackupControls from '../CollectionImport';
import { cardById, db, tagsOf } from '../db';
import { createCardSearch } from '../card-search';

import { COLORS, FORMATS, colorsOf, imageUrl, isLegal, type Card, type Owned, type FormatName } from '../types';
import { countByType, countByTribe, primaryType, tribesOf, type CardType } from '../card-facets';
import { liveQuery } from 'dexie';
import { useNavigation } from '../navigation';
import { useSavedDecks } from '../use-saved-decks';
import { deckMembershipCounts } from '../card-usage';
import FilterPanel from '../FilterPanel';
import ManaText from '../ManaText';
import { COLOR_LABELS, LEGEND_FILTERS, type LegendFilter, collectionExpansions, expansionLabel, matchesCollectionFilters, restoreRemoved } from '../collection-filters';
import { catalogPrice, CARD_ORDERS, compareCardOrder, type CardOrder } from '../card-order';

interface Row { card?: Card; owned: Owned }

/**
 * Come si guarda la collezione. La griglia e' il default perche' una carta si
 * riconosce dall'illustrazione prima che dal nome; la lista resta per chi
 * aggiorna le quantita' in serie.
 */
type CollectionLayout = 'grid' | 'large' | 'list';
const LAYOUT_KEY = 'collection-layout-v1';
function readLayout(): CollectionLayout {
  try {
    const saved = localStorage.getItem(LAYOUT_KEY);
    if (saved === 'grid' || saved === 'large' || saved === 'list') return saved;
  } catch { /* storage non disponibile: si usa il default */ }
  return 'grid';
}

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
  const [legendFilter, setLegendFilter] = useState<LegendFilter>('all');
  const [order, setOrder] = useState<'recent' | CardOrder>('recent');
  const [removed, setRemoved] = useState<Owned[]>([]);
  const [editBusy, setEditBusy] = useState(false);
  const editing = useRef(false);
  const resetFilters = () => {
    setTypeFilter(null); setTribeFilter(null); setColorFilters([]); setManaFilter(null); setFormatFilter(null);
    setExpansionFilter(null);
    setLegendFilter('all');
  };
  const toggleColor = (color: string) => setColorFilters(current => current.includes(color) ? current.filter(c => c !== color) : [...current, color]);
  const [typeFilter, setTypeFilter] = useState<CardType | null>(null);
  const [tribeFilter, setTribeFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<CollectionLayout>(readLayout);
  const chooseView = (next: CollectionLayout) => {
    setView(next);
    try { localStorage.setItem(LAYOUT_KEY, next); } catch { /* Solo una preferenza: senza storage resta per la sessione. */ }
  };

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
    const search = createCardSearch(q, tagsOf);
    const matches = knownRows.filter((r) => {
      if (!search(r.card)) return false;
      if (typeFilter && primaryType(r.card) !== typeFilter) return false;
      if (tribeFilter && !tribesOf(r.card).includes(tribeFilter)) return false;
      return matchesCollectionFilters(r.card, colorFilters, manaFilter, formatFilter, expansionFilter, legendFilter);
    });
    return order === 'recent' ? matches : matches.sort((a, b) => compareCardOrder(a.card, b.card, order));
  }, [knownRows, q, typeFilter, tribeFilter, colorFilters, manaFilter, formatFilter, expansionFilter, legendFilter, order]);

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
  const showManaValue = !focusedCard && order.startsWith('mana-');
  const showPrice = !focusedCard && order.startsWith('price-');
  const usageCounts = useMemo(() => deckMembershipCounts(decks, knownRows.map(row => row.card)), [knownRows, decks]);

  const activeFilters = [
    ...(legendFilter !== 'all' ? [{ key: 'legend', label: LEGEND_FILTERS[legendFilter], clear: () => setLegendFilter('all') }] : []),
    ...(expansionFilter !== null ? [{ key: 'expansion', label: expansions.find(s => s.key === expansionFilter)?.label || expansionFilter.toUpperCase() || 'Espansione non disponibile', clear: () => setExpansionFilter(null) }] : []),
    ...(tribeFilter ? [{ key: 'tribe', label: tribeFilter, clear: () => setTribeFilter(null) }] : []),
    // I colori hanno i loro interruttori sempre visibili: ripeterli qui come
    // chip sarebbe la stessa informazione due volte.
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
          <label className="coll-search">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
            <input
              value={q}
              placeholder="Nome o effetto, es. pescare carte" type="search"
              onChange={(e) => setQ(e.target.value)}
              aria-label="Cerca nella collezione per nome o effetto"
            />
          </label>

          {/* I colori sono il filtro che si usa di piu': stanno fuori dal
              pannello, a un tocco. Il pannello resta per tutto il resto. */}
          <div className="color-toggles" role="group" aria-label="Filtra per colore">
            {[...COLORS, 'C'].map(color => <button key={color} type="button"
              className={'color-toggle' + (colorFilters.includes(color) ? ' on' : '') + (colorFilters.length && !colorFilters.includes(color) ? ' dim' : '')}
              aria-pressed={colorFilters.includes(color)} aria-label={`Colore: ${COLOR_LABELS[color]}`}
              onClick={() => toggleColor(color)}>
              <ManaText text={`{${color}}`} />
            </button>)}
          </div>

          <div className="type-scroller" role="group" aria-label="Filtra per tipo">
            <button type="button" className={'chip' + (typeFilter === null ? ' on' : '')} aria-pressed={typeFilter === null}
              onClick={() => setTypeFilter(null)}>Tutte</button>
            {facets.types.map((t) => (
              <button key={t.key} type="button"
                className={'chip' + (typeFilter === t.key ? ' on' : '')}
                aria-pressed={typeFilter === t.key}
                onClick={() => setTypeFilter(typeFilter === t.key ? null : t.key as CardType)}>
                {t.label} <b>{t.count.toLocaleString('it')}</b>
              </button>
            ))}
          </div>

          <div className="filter-toolbar">
            <button className="chip" aria-haspopup="dialog" onClick={() => setFiltersOpen(true)}>
              Altri filtri{activeFilters.length ? ` (${activeFilters.length})` : ''}
            </button>
            <span role="status">{shown.length.toLocaleString('it')} carte</span>
            <div className="view-switch" role="group" aria-label="Vista della collezione">
              <button type="button" aria-pressed={view === 'grid'} aria-label="Griglia fitta" onClick={() => chooseView('grid')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="5" height="7" rx="1" /><rect x="9.5" y="3" width="5" height="7" rx="1" /><rect x="16" y="3" width="5" height="7" rx="1" /><rect x="3" y="14" width="5" height="7" rx="1" /><rect x="9.5" y="14" width="5" height="7" rx="1" /><rect x="16" y="14" width="5" height="7" rx="1" /></svg>
              </button>
              <button type="button" aria-pressed={view === 'large'} aria-label="Carte grandi" onClick={() => chooseView('large')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="8" height="18" rx="1.5" /><rect x="13" y="3" width="8" height="18" rx="1.5" /></svg>
              </button>
              <button type="button" aria-pressed={view === 'list'} aria-label="Lista con quantità" onClick={() => chooseView('list')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="3" y="4" width="4" height="5" rx="1" /><rect x="3" y="15" width="4" height="5" rx="1" /><path d="M10 6h11" /><path d="M10 17h11" /></svg>
              </button>
            </div>
            <label className="collection-order">Ordina per
              <select value={order} onChange={event => setOrder(event.target.value as typeof order)}>
                <option value="recent">Aggiunta recente</option>
                {CARD_ORDERS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>

          {(activeFilters.length > 0 || colorFilters.length > 0 || typeFilter !== null) && <div className="active-filters" aria-label="Filtri attivi">
            {activeFilters.map(filter => <button key={filter.key} className="chip on" onClick={filter.clear}
              aria-label={`Rimuovi filtro ${filter.label}`}>{filter.label} <span aria-hidden="true">×</span></button>)}
            <button className="chip clear" onClick={resetFilters}>Azzera filtri</button>
          </div>}
          {filtersOpen && <FilterPanel count={shown.length} onClose={() => setFiltersOpen(false)}>
          <div className="facets">
            <label className="facetlabel" htmlFor="collection-legend">Carte leggendarie e comandanti</label>
            <select id="collection-legend" className="filter" value={legendFilter}
              onChange={event => setLegendFilter(event.target.value as LegendFilter)}>
              {Object.entries(LEGEND_FILTERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <label className="facetlabel" htmlFor="collection-expansion">Espansione</label>
            <select id="collection-expansion" className="filter" value={expansionFilter ?? '__all'}
              onChange={e => setExpansionFilter(e.target.value === '__all' ? null : e.target.value)}>
              <option value="__all">Tutte le espansioni</option>
              {expansions.map(set => <option key={set.key} value={set.key}>{set.label} · {set.count.toLocaleString('it')} copie</option>)}
            </select>
            <small>Edizione della carta nel catalogo. Le quantità possedute non distinguono le ristampe.</small>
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
          </>}

          {shown.length === 0 && <p className="empty">{focusedCard ? 'Non possiedi questa carta nella collezione selezionata.' : 'Nessuna carta corrisponde alla ricerca. Modifica o azzera i filtri.'}</p>}
          {view !== 'list' && !focusedCard ? <ul className={`card-grid ${view === 'large' ? 'cols-2' : 'cols-3'}`}>
            {shown.map(({ card, owned }) => {
              const usage = usageCounts.get(card.o) ?? 0;
              const name = card.it || card.n;
              const manaValue = showManaValue ? card.v.toLocaleString('it') : null;
              return <li key={owned.o}>
                <button className="tile-art" onClick={() => openCard(card)}
                  aria-label={`${name}: ${owned.qty} ${owned.qty === 1 ? 'copia' : 'copie'}${owned.foil ? `, ${owned.foil} foil` : ''}${usage ? `, in ${usage} ${usage === 1 ? 'mazzo' : 'mazzi'}` : ''}${manaValue === null ? '' : `, valore di mana ${manaValue}`}`}>
                  <img src={imageUrl(card, 'normal')} alt="" loading="lazy" width="244" height="340" />
                  {owned.qty > 1 && <span className="tile-qty" aria-hidden="true">×{owned.qty}</span>}
                  {owned.foil > 0 && <span className="tile-flag foil" aria-hidden="true">foil</span>}
                  {usage > 0 && <span className="tile-flag in-deck" aria-hidden="true"><i />{usage === 1 ? 'in mazzo' : `in ${usage} mazzi`}</span>}
                </button>
                <div className="tile-caption" aria-hidden={showPrice ? undefined : true}>
                  <span className="tile-name">{name}</span>
                  {showPrice && <span>{catalogPrice(card)}</span>}
                  {manaValue !== null && <span className="tile-mana-value" title={`Valore di mana ${manaValue}`}>{manaValue}</span>}
                </div>
              </li>;
            })}
          </ul> :
          <ul className="cards">
            {shown.map(({ card, owned }) => {
              const manaLabel = showManaValue ? `Valore di mana ${card.v.toLocaleString('it')}` : null;
              return <li key={owned.o}>
                {/* Immagine e nome aprono la scheda; i pulsanti quantita'
                    restano fuori, altrimenti ogni +1 aprirebbe la carta. */}
                <button className="collection-art" onClick={() => openCard(card)}
                  aria-label={`Dettagli di ${card.it || card.n}`}>
                  <img src={imageUrl(card, 'normal')} alt="" loading="lazy" width="104" height="145" />
                </button>
                <button className="collection-details" onClick={() => openCard(card)}
                  aria-label={`Scheda di ${card.it || card.n}${manaLabel ? `, ${manaLabel.toLowerCase()}` : ''}`}>
                  <span className="info">
                    <span className="nm">{card.it || card.n}</span>
                    {!!usageCounts.get(card.o) && <span className="usage-badge">In {usageCounts.get(card.o)} {usageCounts.get(card.o) === 1 ? 'mazzo' : 'mazzi'}</span>}
                    {card.it && <span className="alt-name">{card.n}</span>}
                    <span className="tl">{card.t}</span>
                    {manaLabel && <span className="tl collection-mana-value">{manaLabel}</span>}
                    <span className="tl">{expansionLabel(card)}</span>
                    {showPrice && <span className="tl">{catalogPrice(card)}</span>}
                  </span>
                </button>
                <div className="qty" role="group" aria-label={`Quantità di ${card.it || card.n}`}>
                  <button disabled={backupBusy || editBusy} aria-label={`Diminuisci ${card.n}`} onClick={() => void bump(owned, -1)}><span aria-hidden="true">−</span></button>
                  <b aria-live="polite" aria-atomic="true">{owned.qty}<span className="quantity-label">{owned.qty === 1 ? 'copia' : 'copie'}</span></b>
                  <button disabled={backupBusy || editBusy} aria-label={`Aumenta ${card.n}`} onClick={() => void bump(owned, +1)}><span aria-hidden="true">+</span></button>
                </div>
              </li>;
            })}
          </ul>}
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
