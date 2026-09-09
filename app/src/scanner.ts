import { createWorker, PSM, type Worker } from 'tesseract.js';
import { sourceCardRect, TITLE } from './camera-geometry';

/**
 * Scanner del nome carta.
 * Non leggiamo tutta la carta: ritagliamo la sola fascia del titolo e la
 * diamo a Tesseract in modalita' "riga singola". Meno pixel, meno rumore,
 * molta piu' precisione — e il matcher fuzzy assorbe gli errori residui.
 */



let worker: Worker | null = null;
let booting: Promise<Worker> | null = null;

export function ocrReady() { return worker !== null }

/** Tesseract pesa qualche MB: lo avviamo una volta sola e lo teniamo caldo. */
export async function initOcr(onLog?: (s: string) => void): Promise<Worker> {
  if (worker) return worker;
  if (booting) return booting;

  booting = (async () => {
    onLog?.('Avvio riconoscimento testo…');
    const base = new URL(import.meta.env.BASE_URL + 'tesseract/', location.href).href;
    // Inglese e italiano insieme: non sappiamo in che lingua sia stampata la
    // carta inquadrata, e Tesseract sceglie da solo cio' che spiega meglio i
    // pixel. Il matcher poi cerca in entrambi i nomi.
    const w = await createWorker(['eng', 'ita'], 1, {
      workerPath: new URL('worker.min.js', base).href,
      corePath: base,
      langPath: base,
      cachePath: 'deckforge-engita-fast-v1',
      errorHandler: () => { /* Job rejection is handled by the caller. */ },
    });
    await w.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_LINE,       // 7 = una riga di testo sola
      // Le vocali accentate servono ai nomi italiani (Citta', Perche'...).
      // Il matcher normalizza via gli accenti, ma darle a Tesseract migliora
      // il riconoscimento: senza, cerca di forzare la lettera in un'altra.
      tessedit_char_whitelist:
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
        + "ÀÈÉÌÒÙàèéìíîòóùú"
        + " ,.'-’",
      preserve_interword_spaces: '1',
    });
    worker = w;
    onLog?.('Pronto');
    return w;
  })().catch(error => {
    booting = null;
    throw new Error("Riconoscimento non disponibile. Completa il download online e riprova. " + (error instanceof Error ? error.message : String(error)));
  });

  return booting;
}

export async function stopOcr() {
  if (worker) { await worker.terminate(); worker = null; booting = null; }
}

export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('Apri DeckForge con un indirizzo HTTPS per usare la fotocamera.');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  });
  try {
    video.srcObject = stream;
    await video.play();
    return stream;
  } catch (error) {
    stopCamera(stream);
    throw error;
  }
}

export function stopCamera(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}


/**
 * Ritaglia il titolo e lo prepara per l'OCR: ingrandito, in scala di grigi,
 * binarizzato con Otsu. Se lo sfondo e' scuro (carte nere e blu) inverte,
 * perche' Tesseract lavora meglio con testo scuro su fondo chiaro.
 */
/**
 * Ritaglia la fascia del titolo e la prepara per l'OCR.
 *
 * Di norma NON binarizza. Su immagini di carte vere Tesseract legge il titolo
 * con confidenza 91-96%, e la sua binarizzazione adattiva e' molto migliore di
 * una soglia globale: i titoli Magic hanno sfondo sfumato e testurizzato, che
 * una soglia unica appiattisce distruggendo le lettere. Restano l'ingrandimento
 * e il contrasto, che aiutano sempre.
 *
 * `binarize` esiste solo come secondo tentativo, per le foto molto piatte dove
 * separare a forza testo e fondo puo' ancora salvare la lettura.
 */
/** Qualita' del ritaglio, per spiegare all'utente perche' non si legge. */
export interface CropStats {
  /** Luminosita' media 0-255: bassa = buio, alta = bruciato dal riflesso. */
  mean: number;
  /** Escursione fra i percentili 2 e 98: bassa = immagine piatta. */
  contrast: number;
  /** Larghezza in pixel sorgente: sotto ~120 il testo e' troppo piccolo. */
  sourceWidth: number;
}

export function extractTitle(
  video: HTMLVideoElement,
  out: HTMLCanvasElement,
  opts: { binarize?: boolean } = {},
): CropStats {
  const vw = video.videoWidth, vh = video.videoHeight;
  const card = sourceCardRect(vw, vh, video.clientWidth, video.clientHeight);

  const sx = card.x + card.w * TITLE.x;
  const sy = card.y + card.h * TITLE.y;
  const sw = card.w * TITLE.w;
  const sh = card.h * TITLE.h;

  const SCALE = 3;                              // Tesseract vuole testo alto
  out.width = Math.round(sw * SCALE);
  out.height = Math.round(sh * SCALE);
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, out.width, out.height);

  const img = ctx.getImageData(0, 0, out.width, out.height);
  const px = img.data;

  // Grigi + istogramma
  const hist = new Array(256).fill(0);
  const grey = new Uint8Array(px.length / 4);
  for (let i = 0, g = 0; i < px.length; i += 4, g++) {
    const v = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
    grey[g] = v;
    hist[v]++;
  }

  const total = grey.length;
  let lo = 0, hi = 255;

  // Soglia di Otsu: serve sia a decidere se invertire, sia (in ripiego) a
  // binarizzare davvero.
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const between = wB * wF * ((sumB / wB) - ((sum - sumB) / wF)) ** 2;
    if (between > best) { best = between; thr = t; }
  }

  // Tesseract vuole testo scuro su fondo chiaro. Se il fondo e' la minoranza
  // dei pixel chiari, la carta e' scura e va invertita.
  let light = 0;
  for (let g = 0; g < total; g++) if (grey[g] > thr) light++;
  const invert = light < total / 2;

  if (opts.binarize) {
    for (let i = 0, g = 0; i < px.length; i += 4, g++) {
      let on = grey[g] > thr;
      if (invert) on = !on;
      const v = on ? 255 : 0;
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
    lo = 0; hi = 255;
  } else {
    // Grigi con allungamento del contrasto sui percentili 2 e 98: ignora i
    // pochi pixel estremi (riflessi, bordo nero) che altrimenti schiaccerebbero
    // tutta la scala. Nessuna soglia: le sfumature restano per Tesseract.
    let acc = 0;
    const loCut = total * 0.02, hiCut = total * 0.98;
    for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc >= loCut) { lo = t; break; } }
    acc = 0;
    for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc >= hiCut) { hi = t; break; } }
    const span = Math.max(1, hi - lo);

    for (let i = 0, g = 0; i < px.length; i += 4, g++) {
      let v = Math.max(0, Math.min(255, Math.round(((grey[g] - lo) / span) * 255)));
      if (invert) v = 255 - v;
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  let sumGrey = 0;
  for (let g = 0; g < total; g++) sumGrey += grey[g];
  return { mean: Math.round(sumGrey / total), contrast: hi - lo, sourceWidth: Math.round(sw) };
}

