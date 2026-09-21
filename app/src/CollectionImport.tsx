import { useRef, useState } from 'react';
import { db, cardById } from './db';
import { parseBackupText, serializeBackup, MAX_BACKUP_BYTES, type CollectionBackup } from './collection-backup';
import { importCollection, useProfiles } from './profiles';

export function downloadJson(name: string, value: string) {
  const url = URL.createObjectURL(new Blob([value], { type: name.endsWith('.json') ? 'application/json' : 'text/plain;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CollectionImport({ onImported, busy, setBusy }: { onImported: () => Promise<void>; busy: boolean; setBusy: (v: boolean) => void }) {
  const { profiles, active, select, refresh } = useProfiles();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<CollectionBackup | null>(null);
  const [target, setTarget] = useState(active);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'add' | 'replace'>('add');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); setMessage(''); try { await fn(); } catch(e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return <section className="import-panel" aria-label="Importa ed esporta collezione">
    <div className="dactions">
      <button type="button" className="chip" disabled={busy} onClick={() => fileInput.current?.click()}>Importa collezione</button>
      <button type="button" className="chip" disabled={busy} onClick={() => void run(async () => {
      const owned = await db.owned.where('profileId').equals(active).toArray();
      downloadJson('deckforge-collezione.json', serializeBackup({ version: 2, exportedAt: Date.now(), owned, decks: [] }));
      setMessage('Collezione esportata.');
    })}>Esporta</button></div>
    <input ref={fileInput} hidden aria-label="Seleziona file JSON della collezione" type="file" accept=".json,application/json" disabled={busy} onChange={e => {
      const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
      setPending(null);
      void run(async () => { if (file.size > MAX_BACKUP_BYTES) throw new Error('File troppo grande (massimo 5 MB).'); const result = parseBackupText(await file.text()); if (!result.ok) throw new Error(result.error); setPending(result.backup); setTarget(active); setMode('add'); });
    }} />
    {pending && <div className="import-preview">
      <strong>{pending.owned.length} carte uniche · {pending.owned.reduce((s, r) => s + r.qty, 0)} copie</strong>
      <p>{pending.owned.filter(r => !cardById(r.o)).length} carte non riconosciute: saranno conservate.</p>
      <label>Destinatario<select aria-label="Destinatario importazione" disabled={busy} value={target} onChange={e => setTarget(e.target.value)}>{profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}<option value="">Crea nuova persona…</option></select></label>
      {!target && <label>Nome della nuova persona<input maxLength={80} disabled={busy} value={name} onChange={e => setName(e.target.value)} /></label>}
      {target && <label>Come importare<select disabled={busy} value={mode} onChange={e => setMode(e.target.value as 'add' | 'replace')}><option value="add">Aggiungi: somma le quantità</option><option value="replace">Sostituisci la collezione di questa persona</option></select></label>}
      <p>{target ? mode === 'add' ? 'Le quantità del file saranno sommate a quelle presenti.' : 'Tutte le carte di questa persona saranno sostituite con il contenuto del file.' : 'La persona verrà creata insieme alla sua collezione.'} Le altre collezioni restano invariate.</p>
      {pending.decks.length > 0 && <p>Il file contiene anche {pending.decks.length} mazzi: questa operazione importa soltanto la collezione.</p>}
      <div className="dactions"><button className="cta" disabled={busy || (!target && !name.trim())} onClick={() => void run(async () => {
        const id = await importCollection(pending.owned, target, name, mode); await refresh(); select(id); setPending(null); await onImported(); setMessage('Collezione importata.');
      })}>{target ? 'Conferma importazione' : 'Crea e importa'}</button><button className="chip" disabled={busy} onClick={() => setPending(null)}>Annulla</button></div>
    </div>}
    {message && <p className="ok" role="status">{message}</p>}{error && <p className="err" role="alert">{error}</p>}
  </section>;
}
