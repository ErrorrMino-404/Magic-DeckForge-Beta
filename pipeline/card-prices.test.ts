import assert from 'node:assert/strict';
import { euroCents, loadPrices, cachedPrices, appendHistory, cheapest, localDay, HISTORY_DAYS, type PricePoint } from '../app/src/card-prices.ts';

assert.equal(euroCents(null), null);
assert.equal(euroCents(''), null);
assert.equal(euroCents('-1'), null);
assert.equal(euroCents('0.00'), 0);
assert.equal(euroCents('12.34'), 1234);
assert.equal(euroCents('1.5'), 150);
// Storico: un punto per giorno, la stampa piu' economica, al massimo HISTORY_DAYS punti.
const row = (normal: number | null, foil: number | null) => ({ id: 'x', edition: 'E', number: '1', normal, foil, url: null });
assert.equal(cheapest([row(500, null), row(120, 900), row(null, 700)], 'normal'), 120);
assert.equal(cheapest([row(500, null), row(120, 900), row(null, 700)], 'foil'), 700);
assert.equal(cheapest([row(null, null)], 'normal'), null);
const day1 = new Date(2026, 9, 10, 9).getTime();
const day2 = new Date(2026, 9, 11, 21).getTime();
let history: PricePoint[] = [];
history = appendHistory(history, { fetchedAt: day2, rows: [row(300, 800)] });
history = appendHistory(history, { fetchedAt: day1, rows: [row(250, null)] });
assert.deepEqual(history.map(p => p.day), [localDay(day1), localDay(day2)], 'points stay sorted by day');
history = appendHistory(history, { fetchedAt: day2 + 60_000, rows: [row(310, 820)] });
assert.equal(history.length, 2, 'a second lookup on the same day replaces that day');
assert.equal(history[1].normal, 310);
assert.equal(appendHistory(history, { fetchedAt: day2, rows: [row(null, null)] }), history, 'no prices, no point');
let long: PricePoint[] = [];
for (let i = 0; i < HISTORY_DAYS + 10; i++) long = appendHistory(long, { fetchedAt: new Date(2026, 0, 1 + i, 12).getTime(), rows: [row(i, null)] });
assert.equal(long.length, HISTORY_DAYS, 'history is capped');
assert.equal(long[0].normal, 10, 'the oldest points are dropped first');

const original = globalThis.fetch;
let calls = 0;
globalThis.fetch = async () => {
  calls++;
  return new Response(JSON.stringify({
    data: [{ oracle_id: 'test', id: `printing-${calls}`, set_name: 'Edition', collector_number: `${calls}`,
      prices: { eur: calls === 1 ? '0.12' : null, eur_foil: '2.50' },
      purchase_uris: { cardmarket: 'https://www.cardmarket.com/en/Magic/Products' } }],
    has_more: calls === 1,
    next_page: 'https://api.scryfall.com/cards/search?page=2',
  }));
};
try {
  const [first, duplicate] = await Promise.all([loadPrices('test'), loadPrices('test')]);
  assert.equal(calls, 2, 'concurrent lookups share both pages');
  assert.equal(first, duplicate);
  assert.equal(first.rows.length, 2);
  assert.equal(first.rows[0].normal, 12);
  assert.equal(first.rows[1].normal, null);
  await loadPrices('test');
  assert.equal(calls, 2, 'fresh cache avoids another request');
  globalThis.fetch = async () => new Response('', { status: 429 });
  await assert.rejects(loadPrices('failure'));
  assert.equal(cachedPrices('failure'), undefined, 'failed fetch never caches a partial result');
  globalThis.fetch = async () => new Response(JSON.stringify({ data: [], has_more: false }));
  assert.equal((await loadPrices('failure')).rows.length, 0, 'failed lookup can retry');
  console.log('Card prices: parsing, pagination, deduplication, cache, retry and daily history passed.');
} finally { globalThis.fetch = original; }
