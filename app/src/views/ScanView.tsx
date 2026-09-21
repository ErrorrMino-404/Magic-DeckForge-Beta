import ManaText from '../ManaText';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AUTO, extractTitle, frameIsReadable, initOcr, probeTitle, readTitle,
  signatureDistance, startCamera, stopCamera, type CropStats } from '../scanner';
import { cardRect, TITLE } from '../camera-geometry';
import { matcher, type Candidate } from '../matcher';
import { db } from '../db';
import { useProfiles } from '../profiles';
import { imageUrl, type Card, type Owned } from '../types';


/**
 * Trasforma un fallimento in un consiglio. Senza questo l'utente vede solo
 * "non trovata" e non ha modo di capire se il problema sia la luce, la
 * distanza o l'inquadratura: le tre cause sono distinguibili dai numeri del
 * ritaglio, e sono tre gesti diversi da fare.
 */
function diagnose(text: string, confidence: number, s: CropStats): string {
  const letto = text ? `Letto "${text}" (confidenza ${Math.round(confidence)}%).` : 'Non ho letto alcun testo.';

  if (s.sourceWidth < 120) {
    return `${letto} La carta e troppo lontana: avvicinala fino a riempire il riquadro.`;
  }
  if (s.mean < 55) {
    return `${letto} L inquadratura e troppo scura: porta la carta verso una luce.`;
  }
  if (s.mean > 215) {
    return `${letto} C e troppa luce sul titolo: inclina la carta per togliere il riflesso.`;
  }
  if (s.contrast < 45) {
    return `${letto} Il titolo si stacca poco dallo sfondo: cambia angolo o illuminazione.`;
  }
  if (!text) {
    return `${letto} Controlla che nella striscia qui sopra si veda il nome, non l illustrazione.`;
  }
  return `${letto} Il testo non corrisponde a nessuna carta: mettilo a fuoco, oppure cerca il nome a mano.`;
}

