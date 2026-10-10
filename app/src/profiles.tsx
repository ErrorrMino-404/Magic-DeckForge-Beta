import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { db } from './db';
import type { Owned, Profile } from './types';

const Context = createContext<{ profiles: Profile[]; active: string; select: (id: string) => void; refresh: () => Promise<void> }>({ profiles: [], active: 'default', select: () => {}, refresh: async () => {} });
export const useProfiles = () => useContext(Context);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [active, setActive] = useState('default');
  const [error, setError] = useState('');
  const refresh = async () => { setProfiles(await db.profiles.toArray()); };
  useEffect(() => { void (async () => {
    await db.open();
    await db.transaction('rw', db.profiles, async () => {
      if (!await db.profiles.count()) await db.profiles.add({ id: 'default', name: 'La mia collezione', createdAt: Date.now() });
    });
    const list = await db.profiles.toArray();
    const saved = (await db.meta.get('activeProfile'))?.value;
    setActive(list.some(p => p.id === saved) ? String(saved) : list[0].id);
    setProfiles(list);
  })().catch(e => setError(String(e))); }, []);
  const select = (id: string) => { setActive(id); void db.meta.put({ key: 'activeProfile', value: id }).catch(e => setError(String(e))); };
  if (error) return <p className="err" role="alert">{error}</p>;
  if (!profiles.length) return <div className="pad">Carico le collezioni…</div>;
  return <Context.Provider value={{ profiles, active, select, refresh }}>{children}</Context.Provider>;
}

export async function importCollection(rows: Owned[], target: string, newName: string, mode: 'add' | 'replace') {
  const name = newName.trim();
  if (!target && (!name || name.length > 80)) throw new Error('Inserisci un nome da 1 a 80 caratteri.');
  const id = target || crypto.randomUUID();
  await db.transaction('rw', db.profiles, db.owned, async () => {
    if (target && !await db.profiles.get(target)) throw new Error('Profilo non trovato.');
    if (!target) await db.profiles.add({ id, name, createdAt: Date.now() });
    if (mode === 'replace') await db.owned.where('profileId').equals(id).delete();
    for (const row of rows) {
      const previous = mode === 'add' ? await db.owned.get([id, row.o]) : undefined;
      const qty = row.qty + (previous?.qty ?? 0);
      const foil = row.foil + (previous?.foil ?? 0);
      if (!Number.isSafeInteger(qty) || !Number.isSafeInteger(foil)) throw new Error('Quantità troppo grande.');
      await db.owned.put({ ...row, profileId: id, qty, foil });
    }
  });
  return id;
}

export function ProfilePicker() {
  const { profiles, active, select, refresh } = useProfiles();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <div className="profile-bar">
    <label>Collezione di <select aria-label="Collezione di" value={active} onChange={e => select(e.target.value)}>{profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <button className="chip" onClick={() => setAdding(!adding)}>+ Persona</button>
    {adding && <form className="inline-form" onSubmit={async e => { e.preventDefault(); setBusy(true); try { const id = await importCollection([], '', name, 'add'); await refresh(); select(id); setAdding(false); setName(''); } catch(e) { setError(String(e)); } finally { setBusy(false); } }}><input aria-label="Nome persona" placeholder="Nome della persona" maxLength={80} value={name} onChange={e => setName(e.target.value)} required /><button className="chip" disabled={busy}>Crea</button></form>}
    {error && <span className="err" role="alert">{error}</span>}
  </div>;
}
