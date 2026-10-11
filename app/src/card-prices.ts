export interface PrintingPrice {
  id: string;
  edition: string;
  number: string;
  normal: number | null;
  foil: number | null;
  url: string | null;
}
export interface PriceSnapshot { fetchedAt: number; rows: PrintingPrice[] }
const DAY = 24 * 60 * 60 * 1000;
const memory = new Map<string, PriceSnapshot>();
const pending = new Map<string, Promise<PriceSnapshot>>();
let queue: Promise<unknown> = Promise.resolve();

export function euroCents(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function cachedPrices(oracle: string): PriceSnapshot | undefined {
  if (memory.has(oracle)) return memory.get(oracle);
  try {
    const raw = localStorage.getItem(`card-prices-v1:${oracle}`);
    if (!raw) return;
    const value = JSON.parse(raw) as PriceSnapshot;
    if (!Number.isFinite(value.fetchedAt) || !Array.isArray(value.rows) || !value.rows.every(r =>
      typeof r.id === 'string' && typeof r.edition === 'string' && typeof r.number === 'string' &&
      [r.normal, r.foil].every(p => p === null || (Number.isSafeInteger(p) && p >= 0)) &&
      (r.url === null || (typeof r.url === 'string' && r.url.startsWith('https://www.cardmarket.com/'))))) return;
    memory.set(oracle, value);
    return value;
  } catch { return; }
}

export function loadPrices(oracle: string): Promise<PriceSnapshot> {
  const cached = cachedPrices(oracle);
  if (cached && Date.now() - cached.fetchedAt < DAY) return Promise.resolve(cached);
  const existing = pending.get(oracle);
  if (existing) return existing;
  // Serialize pages and cards: opening several sheets must not burst API traffic.
  const job = queue.then(async () => {
    const rows: PrintingPrice[] = [];
    let url: string | null = `https://api.scryfall.com/cards/search?${new URLSearchParams({
      q: `oracleid:${oracle} game:paper`, unique: 'prints', order: 'released', dir: 'desc',
    })}`;
    while (url) {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Prezzi non disponibili. Riprova più tardi.');
      const page = await response.json();
      if (!Array.isArray(page.data)) throw new Error('Risposta prezzi non valida.');
      for (const card of page.data) {
        if (card.oracle_id !== oracle) continue;
        const link = card.purchase_uris?.cardmarket;
        rows.push({ id: card.id, edition: card.set_name, number: card.collector_number,
          normal: euroCents(card.prices?.eur), foil: euroCents(card.prices?.eur_foil),
          url: typeof link === 'string' && link.startsWith('https://www.cardmarket.com/') ? link : null });
      }
      url = page.has_more ? page.next_page : null;
      if (url && !url.startsWith('https://api.scryfall.com/cards/search?')) throw new Error('Paginazione prezzi non valida.');
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    const snapshot = { fetchedAt: Date.now(), rows };
    memory.set(oracle, snapshot);
    try { localStorage.setItem(`card-prices-v1:${oracle}`, JSON.stringify(snapshot)); } catch { /* Storage full: memory still works. */ }
    savePriceHistory(oracle, appendHistory(priceHistory(oracle), snapshot));
    return snapshot;
  });
  queue = job.catch(() => {});
  pending.set(oracle, job);
  void job.finally(() => pending.delete(oracle)).catch(() => {});
  return job;
}

/**
 * Storico dei prezzi, un punto al giorno.
 *
 * Scryfall restituisce solo la quotazione corrente: lo storico si costruisce
 * qui, salvando il prezzo ogni volta che la scheda di una carta viene aperta
 * con la rete (al massimo una richiesta al giorno, come la cache sopra). Per
 * ogni giorno si tiene la stampa piu' economica, normale e foil: e' il prezzo
 * a cui la carta si compra davvero, indipendentemente dall'edizione.
 */
export interface PricePoint { day: string; normal: number | null; foil: number | null }
export const HISTORY_DAYS = 120;
const historyKey = (oracle: string) => `card-price-history-v1:${oracle}`;
const historyMemory = new Map<string, PricePoint[]>();

/** Il giorno locale, 'AAAA-MM-GG': due aperture nella stessa sera sono un punto solo. */
export function localDay(time: number): string {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function cheapest(rows: PrintingPrice[], finish: 'normal' | 'foil'): number | null {
  let best: number | null = null;
  for (const row of rows) {
    const value = row[finish];
    if (value !== null && (best === null || value < best)) best = value;
  }
  return best;
}

/** Aggiunge (o sostituisce) il punto del giorno della rilevazione. Funzione pura. */
export function appendHistory(history: PricePoint[], snapshot: PriceSnapshot): PricePoint[] {
  const point: PricePoint = { day: localDay(snapshot.fetchedAt), normal: cheapest(snapshot.rows, 'normal'), foil: cheapest(snapshot.rows, 'foil') };
  if (point.normal === null && point.foil === null) return history;
  return [...history.filter(p => p.day !== point.day), point]
    .sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0)
    .slice(-HISTORY_DAYS);
}

const validPrice = (p: unknown) => p === null || (Number.isSafeInteger(p) && (p as number) >= 0);

export function priceHistory(oracle: string): PricePoint[] {
  const cached = historyMemory.get(oracle);
  if (cached) return cached;
  try {
    const raw = localStorage.getItem(historyKey(oracle));
    if (!raw) return [];
    const value = JSON.parse(raw);
    if (!Array.isArray(value) || !value.every(p => p && typeof p.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.day)
      && validPrice(p.normal) && validPrice(p.foil))) return [];
    historyMemory.set(oracle, value);
    return value;
  } catch { return []; }
}

function savePriceHistory(oracle: string, history: PricePoint[]) {
  historyMemory.set(oracle, history);
  try { localStorage.setItem(historyKey(oracle), JSON.stringify(history)); } catch { /* Storage pieno: resta in memoria. */ }
}
