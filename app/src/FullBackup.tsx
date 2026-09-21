import { useState } from 'react';
import { db } from './db';
import { downloadJson } from './CollectionImport';
import { parseBackupText } from './collection-backup';
import { validateFullBackup, type FullBackup } from './full-backup';
import { useProfiles } from './profiles';

export default function FullBackupControls() {
  const { active, refresh } = useProfiles();
  const [pending, setPending] = useState<FullBackup | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); setMessage(''); try { await fn(); } catch(e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return <section className="cube-panel"><h2>Backup completo</h2><p>Salva tutte le persone, le collezioni, i mazzi e i cubi. Le chiavi API non sono incluse.</p>
    <button className="chip" disabled={busy} onClick={() => void run(async () => {
      const value = await db.transaction('r', db.profiles, db.owned, db.decks, db.cubes, async () => validateFullBackup({ kind: 'deckforge-full', version: 1, profiles: await db.profiles.toArray(), owned: await db.owned.toArray(), decks: await db.decks.toArray(), cubes: await db.cubes.toArray() }));
      downloadJson('deckforge-backup-completo.json', JSON.stringify(value)); setMessage('Backup esportato.');
    })}>Esporta tutto</button>
    <label>Ripristina backup<input type="file" accept=".json,application/json" disabled={busy} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setPending(null); void run(async () => {
      if (file.size > 20 * 1024 * 1024) throw new Error('Backup troppo grande (massimo 20 MB).');
      const text = await file.text(); const value = JSON.parse(text);
      if (value.kind === 'deckforge-full') setPending(validateFullBackup(value));
      else { const legacy = parseBackupText(text); if (!legacy.ok) throw new Error(legacy.error); const profile = await db.profiles.get(active); setPending(validateFullBackup({ kind: 'deckforge-full', version: 1, profiles: [profile], owned: legacy.backup.owned.map(r => ({ ...r, profileId: active })), decks: legacy.backup.decks, cubes: [] })); }
    }); }} /></label>
    {pending && <div className="import-preview"><strong>{pending.profiles.length} persone · {pending.owned.length} righe · {pending.decks.length} mazzi · {pending.cubes.length} cubi</strong><p>I profili presenti nel file riavranno esattamente la collezione del backup. I mazzi e i cubi con lo stesso ID saranno aggiornati; gli altri dati saranno conservati.</p><div className="dactions"><button className="cta" disabled={busy} onClick={() => void run(async () => {
      await db.transaction('rw', db.profiles, db.owned, db.decks, db.cubes, async () => {
        for (const p of pending.profiles) { await db.profiles.put(p); await db.owned.where('profileId').equals(p.id).delete(); }
        await db.owned.bulkPut(pending.owned); await db.decks.bulkPut(pending.decks); await db.cubes.bulkPut(pending.cubes);
      }); await refresh(); setPending(null); setMessage('Backup ripristinato.');
    })}>Conferma ripristino</button><button className="chip" disabled={busy} onClick={() => setPending(null)}>Annulla</button></div></div>}
    {message && <p className="ok" role="status">{message}</p>}{error && <p className="err" role="alert">{error}</p>}
  </section>;
}