/** Legge il titolo ritagliato. Restituisce testo grezzo e confidenza Tesseract. */
export async function readTitle(canvas: HTMLCanvasElement) {
  const w = await initOcr();
  const { data } = await w.recognize(canvas);
  return { text: (data.text || '').replace(/\s+/g, ' ').trim(), confidence: data.confidence ?? 0 };
}

/**
 * Sonda leggera della fascia del titolo, per la scansione automatica.
 *
 * Far girare l'OCR su ogni fotogramma e' fuori discussione: costa quasi un
 * secondo a passata e scalderebbe il telefono. Questa invece ridisegna la
 * fascia a bassa risoluzione e ne ricava tre numeri in poche frazioni di
 * millisecondo, abbastanza per decidere SE valga la pena leggere.
 */
export interface FrameProbe {
  mean: number;
  contrast: number;
  /** Energia dei bordi: quasi zero su un muro vuoto o su un fotogramma mosso. */
  edges: number;
  /** Impronta a bassa risoluzione, per capire se l'inquadratura e' ferma. */
  signature: Uint8Array;
}

const PROBE_W = 64, PROBE_H = 8;

export function probeTitle(video: HTMLVideoElement, scratch: HTMLCanvasElement): FrameProbe | null {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh || !video.clientWidth) return null;

  let card;
  try { card = sourceCardRect(vw, vh, video.clientWidth, video.clientHeight); }
  catch { return null; }

  scratch.width = PROBE_W;
  scratch.height = PROBE_H;
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(
    video,
    card.x + card.w * TITLE.x, card.y + card.h * TITLE.y,
    card.w * TITLE.w, card.h * TITLE.h,
    0, 0, PROBE_W, PROBE_H,
  );

  const px = ctx.getImageData(0, 0, PROBE_W, PROBE_H).data;
  const grey = new Uint8Array(PROBE_W * PROBE_H);
  let sum = 0, min = 255, max = 0;
  for (let i = 0, g = 0; i < px.length; i += 4, g++) {
    const v = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) | 0;
    grey[g] = v;
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }

  // Gradiente orizzontale: il testo alterna chiaro e scuro molte volte lungo
  // la riga, un fondo uniforme o sfocato quasi mai.
  let edge = 0;
  for (let y = 0; y < PROBE_H; y++) {
    for (let x = 1; x < PROBE_W; x++) {
      edge += Math.abs(grey[y * PROBE_W + x] - grey[y * PROBE_W + x - 1]);
    }
  }

  return {
    mean: Math.round(sum / grey.length),
    contrast: max - min,
    edges: Math.round(edge / (PROBE_H * (PROBE_W - 1))),
    signature: grey,
  };
}

/** Quanto due impronte differiscono, 0 = identiche. Serve a capire se e' ferma. */
export function signatureDistance(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length) return 255;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return Math.round(d / a.length);
}

/**
 * Soglie della scansione automatica, in un posto solo e testabili.
 * Tarate per fallire "chiuso": se sono troppo severe l'automatico non scatta
 * e resta l'otturatore manuale; se fossero troppo larghe sprecherebbero un
 * secondo di OCR per nulla a ogni mezzo secondo.
 */
export const AUTO = {
  /** ms fra una sonda e l'altra. */
  period: 180,
  /** Differenza massima fra due impronte perche' l'inquadratura sia "ferma". */
  still: 7,
  /** Energia dei bordi minima: sotto e' un muro vuoto o un'immagine mossa. */
  edges: 7,
  /** Quanto deve cambiare l'immagine prima di ritentare dopo un buco nell'acqua. */
  changed: 13,
  /** Fotogrammi buoni consecutivi prima di far partire l'OCR. */
  frames: 3,
  meanMin: 55,
  meanMax: 215,
  contrastMin: 40,
} as const;

/** L'inquadratura merita una lettura? Nessuno stato: solo i numeri di adesso. */
export function frameIsReadable(p: FrameProbe): boolean {
  return p.mean >= AUTO.meanMin
    && p.mean <= AUTO.meanMax
    && p.contrast >= AUTO.contrastMin
    && p.edges >= AUTO.edges;
}
