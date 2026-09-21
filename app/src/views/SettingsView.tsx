import { useEffect, useState } from 'react';
import FullBackupControls from '../FullBackup';
import { applyUpdate, buildId, checkForUpdate } from '../offline';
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
        <h3>Versione</h3>
        <p className="hint">
          Build in uso: <b>{buildId}</b>. Se il telefono mostra ancora la versione
          vecchia, tocca qui: l app cerca gli aggiornamenti e si ricarica.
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
