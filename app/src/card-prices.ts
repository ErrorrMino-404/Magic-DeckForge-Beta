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
    return snapshot;
  });
  queue = job.catch(() => {});
  pending.set(oracle, job);
  void job.finally(() => pending.delete(oracle)).catch(() => {});
  return job;
}
