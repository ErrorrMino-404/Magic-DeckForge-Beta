import type { Card } from '../types';
import { colorsOf } from '../types';
import type { Theme } from '../engine/cube';
import { commanderThemeEvidence } from '../engine/theme';
import {
  BRACKET_RULES, cardScore, synergy, synergyCtx, tribeOf, isLandCard,
  type Bracket, type TagIndex,
} from '../engine';

/**
 * Costruzione del prompt e lettura della risposta. Niente rete qui dentro:
 * e' la parte che si puo' provare senza chiave e senza connessione, ed e' anche
 * la parte dove si sbaglia piu' facilmente.
 */

/** Una carta come la vede il modello: numerata, compatta, senza id opachi. */
export interface PoolEntry {
  i: number;
  card: Card;
  roles: string[];
}

/**
 * Il modello risponde per **indice**, mai per nome.
 *
 * Un nome inventato somiglia a un nome vero e passerebbe inosservato; un indice
 * fuori intervallo si scarta in una riga. E' la sola difesa che serve davvero:
 * il mazzo non puo' contenere carte che il giocatore non possiede.
 */
export interface AiCore {
  /** oracle_id scelti, nell'ordine dato dal modello. */
  ids: string[];
  /** Perche' ciascuna carta sta nel mazzo, per oracle_id. */
  why: Map<string, string>;
  strategy: string;
  combos: { ids: string[]; cards: string[]; how: string }[];
  warnings: string[];
  /** Indici restituiti dal modello che non esistevano nel pool inviato. */
  discarded: number;
  /**
   * Indici validi ma ripetuti: la stessa carta scelta piu' volte. Si contano a
   * parte perche' non sono lo stesso errore -- la carta esiste ed e' posseduta,
   * il modello ha solo sprecato uno slot del nucleo -- e sommarli a `discarded`
   * farebbe dire alla nota del mazzo "fuori dalla collezione" di carte che
   * nella collezione ci sono.
   */
  duplicates: number;
}

/** Keep complete rules text: later abilities can be essential to a combo. */
const fullText = (x: string) => x.replace(/\s*\n\s*/g, ' / ').trim();

/** Mix overall quality and pure synergy so less popular theme cards get seen. */
export function selectPool(
  pool: Card[],
  commander: Card,
  tags: TagIndex,
  limit: number,
  seed?: Card,
  theme?: Theme,
): PoolEntry[] {
  const ctx = synergyCtx(tags, commander);
  const eligible = [...new Map(pool.filter((c) => !isLandCard(c) && c.o !== commander.o)
    .map((c) => [c.o, c])).values()];
  const ranked = eligible.slice().sort((a, b) => cardScore(ctx, b) - cardScore(ctx, a));
  const thematic = eligible.slice().sort((a, b) =>
    synergy(ctx, b) - synergy(ctx, a) || cardScore(ctx, b) - cardScore(ctx, a));
  const selected = new Map<string, Card>();
  const cap = Math.max(0, Math.floor(limit));
  // La carta di partenza entra per prima, qualunque punteggio abbia: chiedere
  // di costruirci attorno senza mandarla sarebbe una domanda senza senso.
  if (seed && cap && eligible.some(c => c.o === seed.o)) selected.set(seed.o, seed);
  if (theme) {
    // Within the prompt budget reserve examples of both halves of the chosen plan.
    const signals = ranked.map(card => ({ card, signal: commanderThemeEvidence(card, theme) }));
    const quota = Math.ceil(cap / 4);
    for (const role of ['enable', 'payoff'] as const) {
      for (const { card } of signals.filter(entry => entry.signal[role]).slice(0, quota)) {
        if (selected.size >= cap) break;
        selected.set(card.o, card);
      }
    }
  }
  // Reserve half the budget for synergy, independent of popularity.
  for (const c of thematic.slice(0, Math.floor(cap / 2))) {
    if (selected.size >= cap) break;
    selected.set(c.o, c);
  }
  for (const c of ranked) {
    if (selected.size >= cap) break;
    selected.set(c.o, c);
  }
  return [...selected.values()]
    .sort((a, b) => cardScore(ctx, b) - cardScore(ctx, a))
    .map((card, i) => ({ i, card, roles: [...tags.rolesOf(card.o)] }));
}

const describe = (c: Card) =>
  `${c.n}${c.it && c.it !== c.n ? ` (it: ${c.it})` : ''} · ${c.m || '—'} · ${c.t}`;

/** Il comandante per esteso: e' la carta su cui si decide tutto il resto. */
export function commanderBlock(commander: Card): string {
  const tribe = tribeOf(commander);
  return [
    `COMANDANTE: ${describe(commander)}`,
    `Indice per le combo: -1 (solo comandante, mai nel nucleo)`,
    `Identita di colore: ${colorsOf(commander.i).join('') || 'incolore'}`,
    `Testo: ${commander.x.replace(/\s*\n\s*/g, ' / ')}`,
    tribe ? `Tribu suggerita dal testo: ${tribe}` : '',
  ].filter(Boolean).join('\n');
}

