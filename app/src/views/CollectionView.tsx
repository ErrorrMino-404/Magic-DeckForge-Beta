import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { cardById, db } from '../db';
import {
  BACKUP_VERSION,
  MAX_BACKUP_BYTES,
  parseBackupText,
  serializeBackup,
} from '../collection-backup';
import { COLORS, FORMATS, colorsOf, imageUrl, isLegal, type Card, type Owned, type FormatName } from '../types';
import { TYPE_LABEL, countByType, countByTribe, primaryType, tribesOf, type CardType } from '../card-facets';
import CardSheet from '../CardSheet';
import FilterPanel from '../FilterPanel';
import ManaText from '../ManaText';
import { COLOR_LABELS, matchesCollectionFilters, restoreRemoved } from '../collection-filters';

interface Row { card?: Card; owned: Owned }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Operazione non riuscita.';
}

interface BackupControlsProps {
  onImported: () => Promise<void>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}

function BackupControls({ onImported, busy, setBusy }: BackupControlsProps) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const exportBackup = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      // Collezione E mazzi: sono i mazzi a costare piu' fatica da rifare, e
      // cambiando indirizzo del sito si perderebbero insieme al resto.
      const [owned, decks] = await Promise.all([db.owned.toArray(), db.decks.toArray()]);
      const text = serializeBackup({ version: BACKUP_VERSION, exportedAt: Date.now(), owned, decks });
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `mtg-deckforge-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage(`${owned.length.toLocaleString('it')} righe e ${decks.length.toLocaleString('it')} mazzi esportati.`);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, []);

  const importBackup = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      if (file.size > MAX_BACKUP_BYTES) {
        throw new Error(`Backup troppo grande: massimo ${MAX_BACKUP_BYTES.toLocaleString('it')} byte.`);
      }
      const result = parseBackupText(await file.text());
      if (!result.ok) throw new Error(result.error);

      // MERGE: putting these validated rows overwrites only matching IDs and
      // leaves every other existing row untouched. No clear/delete is used.
      await db.transaction('rw', db.owned, db.decks, async () => {
        for (const row of result.backup.owned) await db.owned.put(row);
        for (const deck of result.backup.decks) await db.decks.put(deck);
      });
      await onImported();
      const unknown = result.backup.owned.filter((row) => !cardById(row.o)).length;
      setMessage(
        `${result.backup.owned.length.toLocaleString('it')} righe e ${result.backup.decks.length.toLocaleString('it')} mazzi importati. Le quantità e i mazzi presenti nel file sono stati aggiornati; gli altri sono conservati.` +
        (unknown ? ` ${unknown.toLocaleString('it')} ID non presenti nell'indice sono stati conservati.` : ''),
      );
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [onImported]);

  return (
    <details className="backup-panel">
      <summary>Backup della collezione e dei mazzi</summary>
      <section aria-label="Backup collezione">
      <div className="dactions">
        <button className="cta ghost" type="button" onClick={() => void exportBackup()} disabled={busy}>
          Esporta backup JSON
        </button>
      </div>
      <label htmlFor="collection-backup-file">Importa backup: aggiorna le carte e i mazzi presenti nel file, conserva gli altri</label>
      <input
        id="collection-backup-file"
        className="filter"
        type="file"
        accept="application/json,.json"
        onChange={(event) => void importBackup(event)}
        disabled={busy}
        aria-describedby="collection-backup-help"
      />
      <small id="collection-backup-help">Il file viene validato interamente prima di modificare la collezione.</small>
      {busy && <p>Elaboro il backup...</p>}
      {message && <p className="ok" role="status">{message}</p>}
      {error && <p className="err" role="alert">Backup: {error}</p>}
      </section>
    </details>
  );
}

export default function CollectionView() {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [colorFilters, setColorFilters] = useState<string[]>([]);
  const [manaFilter, setManaFilter] = useState<string | null>(null);
  const [formatFilter, setFormatFilter] = useState<FormatName | null>(null);
  const [removed, setRemoved] = useState<Owned[]>([]);
  const [editBusy, setEditBusy] = useState(false);
  const editing = useRef(false);
  const resetFilters = () => {
    setTypeFilter(null); setTribeFilter(null); setColorFilters([]); setManaFilter(null); setFormatFilter(null);
  };
  const toggleColor = (color: string) => setColorFilters(current => current.includes(color) ? current.filter(c => c !== color) : [...current, color]);
  const [typeFilter, setTypeFilter] = useState<CardType | null>(null);
  const [tribeFilter, setTribeFilter] = useState<string | null>(null);
  const [inspect, setInspect] = useState<{ card: Card; qty: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const owned = await db.owned.orderBy('addedAt').reverse().toArray();
      setRows(owned.map((owned) => ({ owned, card: cardById(owned.o) })));
      setError(null);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load() }, [load]);

  const bump = useCallback(async (o: Owned, d: number) => {
    if (editing.current) return;
    editing.current = true;
    setEditBusy(true);
    try {
      const deleted = await db.transaction('rw', db.owned, async () => {
        const fresh = await db.owned.get(o.o);
        if (!fresh) return;
        const qty = fresh.qty + d;
        if (qty <= 0) {
          await db.owned.delete(fresh.o);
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
        await db.owned.put(restoreRemoved(last, await db.owned.get(last.o)));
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
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return knownRows.filter((r) => {
      if (n && !r.card.n.toLowerCase().includes(n) && !(r.card.it ?? '').toLowerCase().includes(n)) return false;
      if (typeFilter && primaryType(r.card) !== typeFilter) return false;
      if (tribeFilter && !tribesOf(r.card).includes(tribeFilter)) return false;
      return matchesCollectionFilters(r.card, colorFilters, manaFilter, formatFilter);
    });
  }, [knownRows, q, typeFilter, tribeFilter, colorFilters, manaFilter, formatFilter]);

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

  const activeFilters = [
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

          {inspect && <CardSheet card={inspect.card} owned={inspect.qty} onClose={() => setInspect(null)} />}

          {shown.length === 0 && <p className="empty">Nessuna carta corrisponde alla ricerca. Modifica o azzera i filtri.</p>}
          <ul className="cards">
            {shown.map(({ card, owned }) => (
              <li key={owned.o}>
                {/* Immagine e nome aprono la scheda; i pulsanti quantita'
                    restano fuori, altrimenti ogni +1 aprirebbe la carta. */}
                <button className="inspect" onClick={() => setInspect({ card, qty: owned.qty })}
                  aria-label={`Dettagli di ${card.it || card.n}`}>
                  <img src={imageUrl(card)} alt="" loading="lazy" />
                  <div className="info">
                    <span className="nm">{card.it || card.n}</span>
                    {card.it && <span className="alt-name">{card.n}</span>}
                    <span className="tl">{card.t}</span>
                  </div>
                </button>
                <div className="qty">
                  <button disabled={backupBusy || editBusy} aria-label={`Diminuisci ${card.n}`} onClick={() => void bump(owned, -1)}>-</button>
                  <b>{owned.qty}</b>
                  <button disabled={backupBusy || editBusy} aria-label={`Aumenta ${card.n}`} onClick={() => void bump(owned, +1)}>+</button>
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
      <BackupControls onImported={load} busy={backupBusy || editBusy} setBusy={setBackupBusy} />
    </div>
  );
}
