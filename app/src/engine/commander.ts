import type { Card } from '../types';
import { quality, synergy, synergyCtx, tribeOf } from './score';
import type { TagIndex } from './tagindex';

export interface OwnedCard { card: Card; qty: number }

export interface InventoryCard { card: Card; qty: number }

/** A Commander deck has 99 main-deck cards: 60--66 spells and 33--39 lands. */
export const MIN_SPELLS = 60;
export const MAX_SPELLS = 66;
export const MIN_LANDS = 33;
export const MAX_LANDS = 39;

/**
 * Le quattro voci che compongono il punteggio, ciascuna 0..1, con il peso che
 * hanno nella somma. Si espongono perche' il numero finale da solo non dice
 * nulla: 42 e' un buon punteggio o uno mediocre solo rispetto a come e' nato.
 */
export interface ScorePart {
  key: 'quality' | 'synergy' | 'coverage' | 'commander';
  /** Valore normalizzato 0..1. */
  value: number;
  /** Quanto pesa nel totale: i quattro pesi sommano a 1. */
  weight: number;
}

export interface CommanderOption {
  commander: Card;
  /** Carte della collezione compatibili con la sua identita' di colore. */
  poolSize: number;
  score: number;
  avgQuality: number;
  avgSynergy: number;
  /** Le voci del punteggio, nell'ordine in cui si mostrano. */
  parts: ScorePart[];
  tribe: string | null;
  buildable: boolean;
  reasons: string[];
}

/** I pesi della somma. Unico posto in cui sono scritti: il punteggio e l'interfaccia leggono da qui. */
export const SCORE_WEIGHTS = {
  quality: 0.40, synergy: 0.35, coverage: 0.15, commander: 0.10,
} as const;

const COMMANDER_BIT = 1;      // vedi FORMATS in ../types

const frontType = (c: Card) => c.t.split(' // ')[0];
export const isLegendary = (c: Card) => /\bLegendary\b/.test(frontType(c));

/** Single-card commanders use the front face and Commander legality. */
export function isCommander(c: Card): boolean {
  if (!(c.l & COMMANDER_BIT)) return false;
  const type = frontType(c);
  if (isLegendary(c)) {
    if (/\bCreature\b/.test(type)) return true;
    if (/\b(Vehicle|Spacecraft)\b/.test(type) && c.pw != null && c.tg != null) return true;
    // Grist is also a creature in every zone except the battlefield.
    if (c.n === 'Grist, the Hunger Tide') return true;
  }
  return /can be your commander/i.test(c.x.split('\n//\n')[0]);
}

/** The deck builder uses a card's front face; modal double-faced cards stay spells. */
export const isLandCard = (c: Card) => /Land/.test(frontType(c));

/** Un mazzo Commander e' singleton: le terre base sono l'unica eccezione. */
export const isBasicLand = (c: Card) => /Basic/.test(frontType(c)) && isLandCard(c);

/** Ignore malformed collection rows before any deck or ranking calculation. */
export function validOwnedQuantity(qty: number): boolean {
  return Number.isSafeInteger(qty) && qty > 0;
}

/**
 * Collapse collection rows by oracle id. Non-basic cards are still singleton in
 * Commander, while the summed quantity is retained for actual basic-land stock.
 */
export function inventoryOf(owned: OwnedCard[]): Map<string, InventoryCard> {
  const inventory = new Map<string, InventoryCard>();
  for (const { card, qty } of owned) {
    if (!validOwnedQuantity(qty)) continue;
    const current = inventory.get(card.o);
    if (current) current.qty += qty;
    else inventory.set(card.o, { card, qty });
  }
  return inventory;
}

export function isOwnedCommander(
  inventory: Map<string, InventoryCard>,
  commander: Card,
): boolean {
  return isCommander(commander) && (inventory.get(commander.o)?.qty ?? 0) > 0;
}

/** Color a basic actually produces; Snow-Covered basics and Wastes are included. */
export function basicColor(card: Card): string | null {
  const produced = card.p ?? card.i;
  for (let bit = 1, i = 0; i < 5; i++, bit <<= 1) {
    if (produced & bit) return ['W', 'U', 'B', 'R', 'G'][i];
  }
  return /Wastes/i.test(card.n) ? 'C' : null;
}