/** Il pool, due righe per carta. I ruoli sono quelli dei tag, non un'opinione. */
export function poolBlock(entries: PoolEntry[]): string {
  return entries.map((e) => {
    const roles = e.roles.length ? ` [${e.roles.join(',')}]` : '';
    return `${e.i}. ${describe(e.card)}${roles}\n   ${fullText(e.card.x) || '(nessun testo)'}`;
  }).join('\n');
}

/**
 * Il bracket detto al modello. Il pool che riceve e' gia' filtrato, quindi qui
 * non si tratta di fidarsi: quel che resta da chiedergli e' il vincolo che un
 * filtro non sa applicare, cioe' la velocita' del mazzo e le combo infinite da
 * due carte, che nessun tag dell'indice sa riconoscere.
 */
export function bracketBlock(bracket: Bracket): string {
  const rule = BRACKET_RULES[bracket];
  const combo = bracket <= 2
    ? 'Non proporre combo infinite da due carte: a questo tavolo non si giocano.'
    : bracket === 3
      ? 'Le combo infinite da due carte sono ammesse solo come chiusura tardiva, non come piano principale.'
      : 'Le combo sono ammesse: se ne vedi una, quello e il piano del mazzo.';
  const pace = bracket <= 2
    ? 'Il mazzo deve reggere una partita lunga, non chiuderla al quarto turno.'
    : bracket === 3
      ? 'Il mazzo puo vincere in modo deciso, senza pero puntare al turno piu veloce possibile.'
      : 'Punta a vincere il prima possibile con le carte disponibili.';
  return [
    '',
    `BRACKET RICHIESTO: ${bracket} - ${rule.name}. ${rule.blurb}`,
    combo,
    pace,
    'Le carte fuori bracket sono gia state tolte dalla lista: quello che vedi e ammesso.',
  ].join('\n');
}

export function instructions(coreSize: number): string {
  return `Sei un costruttore esperto di mazzi Magic per il formato Commander.

Ricevi un comandante e le carte che il giocatore possiede davvero nei suoi
colori, gia' filtrate per legalita' e identita' di colore. Scegli il NUCLEO del
mazzo: al massimo ${coreSize} carte che stanno insieme per una ragione precisa.

Il tuo compito e' la parte che un punteggio numerico non sa fare: combo, catene
di effetti, carte che questo comandante rende molto piu' forti di quanto
sembrino da sole.

Le carte generiche di supporto (mana extra, pescata, rimozioni sciolte) NON
sceglierle: le mette dopo un motore deterministico che conosce curva e quote di
ruolo. Ogni slot che occupi con una carta generica e' uno slot che togli a
quel motore.

Regole:
- Rispondi con gli INDICI numerici delle carte della lista, mai con i nomi. Le
  carte fuori lista il giocatore non le ha e vengono scartate.
- Nessuna terra e nessun duplicato nel nucleo. Le terre sono gestite dal motore.
- Il comandante ha indice -1: usalo nelle combo, mai nel nucleo.
- Per ogni carta scrivi in una riga perche' sta in questo mazzo *con questo
  comandante*. Non ripetere il testo della carta, che chi legge ha davanti:
  spiega il legame. Se non sai dire il legame, quella carta non serve.
- Le combo elencale a parte, con le carte che le compongono e cosa producono
  messe insieme. Usa solo carte scelte nel nucleo e, se serve, il comandante (-1).
  Specifica nell'effetto prerequisiti, mana iniziale, sequenza e risultato.
  Verifica costi, tap, debolezza da evocazione e limiti una volta per turno.
  Non chiamare infinita una sequenza che consuma risorse non rinnovabili.
  Se non sei sicuro, ometti la combo e spiega il dubbio nelle avvertenze.
- La lista e' una preselezione: non dedurre che una carta non elencata non sia
  posseduta. Le avvertenze devono riferirsi soltanto alle carte ricevute.
- Se il pool non regge nessun tema forte, dillo nelle avvertenze e scegli meno
  carte. Venti scelte motivate valgono piu' di quaranta riempitive.
- Scrivi in italiano, diretto e concreto.`;
}

/** Schema della risposta: la struttura la impone l'API, non una preghiera nel prompt. */
export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    strategia: {
      type: 'string',
      description: 'Due o tre frasi: come vince questo mazzo, con queste carte.',
    },
    nucleo: {
      type: 'array',
      description: 'Le carte scelte, dalla piu importante alla meno.',
      items: {
        type: 'object',
        properties: {
          indice: { type: 'integer', description: 'Indice della carta nella lista ricevuta.' },
          motivo: { type: 'string', description: 'Una riga: il legame con il comandante.' },
        },
        required: ['indice', 'motivo'],
      },
    },
    combo: {
      type: 'array',
      description: 'Combo fra carte del nucleo e comandante (indice -1). Vuota se incerte.',
      items: {
        type: 'object',
        properties: {
          indici: { type: 'array', items: { type: 'integer' } },
          effetto: { type: 'string', description: 'Prerequisiti, mana iniziale, sequenza e risultato della combo.' },
        },
        required: ['indici', 'effetto'],
      },
    },
    avvertenze: {
      type: 'array',
      description: 'Cosa manca o non convince nel pool. Vuota se non c e nulla da dire.',
      items: { type: 'string' },
    },
  },
  required: ['strategia', 'nucleo'],
} as const;

