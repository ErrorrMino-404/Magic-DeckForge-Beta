import { ProfileProvider, ProfilePicker, useProfiles } from './profiles';
import CubeView from './views/CubeView';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CARDS, ensureIndex } from './db';
import { matcher } from './matcher';
import ScanView from './views/ScanView';
import CollectionView from './views/CollectionView';
import DecksView, { LinkedDeckView } from './views/DecksView';
import CardSheet from './CardSheet';
import { NavigationContext, type Inspection, type Tab } from './navigation';
import type { SavedDeck } from './types';
import SettingsView from './views/SettingsView';

import { subscribeOffline, getOfflineState } from './offline';

function NavIcon({ name }: { name: string }) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name === 'scan' && <><path d="M3 6h4l2-3h6l2 3h4v15H3z" /><circle cx="12" cy="13" r="4" /></>}
    {name === 'collection' && <><path d="M6 3h14v18H6a3 3 0 0 1 0-6h14M3 18V6a3 3 0 0 1 3-3" /></>}
    {name === 'decks' && <><rect x="8" y="3" width="12" height="17" rx="2" /><path d="M5 6H4v15h12v-1" /></>}
    {name === 'cube' && <><path d="m12 2 8 5v10l-8 5-8-5V7zM12 12v10M4 7l8 5 8-5" /></>}
    {name === 'settings' && <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" fill="var(--panel)" /><circle cx="16" cy="12" r="2" fill="var(--panel)" /><circle cx="10" cy="18" r="2" fill="var(--panel)" /></>}
  </svg>;
}

type Location = { tab: Tab; deckId?: string; cardId?: string };
type ReturnPoint = { location: Location; inspection: Inspection | null; cardLink: boolean };
const locationKey = (location: Location) => location.deckId ? `deck:${location.deckId}` : `${location.tab}:${location.cardId ?? ""}`;

export default function App() { return <ProfileProvider><Workspace /></ProfileProvider>; }

