import { useEffect, useMemo, useRef, useState } from 'react';
import { BY_ID, db, tagsOf } from '../db';
import { createCardSearch } from '../card-search';
import { useProfiles } from '../profiles';
import type { Card, Cube, Owned } from '../types';
import { PAIRS, THEMES, DEFAULT_QUOTAS, SECTIONS, SECTION_NAMES, analyzePair, counts, evidence, poolFrom, section, suggestArchetypes } from '../engine/cube';
import { useNavigation } from '../navigation';
import { liveQuery } from 'dexie';
import ManaText from '../ManaText';
import { downloadJson } from '../CollectionImport';

const freshCube = (active: string): Cube => ({ id: crypto.randomUUID(), name: 'Il nostro cubo', profileIds: [active], cards: [], locked: [], excluded: [], sources: {}, quotas: { ...DEFAULT_QUOTAS }, archetypes: {}, createdAt: Date.now(), updatedAt: Date.now() });

export default function CubeView() {
  const { openCard } = useNavigation();
  const { profiles, active } = useProfiles();
  const [cube, setCube] = useState<Cube>(() => freshCube(active));
  const [saved, setSaved] = useState<Cube[]>([]);
  const [rows, setRows] = useState<Owned[]>([]);
  const [phase, setPhase] = useState<'setup' | 'archetypes' | 'list'>('setup');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const setInspect = (id: string) => { const card = BY_ID.get(id); if (card) openCard(card); };
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const update = (next: Partial<Cube>) => { setCube(c => ({ ...c, ...next })); setDirty(true); setMessage(''); };
  useEffect(() => { void Promise.all([db.owned.toArray(), db.cubes.orderBy('updatedAt').reverse().toArray()]).then(([owned, list]) => { setRows(owned); setSaved(list); }).catch(e => setError(String(e))); }, []);
  useEffect(() => {
    const subscription = liveQuery(() => db.owned.toArray()).subscribe({ next: setRows, error: e => setError(String(e)) });
    return () => subscription.unsubscribe();
  }, []);
  const pool = useMemo(() => poolFrom(rows, BY_ID, cube.profileIds), [rows, cube.profileIds]);
  const cards = useMemo(() => [...pool.values()].map(p => p.card), [pool]);
  const analyses = useMemo(() => Object.fromEntries(PAIRS.map(p => [p.id, analyzePair(cards, p.mask)])), [cards]);
  const recommendations = useMemo(() => suggestArchetypes(analyses), [analyses]);
  const sourceFor = (id: string) => { const owners = pool.get(id)?.owners ?? []; return owners.includes(cube.sources[id]) ? cube.sources[id] : owners[0]; };
  const packingList = () => {
    const sections = profiles.filter(p => cube.profileIds.includes(p.id)).map(p => `${p.name}\n${cube.cards.filter(id => sourceFor(id) === p.id).map(id => `1 ${BY_ID.get(id)?.n ?? id}`).join('\n')}`);
    const unresolved = cube.cards.filter(id => !sourceFor(id));
    if (unresolved.length) sections.push(`DA REPERIRE\n${unresolved.map(id => `1 ${BY_ID.get(id)?.n ?? id}`).join('\n')}`);
    return sections.join('\n\n');
  };
  const selected = cube.cards.flatMap(id => BY_ID.get(id) ? [BY_ID.get(id)!] : []);
  const totals = counts(selected);
  const available = useMemo(() => counts(cards), [cards]);
  const target = Object.values(cube.quotas).reduce((a, b) => a + b, 0);
  const missing = cube.cards.filter(id => !pool.has(id));
  const excess = SECTIONS.filter(s => totals[s] > cube.quotas[s]);
  const currentIds = new Set(cube.cards);
  const matchesSearch = useMemo(() => createCardSearch(query, tagsOf), [query]);
  const matchesFilters = (card: Card) =>
    (filter === 'all' || section(card) === filter) && matchesSearch(card);
  const visible = cube.cards.filter(id => {
    const card = BY_ID.get(id);
    return card ? matchesFilters(card) : filter === 'all' && !query.trim();
  });
  const additions = cards.filter(c => !currentIds.has(c.o) && !cube.excluded.includes(c.o) && matchesFilters(c)).slice(0, 24);
  const curve = Array.from({ length: 7 }, (_, n) => selected.filter(c => section(c) !== 'L' && Math.min(6, Math.floor(c.v)) === n).length);
  const save = async () => { setBusy(true); setError(''); try { if (!cube.name.trim()) throw new Error('Inserisci il nome del cubo.'); const value = { ...cube, name: cube.name.trim(), updatedAt: Date.now() }; await db.cubes.put(value); setCube(value); setSaved(await db.cubes.orderBy('updatedAt').reverse().toArray()); setDirty(false); setMessage('Cubo salvato su questo dispositivo.'); } catch(e) { setError(String(e)); } finally { setBusy(false); } };
  const generate = () => {
    if (!cube.profileIds.length) { setError('Seleziona almeno una persona.'); return; }
    const archetypes = Object.fromEntries(PAIRS.map(p => [p.id, cube.archetypes[p.id] || recommendations[p.id]]));
    setBusy(true); setError('');
    try {
      const job = new Worker(new URL('../engine/cube.worker.ts', import.meta.url), { type: 'module' });
      worker.current = job;
      const finish = () => { job.terminate(); worker.current = null; setBusy(false); };
      job.onmessage = event => {
        if (event.data.error) setError(event.data.error);
        else { update({ cards: event.data.cards, archetypes }); setPhase('list'); }
        finish();
      };
      job.onerror = () => { setError('Generazione non riuscita. Riprova.'); finish(); };
      job.postMessage({ cube: { ...cube, archetypes }, cards });
    } catch(e) { setBusy(false); setError(String(e)); }
  };
  return <div className="cube-workspace">
    <header className="cube-hero"><div><span className="eyebrow">IL VOSTRO AMBIENTE DI DRAFT</span><h1>Laboratorio Cubo</h1><p>Le vostre collezioni. Dieci coppie di colori. Un progetto comune.</p></div><div className="cube-total"><strong>{cube.cards.length}</strong><span>/ {target} carte · singleton</span></div></header>
    <fieldset className="cube-controls" disabled={busy}><div className="cube-toolbar"><label>Cubo salvato<select aria-label="Cubo salvato" value={saved.some(c => c.id === cube.id) ? cube.id : ''} disabled={dirty} onChange={e => { const found = saved.find(c => c.id === e.target.value); if (found) { setCube(found); setPhase('list'); setMessage(''); } }}><option value="">Nuovo progetto</option>{saved.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><button className="chip" disabled={dirty} onClick={() => { setCube(freshCube(active)); setPhase('setup'); }}>+ Nuovo cubo</button><button className="cta" disabled={busy} onClick={() => void save()}>{dirty ? 'Salva modifiche' : 'Salva cubo'}</button>{dirty && <button className="chip" onClick={() => { setCube(saved.find(c => c.id === cube.id) ?? freshCube(active)); setDirty(false); }}>Annulla modifiche</button>}</div>
    {busy && <p role="status">Elaborazione in corso…</p>}{message && <p className="ok" role="status">{message}</p>}{error && <p className="err" role="alert">{error}</p>}
    <div className="cube-steps" aria-label="Fasi del cubo">{([['setup', '01', 'Collezioni e struttura'], ['archetypes', '02', 'Archetipi'], ['list', '03', 'Carte e analisi']] as const).map(([id, n, text]) => <button key={id} className={phase === id ? 'active' : ''} onClick={() => setPhase(id)}><small>{n}</small>{text}</button>)}</div>
    {phase === 'setup' && <>
      <section className="cube-panel"><h2>Chi porta le carte?</h2><p>Seleziona le persone da cui attingere. Le copie condivise diventano una sola carta disponibile.</p><div className="profile-options">{profiles.map(p => { const n = rows.filter(r => r.profileId === p.id).length; return <label key={p.id} className={cube.profileIds.includes(p.id) ? 'selected' : ''}><input type="checkbox" checked={cube.profileIds.includes(p.id)} onChange={e => update({ profileIds: e.target.checked ? [...cube.profileIds, p.id] : cube.profileIds.filter(id => id !== p.id) })} /><span><strong>{p.name}</strong><small>{n} carte in collezione</small></span></label>; })}</div><p><strong>{cards.length}</strong> carte uniche utilizzabili · terre base escluse</p></section>
      <section className="cube-panel"><h2>La struttura del cubo</h2><label>Nome del progetto<input maxLength={120} value={cube.name} onChange={e => update({ name: e.target.value })} /></label><div className="quota-grid">{SECTIONS.map(s => <label key={s}><span>{SECTION_NAMES[s]}</span><input aria-label={`Quota ${SECTION_NAMES[s]}`} type="number" min="0" max="720" value={cube.quotas[s]} onChange={e => update({ quotas: { ...cube.quotas, [s]: Math.min(720, Math.max(0, Math.floor(Number(e.target.value) || 0))) } })} /><small className={available[s] < cube.quotas[s] ? 'err' : ''}>{available[s]} disponibili</small></label>)}</div><p>Obiettivo: <strong>{target} carte</strong>. Gli artefatti colorati contano nel proprio colore; le terre artefatto nelle terre. Le terre base sono esterne al cubo.</p><button className="cta" onClick={() => setPhase('archetypes')}>Analizza gli archetipi →</button></section>
    </>}
    {phase === 'archetypes' && <><section className="cube-panel"><h2>Strategie costruite sulle vostre carte</h2><p>Proposte euristiche dal testo delle carte: confronta supporto e ricompense prima di scegliere. Per colore, obiettivo indicativo di 10 carte per coppia e 10 versatili; una carta può sostenere più piani.</p><button className="cta" disabled={!cards.length} onClick={generate}>Genera la proposta</button></section><div className="archetype-grid">{PAIRS.map(p => { const list = analyses[p.id]; const chosen = list.find(a => a.theme.id === (cube.archetypes[p.id] || recommendations[p.id])) ?? list[0]; return <section className="cube-panel archetype-card" key={p.id}><div className="pair-heading"><span className="pair-badge">{p.id}</span><small>{chosen.enablers >= 8 && chosen.payoffs >= 4 ? 'Supporto presente' : 'Da rafforzare'}</small></div><label>Archetipo {p.id}<select value={chosen.theme.id} onChange={e => update({ archetypes: { ...cube.archetypes, [p.id]: e.target.value } })}>{list.map(a => <option key={a.theme.id} value={a.theme.id}>{a.theme.label} · {a.supporters.length} carte</option>)}</select></label><p>{chosen.theme.description}</p><div className="archetype-metrics"><span><strong>{chosen.enablers}</strong> supporti</span><span><strong>{chosen.payoffs}</strong> ricompense</span></div><details><summary>Vedi le carte disponibili</summary>{chosen.supporters.slice(0, 40).map(c => <button key={c.o} className="text-button" onClick={() => setInspect(c.o)}>{c.it || c.n}</button>)}{!chosen.supporters.length && <p>Nessun supporto trovato.</p>}</details></section>; })}</div></>}
    {phase === 'list' && <>
      <section className="cube-panel"><div className="dactions"><button className="cta" disabled={!cards.length} onClick={generate}>Rigenera posti liberi</button><button className="chip" onClick={() => downloadJson('cubo-lista.txt', cube.cards.map(id => `1 ${BY_ID.get(id)?.n ?? id}`).join('\n'))}>Esporta lista</button><button className="chip" onClick={() => downloadJson('cubo-per-persona.txt', packingList())}>Chi porta cosa</button></div>
        <div className="quota-grid">{SECTIONS.map(s => <div key={s}><small>{SECTION_NAMES[s]}</small><strong className={totals[s] !== cube.quotas[s] ? 'quota-warning' : ''}>{totals[s]} / {cube.quotas[s]}</strong></div>)}</div>
        {cube.cards.length < target && <p className="quota-warning">Bozza incompleta: mancano {target - cube.cards.length} carte. Puoi aggiungere altre collezioni o rivedere le quote.</p>}
        {excess.length > 0 && <p className="err">Quote superate: {excess.map(s => SECTION_NAMES[s]).join(', ')}. Rivedi le carte bloccate o le aggiunte manuali.</p>}
        {missing.length > 0 && <p className="err">{missing.length} carte non più disponibili nelle collezioni selezionate. Restano nella lista finché non le rimuovi o rigeneri i posti liberi.</p>}
        <div className="cube-analysis"><div><h3>Curva di mana</h3><div className="mana-curve">{curve.map((n, i) => <div key={i}><span>{n}</span><i style={{ height: `${Math.max(3, n / Math.max(1, ...curve) * 80)}px` }} /><small>{i === 6 ? '6+' : i}</small></div>)}</div></div><div><h3>Copertura nel cubo</h3>{PAIRS.map(p => { const theme = THEMES.find(t => t.id === cube.archetypes[p.id]); const n = theme ? selected.filter(c => section(c) !== 'L' && (c.c & ~p.mask) === 0 && (evidence(c, theme).enable || evidence(c, theme).payoff)).length : 0; return <div className="coverage-row" key={p.id}><strong>{p.id}</strong><span>{theme?.label ?? 'Da scegliere'}</span><b>{n}</b></div>; })}</div></div>
      </section>
      <section className="cube-panel"><div className="cube-toolbar"><input aria-label="Cerca nel cubo per nome o effetto" placeholder="Cerca per nome o effetto…" value={query} onChange={e => setQuery(e.target.value)} /><select aria-label="Sezione del cubo" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Tutte le sezioni</option>{SECTIONS.map(s => <option key={s} value={s}>{SECTION_NAMES[s]}</option>)}</select></div>
        <h3>Le carte del cubo <small>({visible.length})</small></h3><p>Blocca le carte da mantenere durante la rigenerazione. Rimuovi una carta e aggiungi un’alternativa dalla disponibilità.</p>
        <div className="cube-card-list">{visible.map(id => { const c = BY_ID.get(id); const owners = pool.get(id)?.owners ?? []; const source = sourceFor(id) || ''; return <div className="cube-card-row" key={id}><button className="text-button" onClick={() => setInspect(id)}>{c?.it || c?.n || id}{c && <small><ManaText text={c.m} /> · {SECTION_NAMES[section(c)]}</small>}</button><select aria-label={`Chi porta ${c?.n ?? id}`} value={source} onChange={e => update({ sources: { ...cube.sources, [id]: e.target.value } })}>{!owners.includes(source) && <option value={source}>Non disponibile</option>}{owners.map(o => <option key={o} value={o}>{profiles.find(p => p.id === o)?.name}</option>)}</select><button className={cube.locked.includes(id) ? 'chip on' : 'chip'} aria-pressed={cube.locked.includes(id)} onClick={() => update({ locked: cube.locked.includes(id) ? cube.locked.filter(o => o !== id) : [...cube.locked, id] })}>{cube.locked.includes(id) ? 'Bloccata' : 'Blocca'}</button><button className="chip" aria-label={`Rimuovi ${c?.n ?? id}`} onClick={() => update({ cards: cube.cards.filter(o => o !== id), locked: cube.locked.filter(o => o !== id) })}>−</button><button className="chip" aria-label={`Escludi ${c?.n ?? id}`} onClick={() => update({ cards: cube.cards.filter(o => o !== id), locked: cube.locked.filter(o => o !== id), excluded: [...cube.excluded, id] })}>Escludi</button></div>; })}</div>
        {cube.excluded.length > 0 && <button className="chip" onClick={() => update({ excluded: [] })}>Riammetti {cube.excluded.length} carte escluse</button>}
        <h3>Disponibili da aggiungere</h3><p>Prime 24 corrispondenze: usa ricerca e sezione per trovare alternative.</p><div className="available-cards">{additions.map(c => <div key={c.o}><button className="text-button" onClick={() => setInspect(c.o)}>{c.it || c.n}<small>{SECTION_NAMES[section(c)]} · mana {c.v}</small></button><button className="chip" aria-label={`Aggiungi ${c.n}`} onClick={() => update({ cards: [...cube.cards, c.o] })}>+</button></div>)}</div>
      </section>
    </>}

    </fieldset>
  </div>;
}
