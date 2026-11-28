import type { Card } from '../types';
import { THEMES } from '../engine/cube';
import { commanderThemeEvidence, themeSupportBonus } from '../engine/theme';
import {
  buildCommanderDeck, cardScore, filterForBracket, poolFor, synergyCtx,
  type Bracket, type BuiltDeck, type OwnedCard, type TagIndex,
} from '../engine';
import { generateCore } from './gemini';
import { parseCore, buildPrompt, selectPool, combosInDeck, type AiCore } from './prompt';
import type { AiSettings } from './config';

export { AiNonConfigurata, AiNonRaggiungibile, testConnection } from './gemini';
export {
  loadAiSettings, saveAiSettings, normalizeAiSettings, aiEnabled, maskKey,
  AI_DEFAULTS, type AiSettings,
} from './config';
export { selectPool, parseCore, buildPrompt, type AiCore, type PoolEntry } from './prompt';

/**
 * Il mazzo costruito con l'assistente: sempre un `BuiltDeck` normale, piu' le
 * spiegazioni. Il resto dell'app continua a trattarlo come qualsiasi altro
 * mazzo -- si salva, si modifica e si esporta allo stesso modo.
 */
export interface AiDeck {
  deck: BuiltDeck;
  plan: AiPlan;
}

export interface AiPlan {
  strategy: string;
  /** Motivazione per oracle_id. Solo per le carte che il modello ha scelto. */
  why: Map<string, string>;
  combos: { cards: string[]; how: string }[];
  warnings: string[];
  /** Quante carte del nucleo sono davvero finite nel mazzo. */
  kept: number;
  requested: number;
  model: string;
}

/**
 * Divisione del lavoro: il modello sceglie il nucleo sinergico, il motore fa
 * tutto il resto.
 *
 * Non e' timidezza. Curva, quote di ruolo, base di terre e le 100 carte esatte
 * sono vincoli aritmetici con una risposta giusta: darli a un modello
 * significa ottenere ogni tanto un mazzo di 97 carte con quattro rimozioni.
 * Combo e sinergie non lo sono, ed e' li' che un punteggio numerico non arriva.
 */
export async function buildDeckWithAi(
  owned: OwnedCard[],
  commander: Card,
  tags: TagIndex,
  settings: AiSettings,
  opts: { signal?: AbortSignal; assumeBasics?: boolean; seed?: Card; bracket?: Bracket; themeId?: string } = {},
): Promise<AiDeck> {
  const assumeBasics = opts.assumeBasics ?? true;
  const seed = opts.seed;
  const all = poolFor(owned, commander, { assumeBasics });
  // Al modello si manda gia' il pool del bracket: chiedergli di rispettare un
  // limite che potremmo imporre con un filtro sarebbe fiducia mal riposta, e
  // ogni carta fuori bracket che sceglie e' uno slot del nucleo sprecato,
  // perche' il costruttore la scarterebbe comunque.
  const ctx = synergyCtx(tags, commander);
  const theme = THEMES.find(candidate => candidate.id === opts.themeId);
  const themeBonus = theme && opts.bracket !== undefined
    ? themeSupportBonus([commander, ...all], card => commanderThemeEvidence(card, theme)) : undefined;
  const rank = (c: Card) => cardScore(ctx, c) + (themeBonus?.(c) ?? 0)
    + (themeBonus && c.o === seed?.o ? 2 : 0);
  const pool = opts.bracket === undefined
    ? all
    : filterForBracket(all, tags, opts.bracket, rank, [commander]).kept;
  const entries = selectPool(pool, commander, tags, settings.poolSize, seed, theme);

  const { system, user } = buildPrompt(commander, entries, settings.coreSize, seed, opts.bracket, theme);
  const raw = await generateCore(settings, { system, user, signal: opts.signal });
  const core = parseCore(raw, entries, settings.coreSize, commander);

  const deck = buildCommanderDeck(owned, commander, tags, {
    assumeBasics,
    bracket: opts.bracket,
    themeId: theme?.id,
    // La carta di partenza la fissa l'app, non il modello: l'utente l'ha
    // scelta, e un modello distratto non deve poterla lasciare fuori.
    pinned: seed ? [seed.o, ...core.ids] : core.ids,
  });

  return { deck, plan: planOf(core, deck, settings.model) };
}

/**
 * Le note dell'assistente diventano note del mazzo solo quando dicono qualcosa
 * di verificabile. Il numero di carte del nucleo davvero entrate e' la sola
 * misura onesta di quanto la proposta sia sopravvissuta ai vincoli del formato.
 */
function planOf(core: AiCore, deck: BuiltDeck, model: string): AiPlan {
  const inDeck = new Set(deck.spells.map((c) => c.o));
  const kept = core.ids.filter((id) => inDeck.has(id)).length;

  if (core.discarded > 0) {
    deck.notes.push(
      `l assistente ha indicato ${core.discarded} carte fuori dalla collezione: scartate`,
    );
  }
  if (core.duplicates > 0) {
    deck.notes.push(
      `l assistente ha ripetuto ${core.duplicates} carte gia scelte: altrettanti slot del nucleo persi`,
    );
  }
  if (kept < core.ids.length) {
    deck.notes.push(
      `${core.ids.length - kept} carte del nucleo non sono entrate: erano terre o gia nel mazzo`,
    );
  }

  return {
    strategy: core.strategy,
    why: new Map([...core.why].filter(([id]) => inDeck.has(id))),
    combos: combosInDeck(core, [deck.commander, ...deck.spells, ...deck.lands]),
    warnings: core.warnings,
    kept,
    requested: core.ids.length,
    model,
  };
}
