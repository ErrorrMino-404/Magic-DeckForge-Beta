import Dexie, { type Table } from 'dexie';
import type { Card, TagDef, Owned, SavedDeck, Profile, Cube } from './types';
import { TagIndex } from './engine/tagindex';

/**
 * Due archivi con esigenze opposte:
 *  - l'indice carte e' immutabile e serve tutto insieme -> in memoria,
 *    col .gz tenuto nella Cache API perche' funzioni offline;
 *  - la collezione e' piccola e cambia in continuazione -> IndexedDB.
 * Mettere anche l'indice in IndexedDB costava ~20 s di scrittura all'avvio
 * senza dare nulla in cambio: leggiamo sempre tutte le carte, mai per chiave.
 */
class ForgeDB extends Dexie {
  owned!: Table<Owned, [string, string]>;
  profiles!: Table<Profile, string>;
  cubes!: Table<Cube, string>;
  decks!: Table<SavedDeck, string>;
  meta!: Table<{ key: string; value: unknown }, string>;

  constructor() {
    super('mtg-deckforge');
    this.version(1).stores({ cards: 'o, n, v, i, l, e', owned: 'o, addedAt', meta: 'key' });
    // v2 elimina la tabella cards (vedi sopra) mantenendo la collezione.
    this.version(2).stores({ cards: null, owned: 'o, addedAt', meta: 'key' });
    // v3 aggiunge i mazzi salvati. Indicizzati per data cosi' l'elenco esce
    // ordinato senza dover leggere e riordinare tutto in memoria.
    this.version(3).stores({ owned: 'o, addedAt', decks: 'id, updatedAt', meta: 'key' });
    // Copy to a new table: IndexedDB cannot change an existing primary key.
    this.version(4).stores({ collection: '[profileId+o], profileId, addedAt', profiles: 'id', cubes: 'id, updatedAt' }).upgrade(async tx => {
      await tx.table('profiles').put({ id: 'default', name: 'La mia collezione', createdAt: Date.now() });
      const rows = await tx.table('owned').toArray();
      await tx.table('collection').bulkPut(rows.map(row => ({ ...row, profileId: 'default' })));
    });
    this.version(5).stores({ owned: null });
    this.owned = this.table('collection');
  }
}

export const db = new ForgeDB();

export let CARDS: Card[] = [];
export let BY_ID = new Map<string, Card>();
export let TAGS: TagDef[] = [];
export let CARD_TAGS: Record<string, number[]> = {};

const OVERLAY_KEY = 'catalog-overlay-v1';
const catalogBuild = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'development';
let baseCards: Card[] = [];
let extraCards: Card[] = [];

interface CatalogOverlay { build: string; cards: Card[]; updatedAt: number }

function useCards(cards: Card[]) {
  CARDS = cards;
  BY_ID = new Map(cards.map(card => [card.o, card]));
}

/** Conserva le carte scaricate dalla PWA senza toccare collezioni e mazzi. */
export async function installCatalogCards(cards: Card[]): Promise<{ added: number; updated: number }> {
  const known = new Set(CARDS.map(card => card.o));
  const merged = new Map(extraCards.map(card => [card.o, card]));
  for (const card of cards) merged.set(card.o, card);
  const next = [...merged.values()];
  await db.meta.put({ key: OVERLAY_KEY, value: { build: catalogBuild, cards: next, updatedAt: Date.now() } satisfies CatalogOverlay });
  extraCards = next;
  useCards([...new Map([...baseCards, ...extraCards].map(card => [card.o, card])).values()]);
  return { added: cards.filter(card => !known.has(card.o)).length, updated: cards.filter(card => known.has(card.o)).length };
}

async function loadCatalogOverlay() {
  const value = (await db.meta.get(OVERLAY_KEY))?.value as CatalogOverlay | undefined;
  if (!value || !Array.isArray(value.cards)) return;
  const baseIds = new Set(baseCards.map(card => card.o));
  // Una build nuova prevale sui vecchi dati scaricati; teniamo solo le carte
  // che ancora non compaiono nel catalogo pubblicato.
  extraCards = value.build === catalogBuild
    ? value.cards
    : value.cards.filter(card => !baseIds.has(card.o));
  useCards([...new Map([...baseCards, ...extraCards].map(card => [card.o, card])).values()]);
  if (value.build !== catalogBuild) {
    await db.meta.put({ key: OVERLAY_KEY, value: { build: catalogBuild, cards: extraCards, updatedAt: value.updatedAt } satisfies CatalogOverlay });
  }
}

/** Byte scaricati e, quando il server lo dichiara, quanti in tutto. */
export interface LoadProgress { loaded: number; total: number }

const mb = (bytes: number) => (bytes / 1048576).toFixed(1);

/**
 * Scarica leggendo il corpo a pezzi, per poter dire a che punto e'.
 *
 * Su telefono l'indice sono 5,4 MB: con una sola `arrayBuffer()` la schermata
 * di avvio resta ferma su "Carico l'indice carte..." per decine di secondi e
 * non si distingue da un blocco. Se il corpo non e' leggibile a flusso si
 * ricade sul download intero, che e' il comportamento di prima.
 */
