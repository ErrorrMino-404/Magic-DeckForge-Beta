import { useEffect, useState } from 'react';
import FullBackupControls from '../FullBackup';
import { applyUpdate, buildId, checkForUpdate } from '../offline';
import { CARDS, installCatalogCards } from '../db';
import { fetchSetCards, recentSets, type ScryfallSet } from '../catalog-sync';
import { matcher } from '../matcher';
import {
  AI_DEFAULTS, aiEnabled, loadAiSettings, maskKey, saveAiSettings, testConnection,
  type AiSettings,
} from '../ai';

/**
 * Impostazioni dell'assistente AI.
 *
 * La chiave resta su questo dispositivo, in IndexedDB, e viene mandata solo a
 * Google quando si preme "Costruisci con l'AI". Senza chiave l'app e'
 * esattamente quella di prima: offline, deterministica, muta.
 */
export default function SettingsView() {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [draftKey, setDraftKey] = useState('');
  const [editingKey, setEditingKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [sets, setSets] = useState<ScryfallSet[]>([]);
  const [setCode, setSetCode] = useState('');
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [catalogProgress, setCatalogProgress] = useState('');
  const [catalogMsg, setCatalogMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { loadAiSettings().then(setSettings) }, []);

  if (!settings) return <div className="pad"><div className="spinner" /></div>;

  const update = async (patch: Partial<AiSettings>) => {
    const next = await saveAiSettings({ ...settings, ...patch });
    setSettings(next);
    return next;
  };

  const on = aiEnabled(settings);

  return (
    <div className="settings">
      <FullBackupControls />
      <div className="dhead">
        <h2>Impostazioni</h2>
        <span>{on ? 'assistente attivo' : 'assistente spento'}</span>
      </div>

      <div className="block">
        <div className="bhead"><span>Assistente AI</span><em>{on ? 'acceso' : 'spento'}</em></div>
        <p className="hint">
          Con una chiave Google AI Studio, DeckForge puo' chiedere a Gemini quale nucleo
          di carte sfrutta meglio un comandante: combo e sinergie, la parte che il
          punteggio numerico non sa vedere. Curva, ruoli e terre restano al motore locale.
        </p>
        <p className="notice">
          E' l'unica funzione che manda dati fuori dal telefono. Escono il comandante e
          le carte candidate (nome e testo, dati pubblici di Scryfall), non la collezione
          intera ne' i mazzi salvati. Senza chiave non parte nessuna chiamata.
        </p>

        <label className="field">
          Chiave API
          {on && !editingKey ? (
            <div className="keyrow">
              <code>{maskKey(settings.key)}</code>
              <button onClick={() => { setDraftKey(''); setEditingKey(true) }}>Cambia</button>
              <button className="danger" disabled={busy} onClick={async () => {
                await update({ key: '' });
                setMsg({ ok: true, text: 'Chiave rimossa: l assistente e spento.' });
              }}>Rimuovi</button>
            </div>
          ) : (
            <div className="keyrow">
              <input type="password" autoComplete="off" spellCheck={false} placeholder="AIza…"
                value={draftKey} onChange={(e) => setDraftKey(e.target.value)} />
              <button className="primary" disabled={busy || !draftKey.trim()} onClick={async () => {
                await update({ key: draftKey.trim() });
                setDraftKey('');
                setEditingKey(false);
                setMsg({ ok: true, text: 'Chiave salvata su questo dispositivo.' });
              }}>Salva</button>
              {on && <button onClick={() => { setDraftKey(''); setEditingKey(false) }}>Annulla</button>}
            </div>
          )}
        </label>
        <p className="hint">
          Si ottiene su aistudio.google.com. Resta su questo dispositivo e in questo
          browser: cancellare i dati del sito la cancella.
        </p>

        <label className="field">
          Modello
          <input value={settings.model} spellCheck={false}
            onChange={(e) => setSettings({ ...settings, model: e.target.value })}
            onBlur={(e) => update({ model: e.target.value })} />
        </label>
        <p className="hint">
          Predefinito <code>{AI_DEFAULTS.model}</code>. E' modificabile perche' i nomi dei
          modelli cambiano piu' in fretta di questa app.
        </p>

        <label className="field">
          Carte inviate al modello: <b>{settings.poolSize}</b>
          <input type="range" min={60} max={500} step={20} value={settings.poolSize}
            onChange={(e) => setSettings({ ...settings, poolSize: Number(e.target.value) })}
            onPointerUp={(e) => update({ poolSize: Number((e.target as HTMLInputElement).value) })} />
        </label>
        <label className="field">
          Carte scelte dall AI: <b>{settings.coreSize}</b>
          <input type="range" min={10} max={60} step={2} value={settings.coreSize}
            onChange={(e) => setSettings({ ...settings, coreSize: Number(e.target.value) })}
            onPointerUp={(e) => update({ coreSize: Number((e.target as HTMLInputElement).value) })} />
        </label>
        <p className="hint">
          Piu' carte inviate significa piu' scelta e una chiamata piu' costosa. Le carte
          scelte dall AI restano fisse nel mazzo: le altre {99 - settings.coreSize} circa
          le decide il motore locale.
        </p>

        <div className="dactions">
          <button disabled={!on || busy} onClick={async () => {
            setBusy(true); setMsg(null);
            try { setMsg({ ok: true, text: await testConnection(settings) }) }
            catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Prova non riuscita.' }) }
            finally { setBusy(false) }
          }}>{busy ? 'Provo…' : 'Prova la connessione'}</button>
        </div>
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}
      </div>

      <div className="card">
        <h3>Aggiorna le carte</h3>
        <p className="hint">
          Scarica direttamente da Scryfall le carte di un'espansione. Le nuove carte
          diventano disponibili nella ricerca e nella scansione anche senza una nuova
          pubblicazione del sito. Il download richiede una connessione; poi restano
          su questo dispositivo anche offline. Per verificare una carta usa
          <b> Scansiona → Cerca per nome</b>: in Collezione compaiono solo le carte
          che hai già aggiunto.
        </p>
        <div className="dactions">
          <button disabled={catalogBusy} onClick={async () => {
            setCatalogBusy(true); setCatalogMsg(null); setCatalogProgress('Cerco le espansioni…');
            try {
              const found = await recentSets();
              setSets(found);
              if (found.length) setSetCode(found[0].code);
              setCatalogProgress('');
            } catch (e) {
              setCatalogMsg({ ok: false, text: e instanceof Error ? e.message : 'Ricerca non riuscita.' });
              setCatalogProgress('');
            } finally { setCatalogBusy(false); }
          }}>Trova espansioni recenti</button>
        </div>
        {sets.length > 0 && <label className="field">Espansione
          <select value={sets.some(set => set.code === setCode) ? setCode : ''}
            onChange={event => setSetCode(event.target.value)}>
            {!sets.some(set => set.code === setCode) && <option value="">Scegli un'espansione</option>}
            {sets.map(set => <option key={set.code} value={set.code}>
              {set.name} ({set.code.toUpperCase()}) · {set.released_at}
            </option>)}
          </select>
        </label>}
        <label className="field">Codice espansione Scryfall
          <input value={setCode} maxLength={8} spellCheck={false} autoCapitalize="none"
            placeholder="es. EOE" onChange={event => setSetCode(event.target.value.trim())} />
        </label>
        <div className="dactions">
          <button className="primary" disabled={catalogBusy || !setCode.trim()} onClick={async () => {
            setCatalogBusy(true); setCatalogMsg(null);
            try {
              const cards = await fetchSetCards(setCode.trim(), setCatalogProgress,
                new Map(CARDS.map(card => [card.o, card])));
              setCatalogProgress('Salvo il catalogo sul dispositivo…');
              const result = await installCatalogCards(cards);
              matcher.build(CARDS);
              setCatalogMsg({ ok: true, text: `${cards.length} carte lette: ${result.added} nuove, ${result.updated} già presenti aggiornate. Prova una carta in Scansiona → Cerca per nome.` });
            } catch (e) {
              setCatalogMsg({ ok: false, text: e instanceof Error ? e.message : 'Aggiornamento non riuscito.' });
            } finally { setCatalogBusy(false); setCatalogProgress(''); }
          }}>{catalogBusy ? 'Attendi…' : 'Scarica espansione'}</button>
        </div>
        {catalogProgress && <p role="status" className="hint">{catalogProgress}</p>}
        {catalogMsg && <p role={catalogMsg.ok ? 'status' : 'alert'} className={catalogMsg.ok ? 'ok' : 'err'}>{catalogMsg.text}</p>}
        <p className="hint">Il catalogo distingue le carte per ID Oracle: le ristampe
          aggiornano la stessa carta. I tag strategici delle nuove carte arrivano
          con il successivo aggiornamento completo del sito.</p>
      </div>

      <div className="card">
        <h3>Versione</h3>
        <p className="hint">
          Build in uso: <b>{buildId}</b>. Qui controlli se è stata pubblicata una
          nuova versione dell'app. Per scaricare le carte di una nuova espansione
          usa <b>Aggiorna le carte</b> qui sopra.
        </p>
        <div className="dactions">
          <button disabled={updating} onClick={async () => {
            setUpdating(true);
            try { await checkForUpdate(); await applyUpdate(); }
            finally { setUpdating(false); }
          }}>{updating ? 'Aggiorno…' : 'Cerca aggiornamenti'}</button>
        </div>
      </div>
    </div>
  );
}