export default function ScanView() {
  const { active } = useProfiles();
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const crop = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const scanning = useRef(false);
  const adding = useRef(false);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [cameraReady, setCameraReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [raw, setRaw] = useState('');
  const [hits, setHits] = useState<Candidate[]>([]);
  const [added, setAdded] = useState('');
  const [undo, setUndo] = useState<{ before?: Owned; after: Owned } | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [manual, setManual] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [auto, setAuto] = useState(true);
  const [readiness, setReadiness] = useState(0);
  const probeCanvas = useRef<HTMLCanvasElement>(null);
  const lastSig = useRef<Uint8Array | null>(null);
  const triedSig = useRef<Uint8Array | null>(null);
  const scanRef = useRef<() => void>(() => {});

  // Each successful addition gets a fresh five-second undo window.
  useEffect(() => {
    if (!added && !undo) return;
    const timeout = window.setTimeout(() => {
      setAdded('');
      setUndo(null);
    }, 5_000);
    return () => window.clearTimeout(timeout);
  }, [added, undo]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setDimensions({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    const pause = () => {
      generation.current++;
      stopCamera(stream.current);
      stream.current = null;
      setCameraReady(false);
      setStarting(false);
    };
    const visibility = () => { if (document.hidden) pause(); };
    document.addEventListener('visibilitychange', visibility);
    return () => { pause(); observer.disconnect(); document.removeEventListener('visibilitychange', visibility); };
  }, []);

  const start = async () => {
    if (!video.current || starting) return;
    const token = ++generation.current;
    setStarting(true); setError('');
    stopCamera(stream.current);
    try {
      const current = await startCamera(video.current);
      if (token !== generation.current) { stopCamera(current); return; }
      stream.current = current;
      setCameraReady(true);
      // Warm up without masking camera errors or leaving rejected promises unhandled.
      void initOcr().catch(e => {
        if (token === generation.current) setError(e instanceof Error ? e.message : String(e));
      });
    } catch (e) {
      if (token === generation.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (token === generation.current) setStarting(false);
    }
  };

  const scan = async () => {
    if (!video.current || !crop.current || !cameraReady || scanning.current) return;
    scanning.current = true; setBusy(true); setError(''); setHits([]);
    const token = generation.current;
    try {
      // Due passate. La prima in scala di grigi, che e' quella che funziona
      // meglio su carte vere; se non trova nulla si ritenta binarizzando, che
      // ogni tanto salva le foto molto piatte. Costa un secondo in piu' solo
      // quando la prima e' gia' fallita.
      let text = '', confidence = 0, matches: Candidate[] = [];
      let stats = { mean: 0, contrast: 0, sourceWidth: 0 };
      for (const binarize of [false, true]) {
        stats = extractTitle(video.current, crop.current, { binarize });
        const read = await readTitle(crop.current);
        if (token !== generation.current) return;
        text = read.text;
        confidence = read.confidence;
        setRaw(binarize ? text + '  (2° tentativo)' : text);
        matches = matcher.search(text, 5);
        if (matches.length) break;
      }
      setHits(matches);
      if (!matches.length) setError(diagnose(text, confidence, stats));
    } catch (e) {
      if (token === generation.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      scanning.current = false; setBusy(false);
    }
  };

  const add = useCallback(async (card: Card) => {
    if (adding.current) return;
    adding.current = true; setError('');
    try {
      let qty = 0;
      let change: { before?: Owned; after: Owned } | null = null;
      await db.transaction('rw', db.owned, async () => {
        const prev = await db.owned.get([active, card.o]);
        qty = (prev?.qty ?? 0) + 1;
        const after = { profileId: active, o: card.o, qty, foil: prev?.foil ?? 0, addedAt: Date.now() };
        await db.owned.put(after);
        change = { before: prev, after };
      });
      setUndo(change);
      setAdded((card.it || card.n) + ' — ora ne hai ' + qty);
      setHits([]); setRaw(''); setManual(''); setSearchOpen(false);
    } catch {
      setError('Salvataggio non riuscito. Riprova prima di passare alla prossima carta.');
    } finally { adding.current = false; }
  }, [active]);

  const undoAdd = async () => {
    if (!undo || adding.current) return;
    adding.current = true; setUndoBusy(true); setError('');
    try {
      await db.transaction('rw', db.owned, async () => {
        const current = await db.owned.get([active, undo.after.o]);
        if (!current || current.qty !== undo.after.qty || current.foil !== undo.after.foil || current.addedAt !== undo.after.addedAt) {
          throw new Error('La quantità è cambiata. Correggila nella collezione.');
        }
        if (undo.before) await db.owned.put(undo.before);
        else await db.owned.delete([active, undo.after.o]);
      });
      setUndo(null); setAdded('Aggiunta annullata');
    } catch (e) { setError(e instanceof Error ? e.message : 'Non riesco ad annullare. Riprova.'); }
    finally { adding.current = false; setUndoBusy(false); }
  };

  const sheetOpen = hits.length > 0 || searchOpen;
  scanRef.current = scan;

  // Sorveglianza per la scansione automatica. Non fa OCR: guarda solo se
  // l'inquadratura e' ferma, esposta bene e piena di bordi (cioe' di testo).
  // Solo quando le tre cose reggono per qualche fotogramma di fila vale la
  // pena spendere il secondo di riconoscimento.
  useEffect(() => {
    if (!auto || !cameraReady || sheetOpen) { setReadiness(0); return; }

    let stabili = 0;
    const id = setInterval(() => {
      if (scanning.current || !video.current || !probeCanvas.current) return;
      const p = probeTitle(video.current, probeCanvas.current);
      if (!p) { stabili = 0; setReadiness(0); return; }

      const ferma = lastSig.current ? signatureDistance(lastSig.current, p.signature) <= AUTO.still : false;
      lastSig.current = p.signature;

      const leggibile = frameIsReadable(p);
      // Dopo un tentativo andato a vuoto non si riprova sulla stessa immagine:
      // senza questo l'app riproverebbe all'infinito sullo stesso fotogramma.
      const nuova = !triedSig.current || signatureDistance(triedSig.current, p.signature) >= AUTO.changed;

      if (ferma && leggibile && nuova) stabili++;
      else stabili = 0;
      setReadiness(Math.min(AUTO.frames, stabili));

      if (stabili >= AUTO.frames) {
        stabili = 0;
        triedSig.current = p.signature;
        scanRef.current();
      }
    }, AUTO.period);

    return () => { clearInterval(id); setReadiness(0); };
  }, [auto, cameraReady, sheetOpen]);

  const guide = cardRect(dimensions.width, dimensions.height);
  // Sul telefono l'inquadratura e il pulsante devono stare sotto gli occhi
  // insieme: si tiene la carta con una mano e non si puo' scorrere la pagina.
  // Percio' lo stage occupa lo spazio che avanza, la barra sotto e' fissa, e i
  // risultati compaiono SOPRA l'inquadratura invece di spingerla fuori.
  // Schermata di scatto, non un modulo: l'inquadratura occupa tutto e i
  // comandi ci galleggiano sopra. Cosi' la carta si vede grande — che e' anche
  // cio' che serve all'OCR, perche' piu' pixel finiscono nella fascia del
  // titolo — e il pollice trova l'otturatore dove se lo aspetta.
  return <div className="scan">
    <div className="stage" ref={stage}>
      <video ref={video} playsInline muted />
      {cameraReady && <div className={'guide r' + readiness} style={{ left: guide.x, top: guide.y, width: guide.w, height: guide.h }}>
        <i className="corner tl" /><i className="corner tr" /><i className="corner bl" /><i className="corner br" />
        <div className="titleband" style={{ left: TITLE.x * 100 + '%', top: TITLE.y * 100 + '%', width: TITLE.w * 100 + '%', height: TITLE.h * 100 + '%' }} />
      </div>}

      {!cameraReady && <div className="camoff">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />
        </svg>
        <p>Inquadra il titolo di una carta, in italiano o in inglese, riempiendo il riquadro con la carta.</p>
        <button className="shutter" onClick={start} disabled={starting}>{starting ? 'Avvio fotocamera…' : 'Avvia fotocamera'}</button>
        <button className="text-button" onClick={() => setSearchOpen(true)}>Cerca per nome</button>
      </div>}

      {/* Success messages sit below the title band, above the camera controls. */}
      {(added || error || (raw && !hits.length)) && !sheetOpen && <div role={error ? 'alert' : 'status'} className={'toast' + (error ? ' bad' : added ? ' good' : '')}>
        <span title={added && !error ? added : undefined}>{error || added || `Letto: “${raw}”`}</span>
        {undo && !error && <button className="text-button" aria-label="Annulla aggiunta" disabled={undoBusy} onClick={undoAdd}>Annulla</button>}
      </div>}

      <canvas ref={crop} className="cropstrip" hidden={!raw || sheetOpen} />
      <canvas ref={probeCanvas} hidden />

      {cameraReady && auto && !sheetOpen && !busy && readiness === 0 && !raw && !error && !added && <div className="autohint">
        Tieni ferma la carta dentro il riquadro: scansiono da solo
      </div>}

      {cameraReady && !sheetOpen && <div className="controls">
        <button className="round" onClick={() => setSearchOpen(true)} aria-label="Cerca il nome a mano">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
          </svg>
        </button>

        <button className="shot" onClick={scan} disabled={busy} aria-label={busy ? 'Lettura in corso' : 'Scansiona la carta'}>
          {busy
            ? <span className="spin" />
            : <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" />
                <path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                <line x1="3" y1="12" x2="21" y2="12" />
              </svg>}
        </button>

        <button className={'round' + (auto ? ' on' : '')} onClick={() => setAuto(a => !a)}
          aria-pressed={auto} aria-label={auto ? 'Scansione automatica attiva' : 'Scansione automatica disattivata'}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" />
            <path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" />
            {auto && <path d="m8.5 12 2.5 2.5 4.5-5" />}
          </svg>
        </button>
      </div>}

      {sheetOpen && <div className="sheet">
        <div className="sheettop">
          <span>{searchOpen && !hits.length ? 'Cerca una carta' : 'Quale carta è?'}</span>
          <button className="close" onClick={() => { setHits([]); setManual(''); setSearchOpen(false); }} aria-label="chiudi">✕</button>
        </div>

        {searchOpen && <div className="fallback">
          <input autoFocus value={manual} aria-label="Nome della carta, in italiano o in inglese"
            placeholder="Nome in italiano o in inglese"
            onChange={e => { setManual(e.target.value); setHits(matcher.search(e.target.value, 8)); }} />
        </div>}

        {/* Circa 2.100 carte su 30.800 non hanno mai avuto una stampa italiana
            -- soprattutto i prodotti Commander e le Secret Lair. Cercarle in
            italiano non puo' funzionare, e senza questo avviso sembra un
            difetto dell'app invece che un dato che non esiste. */}
        {searchOpen && manual.trim().length >= 3 && !hits.length && (
          <p className="hint">
            Nessuna corrispondenza. Alcune carte non sono mai state stampate in
            italiano, soprattutto quelle dei prodotti Commander: prova col nome inglese.
          </p>
        )}

        {!searchOpen && raw && <p className="raw">Letto: “{raw}”</p>}

        <ul className="hits">{hits.map(({ card, score, lang, matched }) => <li key={card.o}>
          <button aria-label={`Aggiungi alla collezione: ${matched}`} onClick={() => add(card)}><img src={imageUrl(card)} alt="" loading="lazy" />
            {/* Il nome mostrato e' quello che l'utente vede stampato sulla carta;
                l'inglese resta sotto, perche' e' l'identita' con cui la salviamo. */}
            <span className="nm">{matched}
              {lang === 'it' && <em className="alt">{card.n}</em>}
              <span className="match-confidence" aria-label={`Somiglianza del nome ${Math.round(score * 100)} per cento`}>
                <span className="confidence-track"><i style={{ width: `${Math.round(score * 100)}%` }} /></span>
                <small>{Math.round(score * 100)}% somiglianza</small>
              </span>
            </span>
            <span className="mv"><ManaText text={card.m} /></span><span className="sc" title={`Somiglianza del nome: ${Math.round(score * 100)}%`}>+ Aggiungi</span>
          </button></li>)}</ul>

        {error && !hits.length && <p role="alert" className="err">{error}</p>}
      </div>}
    </div>
  </div>;
}
