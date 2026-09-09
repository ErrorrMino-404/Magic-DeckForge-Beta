import { db } from '../db';

/**
 * Impostazioni dell'assistente AI.
 *
 * La chiave sta in IndexedDB sul dispositivo, non nel bundle: DeckForge non ha
 * un backend dove nasconderla, quindi la mette chi usa l'app ed e' sua. Senza
 * chiave la funzione non esiste e nessun dato lascia il telefono, esattamente
 * come prima che questo file venisse scritto.
 */
export interface AiSettings {
  /** Chiave Google AI Studio. Vuota = assistente spento. */
  key: string;
  model: string;
  /** Quante carte del pool mandare al modello. */
  poolSize: number;
  /** Quante carte al massimo puo' scegliere: il resto lo mette il motore. */
  coreSize: number;
}

export const AI_DEFAULTS: AiSettings = {
  key: '',
  // Modificabile dalle impostazioni: i nomi dei modelli cambiano piu' in fretta
  // di questo file.
  model: 'gemini-3.6-flash',
  poolSize: 260,
  coreSize: 38,
};

const META_KEY = 'ai-settings';

/** Limiti che tengono il prompt in una taglia sensata anche se il valore salvato e' assurdo. */
const clamp = (n: unknown, lo: number, hi: number, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n))) : fallback;

export function normalizeAiSettings(raw: unknown): AiSettings {
  const v = (raw ?? {}) as Partial<AiSettings>;
  return {
    key: typeof v.key === 'string' ? v.key.trim() : '',
    model: typeof v.model === 'string' && v.model.trim() ? v.model.trim() : AI_DEFAULTS.model,
    poolSize: clamp(v.poolSize, 60, 500, AI_DEFAULTS.poolSize),
    coreSize: clamp(v.coreSize, 5, 60, AI_DEFAULTS.coreSize),
  };
}

export async function loadAiSettings(): Promise<AiSettings> {
  const row = await db.meta.get(META_KEY);
  return normalizeAiSettings(row?.value);
}

export async function saveAiSettings(s: AiSettings): Promise<AiSettings> {
  const clean = normalizeAiSettings(s);
  await db.meta.put({ key: META_KEY, value: clean });
  return clean;
}

export const aiEnabled = (s: AiSettings) => s.key.length > 0;

/**
 * Le prime e ultime lettere della chiave, per far riconoscere all'utente quale
 * ha inserito senza rimetterla in chiaro sullo schermo.
 */
export function maskKey(key: string): string {
  if (key.length <= 8) return '•'.repeat(key.length);
  return `${key.slice(0, 4)}${'•'.repeat(6)}${key.slice(-4)}`;
}