export interface CommanderInventory {
  pool: Card[];
  spells: Card[];
  lands: Card[];
  basics: InventoryCard[];
  spellCount: number;
  landCount: number;
  basicCount: number;
  landCapacity: number;
  buildable: boolean;
  requiredSpells: number;
}

/**
 * The inexpensive inventory pass shared by commander ranking and building.
 * It deliberately does not score cards or run local search.
 */
export interface InventoryOpts {
  /**
   * Se le terre base contino come illimitate. Nessuno scansiona le proprie
   * Pianure: pretenderle in collezione fa risultare "non costruibile" quasi
   * ogni comandante. Con false si usano solo quelle davvero possedute.
   */
  assumeBasics?: boolean;
}

export function commanderInventory(
  owned: OwnedCard[],
  commander: Card,
  opts: InventoryOpts = {},
): CommanderInventory {
  const inventory = inventoryOf(owned);
  const pool: Card[] = [];
  const basics: InventoryCard[] = [];
  for (const { card, qty } of inventory.values()) {
    if (card.o === commander.o) continue;
    if ((card.l & COMMANDER_BIT) === 0) continue;
    if ((card.i & ~commander.i) !== 0) continue;
    if (isBasicLand(card)) {
      if (basicColor(card)) basics.push({ card, qty });
      continue;
    }
    pool.push(card);
  }
  const spells = pool.filter((card) => !isLandCard(card));
  const lands = pool.filter(isLandCard);
  const basicCount = basics.reduce((sum, basic) => sum + basic.qty, 0);
  // Con le basi assunte illimitate la capacita' non deve mai fare da collo di
  // bottiglia: 99 e' il massimo che un mazzo possa richiedere. Fermarsi a
  // MAX_LANDS lascerebbe incompleti proprio i casi che ne hanno piu' bisogno,
  // cioe' i pool di magie troppo sottili per riempire i 60 slot canonici.
  const usableBasics = opts.assumeBasics ? Math.max(basicCount, 99) : basicCount;
  const landCapacity = lands.length + usableBasics;
  const requiredSpells = Math.max(MIN_SPELLS, 99 - Math.min(MAX_LANDS, landCapacity));
  return {
    pool, spells, lands, basics, spellCount: spells.length, landCount: lands.length,
    basicCount, landCapacity, requiredSpells,
    buildable: requiredSpells <= MAX_SPELLS && spells.length >= requiredSpells && landCapacity >= MIN_LANDS,
  };
}

/**
 * Carte della collezione giocabili sotto questo comandante: legali in EDH e
 * con identita' di colore contenuta in quella del comandante.
 */
export function poolFor(owned: OwnedCard[], commander: Card, opts: InventoryOpts = {}): Card[] {
  return commanderInventory(owned, commander, opts).pool;
}

/**
 * Ordina i comandanti possibili nella collezione.
 * Non basta che il comandante sia buono: serve che la collezione abbia
 * abbastanza carte *nei suoi colori* per riempire 99 slot.
 */
