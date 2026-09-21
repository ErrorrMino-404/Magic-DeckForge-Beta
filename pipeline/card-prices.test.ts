import assert from 'node:assert/strict';
import { euroCents, loadPrices, cachedPrices } from '../app/src/card-prices.ts';

assert.equal(euroCents(null), null);
assert.equal(euroCents(''), null);
assert.equal(euroCents('-1'), null);
assert.equal(euroCents('0.00'), 0);
assert.equal(euroCents('12.34'), 1234);
assert.equal(euroCents('1.5'), 150);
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
  console.log('Card prices: parsing, pagination, deduplication, cache and retry passed.');
} finally { globalThis.fetch = original; }