function Workspace() {
  const { active } = useProfiles();
  const offline = useSyncExternalStore(subscribeOffline, getOfflineState);
  const [status, setStatus] = useState('Avvio…');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [location, setLocation] = useState<Location>({ tab: 'scan' });
  const tab = location.tab;
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [history, setHistory] = useState<ReturnPoint[]>([]);
  const previousCard = history[history.length - 1]?.inspection?.card;
  const [openedDecks, setOpenedDecks] = useState<SavedDeck[]>([]);
  const dirtyDecks = useRef(new Set<string>());
  const [visited, setVisited] = useState<Tab[]>(['scan']);
  const main = useRef<HTMLElement>(null);
  const scrollPositions = useRef<Record<string, number>>({});
  const lastLocations = useRef<Partial<Record<Tab, Location>>>({});
  const routeKey = locationKey(location);
  const changeLocation = (next: Location) => {
    scrollPositions.current[routeKey] = main.current?.scrollTop ?? 0;
    lastLocations.current[location.tab] = location;
    setVisited(tabs => tabs.includes(next.tab) ? tabs : [...tabs, next.tab]);
    setLocation(next);
  };
  const navigate = (next: Tab) => {
    setInspection(null); setHistory([]);
    changeLocation(next === tab ? { tab: next } : lastLocations.current[next] ?? { tab: next });
  };
  const follow = (next: Location, nextInspection: Inspection | null = null) => {
    setHistory(points => [...points, { location, inspection, cardLink: nextInspection !== null }]);
    setInspection(nextInspection);
    changeLocation(next);
  };
  const closeInspection = () => {
    setInspection(null);
    setHistory(points => points.slice(0, points.map(point => point.cardLink).lastIndexOf(false) + 1));
  };
  const back = () => {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory(points => points.slice(0, -1));
    setInspection(previous.inspection);
    changeLocation(previous.location);
  };
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = scrollPositions.current[routeKey] ?? 0;
  }, [routeKey]);
  useEffect(() => { setInspection(null); setHistory([]); }, [active]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await ensureIndex((m) => alive && setStatus(m));
        // Il matcher lavora in memoria: 30k nomi, ~150 ms una volta sola.
        setStatus('Preparo la ricerca…');
        matcher.build(CARDS);
        if (alive) setReady(true);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { alive = false };
  }, []);

  if (error) return (
    <div className="boot">
      <h1>DeckForge</h1>
      <p className="err">Errore: {error}</p>
    </div>
  );

  if (!ready) return (
    <div className="boot">
      <h1>DeckForge</h1>
      <div className="spinner" />
      <p>{status}</p>
      <small>Primo avvio: resta online fino alla conferma del download.</small>
    </div>
  );

  return (
    <NavigationContext.Provider value={{ navigate, openCard: (card, required) => setInspection({ card, required }),
      openDeck: deck => {
        setOpenedDecks(decks => decks.some(saved => saved.id === deck.id)
          ? decks.map(saved => saved.id === deck.id && saved.updatedAt !== deck.updatedAt && !dirtyDecks.current.has(deck.id) ? deck : saved)
          : [...decks, deck]);
        follow({ tab: 'decks', deckId: deck.id });
      },
      openCollection: card => follow({ tab: 'collection', cardId: card.o }),
    }}>
    <div className={tab === 'cube' ? 'app cube-app' : 'app'}>
      <div className="app-brand"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="28" height="28" /><strong>DeckForge</strong></div>
      <div className={`offline-status ${offline}`} role="status">{offline === "ready" ? "Disponibile offline" : offline === "error" ? "Download offline non riuscito: riapri con rete e riprova." : offline === "development" ? "Anteprima sviluppo: offline non attivo" : "Preparazione offline: mantieni la connessione…"}</div>
      <div className="app-workspace">
      <main ref={main} className={tab === 'scan' ? 'scan-main' : undefined}>
        {history.length > 0 && <button className="context-back" onClick={back}>← Torna a {history[history.length - 1].inspection?.card.it || history[history.length - 1].inspection?.card.n || 'schermata precedente'}</button>}
        {tab !== 'cube' && tab !== 'settings' && <ProfilePicker />}
        {tab === 'scan' && <ScanView key={active} />}
        {visited.includes('collection') && <div hidden={tab !== 'collection'}><CollectionView key={active} focusedCard={location.cardId} /></div>}
        {visited.includes('decks') && <div hidden={tab !== 'decks' || !!location.deckId}><DecksView visible={tab === 'decks' && !location.deckId} /></div>}
        {openedDecks.map(deck => <div key={deck.id} hidden={location.deckId !== deck.id}>
          <LinkedDeckView saved={deck} onBack={history.length ? back : () => navigate('decks')}
            onSaved={updated => setOpenedDecks(decks => decks.map(saved => saved.id === updated.id ? updated : saved))}
            onDirtyChange={dirty => { if (dirty) dirtyDecks.current.add(deck.id); else dirtyDecks.current.delete(deck.id); }} />
        </div>)}
        {tab === 'settings' && <SettingsView />}
        {visited.includes('cube') && <div hidden={tab !== 'cube'}><CubeView /></div>}

      </main>
      <div id="card-overlay" />
      {inspection && <CardSheet key={`${active}:${inspection.card.o}`} card={inspection.card} required={inspection.required}
        inCollection={tab === 'collection'} onClose={closeInspection} onBack={history.length ? back : undefined}
        backLabel={previousCard ? `Torna a ${previousCard.it || previousCard.n}` : undefined}
        onOpenRelated={card => follow(location, { card })} /> }
      </div>
      {/* Barra sospesa: Scansiona sta al centro perche' e' il modo principale
          di far entrare carte nell'app. L'ordine degli altri resta quello di
          sempre, solo spostato ai lati. */}
      <nav className="tabs" aria-label="Navigazione principale">
        <button className={tab === 'collection' ? 'on' : ''} aria-current={tab === 'collection' ? 'page' : undefined} onClick={() => navigate('collection')}>
          <NavIcon name="collection" /><span>Collezione</span>
        </button>
        <button className={tab === 'decks' ? 'on' : ''} aria-current={tab === 'decks' ? 'page' : undefined} onClick={() => navigate('decks')}>
          <NavIcon name="decks" /><span>Mazzi</span>
        </button>
        <button className={tab === 'scan' ? 'scan-tab on' : 'scan-tab'} aria-current={tab === 'scan' ? 'page' : undefined} onClick={() => navigate('scan')}>
          <span className="scan-disc"><NavIcon name="scan" /></span><span>Scansiona</span>
        </button>
        <button className={tab === 'cube' ? 'on' : ''} aria-current={tab === 'cube' ? 'page' : undefined} onClick={() => navigate('cube')}><NavIcon name="cube" /><span>Cubo</span></button>
        <button className={tab === 'settings' ? 'on' : ''} aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => navigate('settings')}>
          <NavIcon name="settings" /><span>Impostazioni</span>
        </button>
      </nav>
    </div>
    </NavigationContext.Provider>
  );
}