export function rankCommanders(
  owned: OwnedCard[],
  tags: TagIndex,
  opts: { minPool?: number; limit?: number } & InventoryOpts = {},
): CommanderOption[] {
  const minPool = opts.minPool ?? 60;
  const inventory = inventoryOf(owned);
  const candidates = [...inventory.values()].map(({ card }) => card).filter(isCommander);

  const out: CommanderOption[] = [];
  for (const cmd of candidates) {
    const summary = commanderInventory(owned, cmd, opts);
    const pool = summary.pool;
    const ctx = synergyCtx(tags, cmd);

    // La qualita' media su tutto il pool e' fuorviante: un mazzo usa le carte
    // migliori, non quelle mediane. Guardiamo le 60 che giocheremmo davvero.
    const scored = pool
      .map((c) => ({ c, q: quality(c), s: synergy(ctx, c) }))
      .sort((a, b) => (b.q + b.s) - (a.q + a.s))
      .slice(0, 60);

    const n = scored.length || 1;
    const avgQuality = scored.reduce((a, x) => a + x.q, 0) / n;
    const avgSynergy = scored.reduce((a, x) => a + x.s, 0) / n;
    const tribe = tribeOf(cmd);

    // La copertura satura: oltre il minimo, avere piu' carte non migliora il
    // mazzo, permette solo di costruirlo. Il resto lo decide la qualita'.
    const coverage = Math.min(1, pool.length / (minPool * 2));

    const commanderQuality = quality(cmd);
    const parts: ScorePart[] = [
      { key: 'quality', value: avgQuality, weight: SCORE_WEIGHTS.quality },
      { key: 'synergy', value: avgSynergy, weight: SCORE_WEIGHTS.synergy },
      { key: 'coverage', value: coverage, weight: SCORE_WEIGHTS.coverage },
      { key: 'commander', value: commanderQuality, weight: SCORE_WEIGHTS.commander },
    ];
    const score = parts.reduce((sum, p) => sum + p.weight * p.value, 0);

    const reasons: string[] = [];
    if (tribe) reasons.push(`tema tribale: ${tribe}`);
    if (avgSynergy > 0.25) reasons.push('la collezione ha molte carte a tema');
    if (avgQuality > 0.55) reasons.push('carte forti disponibili nei suoi colori');
    if (!summary.buildable) {
      if (summary.spellCount < summary.requiredSpells) {
        reasons.push(`servono altre ${summary.requiredSpells - summary.spellCount} magie nei suoi colori`);
      }
      if (summary.landCapacity < MIN_LANDS) {
        reasons.push(`servono altre ${MIN_LANDS - summary.landCapacity} terre possedute legali`);
      }
    }
    if (pool.length < minPool && !reasons.some((reason) => reason.startsWith('servono altre'))) {
      reasons.push(`servono altre ${minPool - pool.length} carte nei suoi colori`);
    }

    out.push({
      commander: cmd, poolSize: pool.length, score, avgQuality, avgSynergy, parts,
      tribe, buildable: summary.buildable, reasons,
    });
  }

  out.sort((a, b) => Number(b.buildable) - Number(a.buildable) || b.score - a.score);
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/**
 * La carta puo' stare nel mazzo di questo comandante? Legale in Commander e con
 * identita' di colore contenuta in quella del comandante: le stesse due regole
 * che filtrano il pool, applicate a una carta sola.
 */
export function playableUnder(card: Card, commander: Card): boolean {
  return (card.l & COMMANDER_BIT) !== 0
    && (card.i & ~commander.i) === 0
    && card.o !== commander.o;
}

/** Un comandante candidato a costruire attorno a una carta scelta. */
export interface CardStart {
  option: CommanderOption;
  /** Quanto quel comandante sfrutta la carta di partenza, 0..1. */
  fit: number;
}

/**
 * Il percorso inverso: si parte da una carta e si cerca chi la comanda.
 *
 * Ordinare per solo punteggio del comandante darebbe i soliti comandanti forti,
 * che e' esattamente cio' che non si sta chiedendo: chi parte da una carta
 * vuole chi la sfrutta. La sinergia con la carta pesa quindi piu' della
 * qualita' generale, ma non tutto -- un comandante che la sfrutta e non ha
 * abbastanza carte nei suoi colori resta un mazzo che non si costruisce.
 */
export function commandersForCard(
  owned: OwnedCard[],
  seed: Card,
  tags: TagIndex,
  opts: { limit?: number } & InventoryOpts = {},
): CardStart[] {
  const out: CardStart[] = [];
  for (const option of rankCommanders(owned, tags, opts)) {
    if (!playableUnder(seed, option.commander)) continue;
    const fit = synergy(synergyCtx(tags, option.commander), seed);
    out.push({ option, fit });
  }
  out.sort((a, b) =>
    Number(b.option.buildable) - Number(a.option.buildable)
    || (0.6 * b.fit + 0.4 * b.option.score) - (0.6 * a.fit + 0.4 * a.option.score));
  return opts.limit ? out.slice(0, opts.limit) : out;
}
