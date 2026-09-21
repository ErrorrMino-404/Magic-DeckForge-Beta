import { validateBackup } from './collection-backup';
import { PAIRS, SECTIONS, THEMES } from './engine/cube';
import type { Cube, Owned, Profile, SavedDeck } from './types';

export interface FullBackup { kind: 'deckforge-full'; version: 1; profiles: Profile[]; owned: Owned[]; cubes: Cube[]; decks: SavedDeck[] }
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
const date = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const ids = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 5760 && v.every(id) && new Set(v).size === v.length;
export function validateFullBackup(value: unknown): FullBackup {
  if (!record(value) || value.kind !== 'deckforge-full' || value.version !== 1 || !Array.isArray(value.profiles) || !Array.isArray(value.owned) || !Array.isArray(value.cubes) || !Array.isArray(value.decks)) throw new Error('Backup completo non valido.');
  if (!value.profiles.length || value.profiles.length > 1000 || value.owned.length > 100000 || value.cubes.length > 500) throw new Error('Dimensioni del backup non valide.');
  const profiles: Profile[] = value.profiles.map(p => {
    if (!record(p) || !id(p.id) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80 || !date(p.createdAt)) throw new Error('Profilo non valido.');
    return { id: p.id, name: p.name.trim(), createdAt: p.createdAt };
  });
  const known = new Set(profiles.map(p => p.id));
  if (known.size !== profiles.length) throw new Error('Profili duplicati.');
  for (const row of value.owned) if (!record(row) || !id(row.profileId) || !known.has(row.profileId)) throw new Error('Carta senza profilo valido.');
  const owned: Owned[] = [];
  for (const p of profiles) {
    const result = validateBackup({ version: 2, exportedAt: 0, owned: value.owned.filter(r => r.profileId === p.id), decks: [] });
    if (!result.ok) throw new Error(result.error);
    owned.push(...result.backup.owned.map(r => ({ ...r, profileId: p.id })));
  }
  const decks = validateBackup({ version: 2, exportedAt: 0, owned: [], decks: value.decks });
  if (!decks.ok) throw new Error(decks.error);
  const cubes = value.cubes.map(c => {
    if (!record(c) || !id(c.id) || typeof c.name !== 'string' || !c.name.trim() || c.name.length > 120 || !ids(c.profileIds) || !c.profileIds.every(p => known.has(p)) || !ids(c.cards) || !ids(c.locked) || !ids(c.excluded) || !date(c.createdAt) || !date(c.updatedAt) || !record(c.quotas) || !record(c.archetypes) || !record(c.sources)) throw new Error('Cubo non valido.');
    const quotas: Record<string, number> = {};
    for (const s of SECTIONS) { const n = c.quotas[s]; if (!date(n) || n > 720) throw new Error('Quote del cubo non valide.'); quotas[s] = n; }
    const archetypes: Record<string, string> = {};
    for (const [pair, theme] of Object.entries(c.archetypes)) { if (!PAIRS.some(p => p.id === pair) || !THEMES.some(t => t.id === theme)) throw new Error('Archetipo non valido.'); archetypes[pair] = String(theme); }
    const sources: Record<string, string> = {};
    for (const [card, owner] of Object.entries(c.sources)) { if (!id(card) || !id(owner) || !known.has(owner)) throw new Error('Provenienza non valida.'); sources[card] = owner; }
    if (!c.locked.every(x => (c.cards as string[]).includes(x)) || c.excluded.some(x => (c.cards as string[]).includes(x))) throw new Error('Blocchi o esclusioni incoerenti.');
    return { id: c.id, name: c.name.trim(), profileIds: c.profileIds, cards: c.cards, locked: c.locked, excluded: c.excluded, quotas, archetypes, sources, createdAt: c.createdAt, updatedAt: c.updatedAt };
  });
  if (new Set(cubes.map(c => c.id)).size !== cubes.length) throw new Error('Cubi duplicati.');
  return { kind: 'deckforge-full', version: 1, profiles, owned, cubes, decks: decks.backup.decks };
}