async function fetchBuffer(
  url: string,
  onProgress?: (p: LoadProgress) => void,
): Promise<ArrayBuffer> {
  const res = await fetch(import.meta.env.BASE_URL + url);
  if (!res.ok) throw new Error(`Catalogo non disponibile: ${res.status} su ${url}`);
  // Con Content-Encoding il totale dichiarato e' quello compresso mentre i
  // pezzi arrivano gia' espansi: si terrebbe una percentuale che sfonda il
  // 100%. Meglio nessun totale che un totale falso.
  const declared = Number(res.headers.get('content-length')) || 0;
  if (!res.body?.getReader) return res.arrayBuffer();

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.({ loaded, total: loaded > declared ? 0 : declared });
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length }
  return out.buffer;
}

/**
 * Da byte scaricati a oggetto.
 *
 * Tre casi, e vanno distinti a runtime perche' dipendono da chi serve i file e
 * da quale browser li riceve:
 *
 *  - il server ha impostato `Content-Encoding: gzip` e il browser ha gia'
 *    scompattato: quello che abbiamo in mano e' JSON;
 *  - il `.gz` arriva grezzo e il browser sa scompattarlo da solo
 *    (`DecompressionStream`): e' la via veloce, nativa;
 *  - il `.gz` arriva grezzo e `DecompressionStream` non c'e'. Succede su
 *    Safari iOS prima della 16.4, ed e' il caso che rendeva il sito
 *    pubblicato inservibile mentre in locale funzionava tutto: il server di
 *    sviluppo imposta l'intestazione, GitHub Pages e Surge no. Qui si carica
 *    un decompressore in JavaScript, e siccome l'import e' dinamico quei
 *    kilobyte li scaricano soltanto i browser che ne hanno bisogno.
 */
export async function decodeCatalog<T>(buf: ArrayBuffer): Promise<T> {
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (!(head[0] === 0x1f && head[1] === 0x8b)) {
    return JSON.parse(new TextDecoder().decode(buf)) as T;
  }

  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([buf]).stream().pipeThrough(
      new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>,
    );
    return new Response(stream).json() as Promise<T>;
  }

  const { gunzipSync } = await import('fflate');
  return JSON.parse(new TextDecoder().decode(gunzipSync(new Uint8Array(buf)))) as T;
}

// Workbox versions the catalog with the application; no second stale cache.
async function loadGz<T>(url: string, onProgress?: (p: LoadProgress) => void): Promise<T> {
  return decodeCatalog<T>(await fetchBuffer(url, onProgress));
}

/**
 * Chiede al browser di non sfrattare i nostri dati sotto pressione di spazio.
 * Senza questa richiesta lo storage e in modalita "best effort" e la collezione
 * dell utente puo sparire. Su iOS il permesso viene concesso in silenzio alle
 * web app aggiunte alla schermata Home; in Safari normale di solito no.
 */
async function askPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    // Non supportato o negato: si prosegue in best effort.
  }
}

let loading: Promise<number> | null = null;

/**
 * Carica l'indice. Deduplicata: React in StrictMode monta due volte e senza
 * questo la stessa fetch e lo stesso parse partirebbero in parallelo.
 */
export function ensureIndex(onProgress?: (msg: string) => void): Promise<number> {
  if (loading) return loading;

  loading = (async () => {
    askPersistence();
    // Il conteggio dei MB e' l'unico segno che il telefono sta lavorando:
    // senza, la schermata di avvio e' identica a un'app piantata.
    const step = (label: string) => ({ loaded, total }: LoadProgress) => onProgress?.(
      total
        ? `${label} ${mb(loaded)} di ${mb(total)} MB`
        : `${label} ${mb(loaded)} MB`,
    );

    onProgress?.('Carico l’indice carte…');
    const cards = await loadGz<{ cards: Card[] }>(
      'data/cards.json.gz', step('Carico l’indice carte:'),
    );
    baseCards = cards.cards;
    useCards(baseCards);

    onProgress?.('Carico i tag funzionali…');
    const t = await loadGz<{ tags: TagDef[]; byCard: Record<string, number[]> }>(
      'data/tags.json.gz', step('Carico i tag funzionali:'),
    );
    TAGS = t.tags;
    CARD_TAGS = t.byCard;

    await loadCatalogOverlay();

    onProgress?.('Pronto');
    return CARDS.length;
  })();

  loading.catch(() => { loading = null });   // un errore non deve bloccare i retry
  return loading;
}

export const cardById = (o: string) => BY_ID.get(o);
export const tagsOf = (o: string) => (CARD_TAGS[o] || []).map((i) => TAGS[i]);
export const hasTag = (o: string, slug: string) =>
  (CARD_TAGS[o] || []).some((i) => TAGS[i]?.s === slug);

/**
 * Indice dei tag condiviso. Costruirlo costa (4.000 tag, 200.000 collegamenti)
 * e il risultato non cambia mai: una volta sola, alla prima richiesta.
 */
let tagIndexCache: TagIndex | null = null;
export function getTagIndex(): TagIndex {
  if (!tagIndexCache) tagIndexCache = new TagIndex(TAGS, CARD_TAGS);
  return tagIndexCache;
}
