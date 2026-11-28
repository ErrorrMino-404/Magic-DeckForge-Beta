import type { Owned, SavedBasic, SavedDeck } from './types';

export const BACKUP_VERSION = 2;
/** Versioni che sappiamo ancora leggere: un backup vecchio deve restare utile. */
export const SUPPORTED_BACKUP_VERSIONS = [1, 2] as const;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
export const MAX_BACKUP_ROWS = 100_000;
export const MAX_BACKUP_DECKS = 500;
export const MAX_DECK_ENTRIES = 250;

export interface CollectionBackup {
  version: 2;
  exportedAt: number;
  owned: Owned[];
  /** Assente nei backup di versione 1: viene normalizzato a lista vuota. */
  decks: SavedDeck[];
}

export interface BackupValidationSuccess {
  ok: true;
  backup: CollectionBackup;
}

export interface BackupValidationFailure {
  ok: false;
  error: string;
}

export type BackupValidation = BackupValidationSuccess | BackupValidationFailure;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonNegativeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function validateRow(value: unknown, index: number): Owned | string {
  if (!isRecord(value)) return `Riga ${index + 1}: formato non valido.`;
  if (typeof value.o !== 'string' || value.o.length === 0 || value.o.length > 200) {
    return `Riga ${index + 1}: ID carta non valido.`;
  }
  if (!isNonNegativeInteger(value.qty) || value.qty === 0) {
    return `Riga ${index + 1}: quantita' non valida.`;
  }
  if (!isNonNegativeInteger(value.foil) || value.foil > value.qty) {
    return `Riga ${index + 1}: foil fuori intervallo.`;
  }
  if (!isNonNegativeInteger(value.addedAt)) {
    return `Riga ${index + 1}: data di aggiunta non valida.`;
  }
  return { o: value.o, qty: value.qty, foil: value.foil, addedAt: value.addedAt };
}


const isOracleId = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= 200;

function validateIdList(value: unknown, label: string, index: number): string[] | string {
  if (!Array.isArray(value)) return `Mazzo ${index + 1}: ${label} non valide.`;
  if (value.length > MAX_DECK_ENTRIES) return `Mazzo ${index + 1}: troppe ${label}.`;
  for (const id of value) if (!isOracleId(id)) return `Mazzo ${index + 1}: ID carta non valido fra le ${label}.`;
  return value as string[];
}

function validateBasics(value: unknown, index: number): SavedBasic[] | string {
  if (!Array.isArray(value)) return `Mazzo ${index + 1}: terre base non valide.`;
  if (value.length > MAX_DECK_ENTRIES) return `Mazzo ${index + 1}: troppe voci di terre base.`;
  const out: SavedBasic[] = [];
  for (const b of value) {
    if (!isRecord(b)) return `Mazzo ${index + 1}: terra base non valida.`;
    if (typeof b.name !== 'string' || !b.name || b.name.length > 100) return `Mazzo ${index + 1}: nome terra base non valido.`;
    if (typeof b.color !== 'string' || b.color.length > 2) return `Mazzo ${index + 1}: colore terra base non valido.`;
    if (!isNonNegativeInteger(b.count) || b.count === 0 || b.count > MAX_DECK_ENTRIES) {
      return `Mazzo ${index + 1}: quantita' terra base non valida.`;
    }
    out.push({ name: b.name, color: b.color, count: b.count });
  }
  return out;
}