/**
 * La carta da cui l'utente vuole partire, indicata al modello per indice.
 * E' gia' fissata nel mazzo dal motore: qui non si chiede se debba entrare, ma
 * di costruirci attorno.
 */
function seedBlock(seed: Card, entries: PoolEntry[]): string {
  const entry = entries.find((e) => e.card.o === seed.o);
  if (!entry) return '';
  return [
    ``,
    `CARTA DI PARTENZA: indice ${entry.i}, ${describe(seed)}`,
    'Il giocatore vuole costruire attorno a questa carta. E gia fissata nel mazzo:',
    'mettila nel nucleo, per prima, e scegli il resto in funzione sua oltre che del',
    'comandante. Se il pool non la sostiene, dillo nelle avvertenze invece di far',
    'finta che funzioni.',
  ].join('\n');
}

export function buildPrompt(
  commander: Card,
  entries: PoolEntry[],
  coreSize: number,
  seed?: Card,
  bracket?: Bracket,
  theme?: Theme,
): { system: string; user: string } {
  const start = seed ? seedBlock(seed, entries) : '';
  const level = bracket !== undefined ? bracketBlock(bracket) : '';
  return {
    system: instructions(coreSize),
    user: [commanderBlock(commander), level, start,
      theme && `Tema scelto: ${theme.label}. ${theme.description} Scegli carte complementari e spiega come interagiscono. Se manca supporto, indicalo nelle avvertenze.`,
      `CARTE DISPONIBILI (${entries.length}):\n${poolBlock(entries)}`].filter(Boolean).join('\n\n'),
  };
}

const asString = (v: unknown, max: number) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/**
 * Dalla risposta grezza al nucleo verificato. Tutto cio' che non combacia col
 * pool inviato viene scartato e contato: una risposta storta deve degradare il
 * risultato, non poterlo rompere.
 */
export function parseCore(raw: unknown, entries: PoolEntry[], coreSize: number, commander?: Card): AiCore {
  const byIndex = new Map(entries.map((e) => [e.i, e.card]));
  const r = (raw ?? {}) as Record<string, unknown>;

  const ids: string[] = [];
  const why = new Map<string, string>();
  const chosen = new Set<string>();
  let discarded = 0;
  let duplicates = 0;

  for (const item of Array.isArray(r.nucleo) ? r.nucleo : []) {
    if (ids.length >= coreSize) break;
    const row = (item ?? {}) as Record<string, unknown>;
    const card = typeof row.indice === 'number' && Number.isInteger(row.indice)
      ? byIndex.get(row.indice) : undefined;
    if (!card || isLandCard(card) || card.o === commander?.o) { discarded++; continue; }
    if (chosen.has(card.o)) { duplicates++; continue; }
    chosen.add(card.o);
    ids.push(card.o);
    why.set(card.o, asString(row.motivo, 240));
  }

  const combos: AiCore['combos'] = [];
  for (const item of Array.isArray(r.combo) ? r.combo : []) {
    const row = (item ?? {}) as Record<string, unknown>;
    const indices = Array.isArray(row.indici) ? row.indici : [];
    const members = indices.map((i) => {
      if (typeof i !== 'number' || !Number.isInteger(i)) return undefined;
      if (i === -1) return commander;
      const card = byIndex.get(i);
      return card && chosen.has(card.o) ? card : undefined;
    });
    // Reject the whole combo if even one component is missing; never shrink it.
    if (members.some((c) => !c)) continue;
    const unique = [...new Map((members as Card[]).map((c) => [c.o, c])).values()];
    const how = asString(row.effetto, 1600);
    if (unique.length >= 2 && how) combos.push({
      ids: unique.map((c) => c.o), cards: unique.map((c) => c.it || c.n), how,
    });
  }

  const warnings = (Array.isArray(r.avvertenze) ? r.avvertenze : [])
    .map((w) => asString(w, 240))
    .filter(Boolean)
    .slice(0, 8);

  return {
    ids, why, strategy: asString(r.strategia, 600), combos, warnings, discarded, duplicates,
  };
}

/** Validate component presence by oracle id, including the commander. */
export function combosInDeck(core: AiCore, cards: Card[]): AiCore['combos'] {
  const present = new Set(cards.map((c) => c.o));
  return core.combos.filter((combo) => combo.ids.every((id) => present.has(id)));
}
