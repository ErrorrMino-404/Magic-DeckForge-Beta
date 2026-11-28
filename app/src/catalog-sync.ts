import type { Card } from './types';
import { euroCents } from './card-prices';
import { COLOR_BIT, FORMATS } from './types';

const API = 'https://api.scryfall.com';
const HEADERS = { Accept: 'application/json' };
const JUNK_LAYOUTS = new Set([
  'art_series', 'token', 'double_faced_token', 'emblem', 'planar',
  'scheme', 'vanguard', 'augment', 'host', 'reversible_card',
]);
const rarity: Record<string, number> = { common: 0, uncommon: 1, rare: 2, mythic: 3 };

export interface ScryfallSet { code: string; name: string; released_at?: string; card_count: number; set_type?: string }

interface ScryfallCard {
  id: string; oracle_id?: string; name: string; lang: string;
  layout: string; games: string[]; set: string; set_name: string;
  mana_cost?: string; cmc?: number; type_line?: string; oracle_text?: string;
  card_faces?: { name?: string; mana_cost?: string; oracle_text?: string; printed_name?: string; printed_text?: string }[];
  colors?: string[]; color_identity?: string[]; legalities?: Record<string, string>;
  rarity?: string; edhrec_rank?: number; keywords?: string[]; produced_mana?: string[];
  power?: string; toughness?: string; game_changer?: boolean;
  printed_name?: string; printed_text?: string;
  prices?: { eur?: string | null };
}

function mask(values: string[] | undefined, bits: Record<string, number>) {
  return (values || []).reduce((out, value) => out | (bits[value] || 0), 0);
}

