import '../app/node_modules/fake-indexeddb/auto/index.mjs';
import assert from 'node:assert/strict';
import { fetchSetCards, recentSets } from '../app/src/catalog-sync';
import { db, installCatalogCards, CARDS } from '../app/src/db';
import { matcher } from '../app/src/matcher';

const originalFetch = globalThis.fetch;
const requests: string[] = [];
const english = {
  id: '12345678-1234-1234-1234-123456789abc', oracle_id: 'oracle-new',
  name: 'New Dragon', lang: 'en', layout: 'normal', games: ['paper'],
  set: 'new', set_name: 'New Expansion', mana_cost: '{2}{R}', cmc: 3,
  type_line: 'Creature — Dragon', oracle_text: 'Flying', colors: ['R'],
  color_identity: ['R'], legalities: { commander: 'legal' }, rarity: 'rare',
};
const italian = { ...english, id: 'it-print', lang: 'it', printed_name: 'Drago Nuovo', printed_text: 'Volare' };
const reprint = { ...english, id: 'reprint', oracle_id: 'oracle-old', name: 'Old Spell' };
const token = { ...english, id: 'token', oracle_id: 'oracle-token', layout: 'token' };

globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  requests.push(url.href);
  if (url.pathname === '/sets') return Response.json({ data: [
    { code: 'old', name: 'Old', released_at: '2020-01-01', card_count: 100, set_type: 'expansion' },
    { code: 'new', name: 'New Expansion', released_at: '2026-10-01', card_count: 300, set_type: 'expansion' },
    { code: 'tfra', name: 'Reality Fracture Tokens', released_at: '2026-10-02', card_count: 18, set_type: 'token' },
    { code: 'frc', name: 'Reality Fracture Commander', released_at: '2026-10-02', card_count: 103, set_type: 'commander' },
    { code: 'fra', name: 'Reality Fracture', released_at: '2026-10-02', card_count: 462, set_type: 'expansion' },
    { code: 'future', name: 'Future Set', released_at: '2999-01-01', card_count: 300, set_type: 'expansion' },
  ] });
  const q = url.searchParams.get('q') || '';
  if (q.includes('lang:it')) return Response.json({ data: [italian], has_more: false });
  if (url.searchParams.get('page') === '2') return Response.json({ data: [reprint, token], has_more: false });
  return Response.json({ data: [english], has_more: true,
    next_page: 'https://api.scryfall.com/cards/search?page=2&q=set%3Anew' });
};

try {
  const sets = await recentSets();
  assert.equal(sets[0].code, 'fra');
  assert.equal(sets[1].code, 'frc');
  assert.ok(!sets.some(set => set.code === 'tfra' || set.code === 'future'));
  const old = { ...english, o: 'oracle-old', n: 'Old Spell', s: 'old-print',
    m: '', v: 3, t: '', x: '', c: 0, i: 0, l: 1, r: 2, it: 'Vecchia Magia' };
  const cards = await fetchSetCards('NEW', undefined, new Map([['oracle-old', old]]));
  assert.equal(cards.length, 2);
  assert.equal(cards[0].it, 'Drago Nuovo');
  assert.equal(cards[0].itx, 'Volare');
  assert.equal(cards[0].l, 1);
  assert.equal(cards[1].it, 'Vecchia Magia');
  assert.ok(requests.some(url => url.includes('lang%3Ait')));

  await db.open();
  await db.owned.put({ profileId: 'default', o: 'oracle-old', qty: 2, foil: 0, addedAt: 1 });
  const result = await installCatalogCards(cards);
  assert.equal(result.added, 2);
  assert.equal(CARDS.length, 2);
  matcher.build(CARDS);
  assert.equal(matcher.search('Drago Nuovo', 1)[0]?.card.o, 'oracle-new');
  const stored = (await db.meta.get('catalog-overlay-v1'))?.value as { cards: unknown[] };
  assert.equal(stored.cards.length, 2);
  assert.equal((await db.owned.get(['default', 'oracle-old']))?.qty, 2);

  globalThis.fetch = async () => new Response('', { status: 503 });
  await assert.rejects(fetchSetCards('new'), /503/);
  assert.equal(((await db.meta.get('catalog-overlay-v1'))?.value as { cards: unknown[] }).cards.length, 2);
  console.log('Catalog sync: set, pagine, italiano, filtri, persistenza e rollback OK');
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  await db.delete();
}