function validateDeck(value: unknown, index: number): SavedDeck | string {
  if (!isRecord(value)) return `Mazzo ${index + 1}: formato non valido.`;
  if (typeof value.id !== 'string' || !value.id || value.id.length > 100) return `Mazzo ${index + 1}: ID non valido.`;
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 120) {
    return `Mazzo ${index + 1}: nome non valido.`;
  }
  if (value.format !== 'commander') return `Mazzo ${index + 1}: formato "${String(value.format)}" non supportato.`;
  if (!isOracleId(value.commander)) return `Mazzo ${index + 1}: comandante non valido.`;
  if (!isNonNegativeInteger(value.createdAt) || !isNonNegativeInteger(value.updatedAt)) {
    return `Mazzo ${index + 1}: date non valide.`;
  }

  const spells = validateIdList(value.spells, 'magie', index);
  if (typeof spells === 'string') return spells;
  const lands = validateIdList(value.lands, 'terre', index);
  if (typeof lands === 'string') return lands;
  const basics = validateBasics(value.basics, index);
  if (typeof basics === 'string') return basics;
  if (value.bracket !== undefined && (!Number.isInteger(value.bracket) || Number(value.bracket) < 1 || Number(value.bracket) > 5)) return `Mazzo ${index + 1}: bracket non valido.`;

  return {
    id: value.id, name: value.name.trim(), format: 'commander', commander: value.commander,
    spells, lands, basics, createdAt: value.createdAt, updatedAt: value.updatedAt,
    ...(value.bracket !== undefined ? { bracket: value.bracket as 1 | 2 | 3 | 4 | 5 } : {}),
    ...(typeof value.themeId === 'string' && /^[a-z0-9-]{1,64}$/.test(value.themeId) ? { themeId: value.themeId } : {}),
  };
}

export function validateBackup(value: unknown): BackupValidation {
  if (!isRecord(value)) return { ok: false, error: 'Backup non valido: oggetto atteso.' };
  if (!SUPPORTED_BACKUP_VERSIONS.includes(value.version as 1 | 2)) {
    return { ok: false, error: `Versione backup non supportata: ${String(value.version)}.` };
  }
  if (!isNonNegativeInteger(value.exportedAt)) {
    return { ok: false, error: 'Backup non valido: data di esportazione mancante.' };
  }
  if (!Array.isArray(value.owned)) return { ok: false, error: 'Backup non valido: righe mancanti.' };
  if (value.owned.length > MAX_BACKUP_ROWS) {
    return { ok: false, error: `Backup troppo grande: massimo ${MAX_BACKUP_ROWS.toLocaleString('it')} righe.` };
  }

  const rows: Owned[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < value.owned.length; i++) {
    const row = validateRow(value.owned[i], i);
    if (typeof row === 'string') return { ok: false, error: row };
    if (ids.has(row.o)) return { ok: false, error: `ID duplicato nel backup: ${row.o}.` };
    ids.add(row.o);
    rows.push(row);
  }

  // I backup di versione 1 non avevano i mazzi: e' un'assenza legittima, non
  // un errore. Qualunque altra forma di `decks` invece va respinta.
  let decks: SavedDeck[] = [];
  if (value.decks !== undefined) {
    if (!Array.isArray(value.decks)) return { ok: false, error: 'Backup non valido: mazzi non validi.' };
    if (value.decks.length > MAX_BACKUP_DECKS) {
      return { ok: false, error: `Troppi mazzi nel backup: massimo ${MAX_BACKUP_DECKS}.` };
    }
    const seen = new Set<string>();
    for (let i = 0; i < value.decks.length; i++) {
      const deck = validateDeck(value.decks[i], i);
      if (typeof deck === 'string') return { ok: false, error: deck };
      if (seen.has(deck.id)) return { ok: false, error: `Mazzo duplicato nel backup: ${deck.id}.` };
      seen.add(deck.id);
      decks.push(deck);
    }
  }

  return {
    ok: true,
    backup: { version: BACKUP_VERSION, exportedAt: value.exportedAt, owned: rows, decks },
  };
}

export function parseBackupText(text: string): BackupValidation {
  if (typeof text !== 'string') return { ok: false, error: 'Backup non valido.' };
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes > MAX_BACKUP_BYTES) {
    return { ok: false, error: `Backup troppo grande: massimo ${MAX_BACKUP_BYTES.toLocaleString('it')} byte.` };
  }

  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, error: 'Backup non valido: JSON non leggibile.' };
  }
  return validateBackup(value);
}

/** Export only files that this application can restore. */
export function serializeBackup(value: unknown): string {
  const validated = validateBackup(value);
  if (!validated.ok) throw new Error(validated.error);
  const text = JSON.stringify(validated.backup);
  const parsed = parseBackupText(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return text;
}
