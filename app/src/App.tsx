import { useEffect, useState, useSyncExternalStore } from 'react';
import { CARDS, ensureIndex } from './db';
import { matcher } from './matcher';
import ScanView from './views/ScanView';
import CollectionView from './views/CollectionView';
import DecksView from './views/DecksView';
import SettingsView from './views/SettingsView';

import { subscribeOffline, getOfflineState } from './offline';

function NavIcon({ name }: { name: string }) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {name === 'scan' && <><path d="M3 6h4l2-3h6l2 3h4v15H3z" /><circle cx="12" cy="13" r="4" /></>}
    {name === 'collection' && <><path d="M6 3h14v18H6a3 3 0 0 1 0-6h14M3 18V6a3 3 0 0 1 3-3" /></>}
    {name === 'decks' && <><path d="m12 2 8 5v10l-8 5-8-5V7zM12 12v10M4 7l8 5 8-5" /></>}
    {name === 'settings' && <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="8" cy="6" r="2" fill="var(--panel)" /><circle cx="16" cy="12" r="2" fill="var(--panel)" /><circle cx="10" cy="18" r="2" fill="var(--panel)" /></>}
  </svg>;
}

type Tab = 'scan' | 'collection' | 'decks' | 'settings';

export default function App() {
  const offline = useSyncExternalStore(subscribeOffline, getOfflineState);
  const [status, setStatus] = useState('Avvio…');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('scan');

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
    <div className="app">
      <div className={`offline-status ${offline}`} role="status">{offline === "ready" ? "Disponibile offline" : offline === "error" ? "Download offline non riuscito: riapri con rete e riprova." : offline === "development" ? "Anteprima sviluppo: offline non attivo" : "Preparazione offline: mantieni la connessione…"}</div>
      <div className="app-workspace">
      <main>
        {tab === 'scan' && <ScanView />}
        {tab === 'collection' && <CollectionView />}
        {tab === 'decks' && <DecksView />}
        {tab === 'settings' && <SettingsView />}
      </main>
      <div id="card-overlay" />
      </div>
      <nav className="tabs" aria-label="Navigazione principale">
        <button className={tab === 'scan' ? 'on' : ''} aria-current={tab === 'scan' ? 'page' : undefined} onClick={() => setTab('scan')}>
          <NavIcon name="scan" /><span>Scansiona</span>
        </button>
        <button className={tab === 'collection' ? 'on' : ''} aria-current={tab === 'collection' ? 'page' : undefined} onClick={() => setTab('collection')}>
          <NavIcon name="collection" /><span>Collezione</span>
        </button>
        <button className={tab === 'decks' ? 'on' : ''} aria-current={tab === 'decks' ? 'page' : undefined} onClick={() => setTab('decks')}>
          <NavIcon name="decks" /><span>Mazzi</span>
        </button>
        <button className={tab === 'settings' ? 'on' : ''} aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => setTab('settings')}>
          <NavIcon name="settings" /><span>Impostazioni</span>
        </button>
      </nav>
    </div>
  );
}