async function getJson<T>(url: string): Promise<T> {
  const parsed = new URL(url);
  if (parsed.origin !== API) throw new Error('Risposta Scryfall con indirizzo inatteso.');
  const response = await fetch(parsed.href, { headers: HEADERS });
  if (!response.ok) throw new Error(`Scryfall HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export async function recentSets(): Promise<ScryfallSet[]> {
  const result = await getJson<{ data: ScryfallSet[] }>(`${API}/sets`);
  if (!Array.isArray(result.data)) throw new Error('Elenco espansioni non valido.');
  const today = new Date().toISOString().slice(0, 10);
  const secondary = new Set(['token', 'memorabilia', 'alchemy', 'promo']);
  const priority = (set: ScryfallSet) => set.set_type === 'expansion' ? 0 :
    set.set_type === 'commander' ? 1 : 2;
  return result.data
    .filter(set => set.code && set.name && set.card_count > 0 && set.released_at &&
      set.released_at <= today && !secondary.has(set.set_type || ''))
    .sort((a, b) => (b.released_at || '').localeCompare(a.released_at || '') ||
      priority(a) - priority(b) || a.name.localeCompare(b.name))
    .slice(0, 50);
}

async function searchAll(query: string, onProgress?: (pages: number) => void): Promise<ScryfallCard[]> {
  const cards: ScryfallCard[] = [];
  let url: string | null = `${API}/cards/search?q=${encodeURIComponent(query)}&unique=prints&include_multilingual=true`;
  let pages = 0;
  while (url) {
    const parsed = new URL(url);
    if (parsed.origin !== API || parsed.pathname !== '/cards/search') {
      throw new Error('Pagina Scryfall non valida.');
    }
    const response = await fetch(parsed.href, { headers: HEADERS });
    if (response.status === 404 && pages === 0) return cards;
    if (!response.ok) throw new Error(`Scryfall HTTP ${response.status}`);
    const result = await response.json() as { data?: ScryfallCard[]; has_more?: boolean; next_page?: string };
    if (!Array.isArray(result.data)) throw new Error('Elenco carte non valido.');
    cards.push(...result.data);
    pages++;
    onProgress?.(pages);
    if (result.has_more && !result.next_page) throw new Error('Paginazione Scryfall incompleta.');
    url = result.has_more ? result.next_page! : null;
    if (url) await new Promise(resolve => setTimeout(resolve, 120));
  }
  return cards;
}

function printedName(card: ScryfallCard) {
  return card.printed_name || card.card_faces?.map(face => face.printed_name).filter(Boolean).join(' // ') || '';
}

function printedText(card: ScryfallCard) {
  return card.printed_text || card.card_faces?.map(face => face.printed_text).filter(Boolean).join('\n//\n') || '';
}

export function compactCard(card: ScryfallCard, italian?: ScryfallCard, previous?: Card): Card | null {
  if (!card.oracle_id || !card.games?.includes('paper') || JUNK_LAYOUTS.has(card.layout)) return null;
  const legal = mask(FORMATS.filter(format => card.legalities?.[format] === 'legal'),
    Object.fromEntries(FORMATS.map((format, index) => [format, 1 << index])));
  if (!legal) return null;
  const result: Card = {
    o: card.oracle_id, n: card.name, s: card.id, set: card.set, setName: card.set_name,
    m: card.mana_cost || card.card_faces?.map(face => face.mana_cost || '').filter(Boolean).join(' // ') || '',
    v: card.cmc ?? 0, t: card.type_line || '',
    x: card.oracle_text || card.card_faces?.map(face => face.oracle_text || '').filter(Boolean).join('\n//\n') || '',
    c: mask(card.colors, COLOR_BIT), i: mask(card.color_identity, COLOR_BIT), l: legal,
    r: rarity[card.rarity || ''] ?? 4,
  };
  const price = euroCents(card.prices?.eur);
  if (price !== null) result.eurCents = price;
  if (card.edhrec_rank != null) result.e = card.edhrec_rank;
  if (card.keywords?.length) result.k = card.keywords;
  if (card.produced_mana?.length) result.p = mask(card.produced_mana, COLOR_BIT);
  if (card.power != null) result.pw = card.power;
  if (card.toughness != null) result.tg = card.toughness;
  if (card.game_changer) result.g = 1;
  const itName = (italian && printedName(italian)) || previous?.it;
  const itText = (italian && printedText(italian)) || previous?.itx;
  if (itName && itName !== result.n) result.it = itName;
  if (itText && itText !== result.x) result.itx = itText;
  return result;
}

/** Scarica un set intero; chi lo chiama salva il risultato solo a download completo. */
export async function fetchSetCards(code: string, onProgress?: (message: string) => void,
  previous?: Map<string, Card>): Promise<Card[]> {
  if (!/^[a-z0-9]{2,8}$/i.test(code)) throw new Error('Codice espansione non valido.');
  const set = code.toLowerCase();
  onProgress?.('Scarico le carte inglesi…');
  const english = await searchAll(`set:${set} lang:en game:paper`, pages =>
    onProgress?.(`Scarico le carte inglesi: ${pages} pagine`));
  if (!english.length) throw new Error('Nessuna carta trovata per questa espansione.');
  onProgress?.('Cerco le stampe italiane…');
  const italian = await searchAll(`set:${set} lang:it game:paper`, pages =>
    onProgress?.(`Cerco le stampe italiane: ${pages} pagine`));
  const byItalian = new Map<string, ScryfallCard>();
  for (const card of italian) {
    if (!card.oracle_id) continue;
    const old = byItalian.get(card.oracle_id);
    if (!old || (!printedText(old) && printedText(card))) byItalian.set(card.oracle_id, card);
  }
  const byOracle = new Map<string, Card>();
  for (const card of english) {
    if (!card.oracle_id || byOracle.has(card.oracle_id)) continue;
    const compact = compactCard(card, byItalian.get(card.oracle_id), previous?.get(card.oracle_id));
    if (compact) byOracle.set(compact.o, compact);
  }
  if (!byOracle.size) throw new Error('Nessuna carta giocabile trovata per questa espansione.');
  return [...byOracle.values()];
}
