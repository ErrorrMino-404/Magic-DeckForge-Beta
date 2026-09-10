import type { Card } from '../types';
import type { BuiltDeck } from './build';
import type { TagIndex } from './tagindex';
import {
  basicSim, mulberry32, payIndices, shuffle, toSim, type Cost, type SimCard,
} from './goldfish';

/**
 * La prova a mano: si pesca davvero, una carta alla volta, e si decide.
 *
 * Il goldfish risponde "questo mazzo parte?" con una percentuale su seicento
 * partite. Utile, ma una percentuale non fa vedere *com'e'* la mano: quali
 * carte arrivano insieme, quale terra manca al turno tre, quante volte si resta
 * con la magia da sei in mano. Quella cosa li' si sente solo giocando, ed e'
 * l'unica ragione per cui esiste questo modulo.
 *
 * Le regole simulate sono le stesse del goldfish -- terre, mana, costi -- e i
 * mattoni sono letteralmente gli stessi (`toSim`, `payIndices`): se le due
 * schermate divergessero su cosa e' lanciabile, una delle due starebbe mentendo.
 * Quello che qui si aggiunge e' la scelta: la posa di terra, quale magia
 * lanciare e quando, il mulligan. Nel goldfish decide un'euristica, qui decide
 * chi guarda.
 *
 * Non e' un motore di regole: le magie risolvono e non fanno niente. Vale
 * l'elenco di avvertenze del goldfish, piu' una -- una pescata extra qui la si
 * chiede a mano col pulsante, perche' il modulo non legge il testo delle carte.
 */

/** Una copia fisica nel mazzo. Due Montagne sono due `PlayCard` distinte. */
export interface PlayCard {
  /** Identita' della copia, stabile per tutta la partita. */
  uid: number;
  name: string;
  /** La carta dell'indice, o null per una terra base (l'indice non la porta). */
  card: Card | null;
  sim: SimCard;
}

export interface Permanent {
  card: PlayCard;
  tapped: boolean;
  /** Arrivata in questo turno *ed* e' una creatura che fa mana: non tappa
   *  ancora. Un artefatto invece paga subito, ed e' perche' Sol Ring conta. */
  sick: boolean;
}

export interface LogLine { turn: number; text: string }

/** Mana disponibile, unita' per unita': una fonte da due ne mette due. */
export interface ManaUnit {
  mask: number;
  /** Indice del permanente che lo produce, -1 se e' gia' in riserva. */
  source: number;
}

export interface PlaytestState {
  seed: number;
  /** Chi parte non pesca al primo turno. */
  onThePlay: boolean;
  /** In `mulligan` si guarda la mano e si decide; in `gioco` si gioca. */
  phase: 'mulligan' | 'gioco';
  /** 0 finche' si e' in mulligan: il primo turno comincia quando si tiene. */
  turn: number;
  /** Quante volte si e' rimescolato. Alla londinese e' anche quante carte
   *  vanno rimesse sotto al momento di tenere. */
  mulligans: number;
  library: PlayCard[];
  hand: PlayCard[];
  board: Permanent[];
  /** Istantanei e stregonerie gia' lanciati: non restano in gioco. */
  resolved: PlayCard[];
  commander: PlayCard;
  /** Quante volte e' stato lanciato: la tassa e' due mana per ognuna. */
  commanderCasts: number;
  /** Turno della prima calata, cioe' il numero che il goldfish stima. */
  commanderTurn: number | null;
  landPlayed: boolean;
  /** Mana prodotto e non ancora speso in questo turno. */
  pool: number[];
  log: LogLine[];
}

/** Quante volte al massimo si rimescola. Sotto la mano da uno non si scende. */
export const MAX_MULLIGANS = 6;

export interface PlaytestOpts {
  seed?: number;
  onThePlay?: boolean;
}

/** Le terre e i permanenti restano in gioco; il resto risolve e se ne va. */
function staysOnBoard(pc: PlayCard): boolean {
  return pc.card === null || !/Instant|Sorcery/.test(pc.card.t);
}

/** Il mazzo come pila di copie distinte, comandante escluso. */
function libraryOf(deck: BuiltDeck, tags: TagIndex): PlayCard[] {
  const out: PlayCard[] = [];
  let uid = 1;
  for (const c of [...deck.spells, ...deck.lands]) {
    out.push({ uid: uid++, name: c.it || c.n, card: c, sim: toSim(c, tags) });
  }
  for (const b of deck.basics) {
    for (let i = 0; i < b.count; i++) {
      out.push({ uid: uid++, name: b.name, card: null, sim: basicSim(b.color) });
    }
  }
  return out;
}

/**
 * Nuova partita: si mescola e si guardano sette carte.
 *
 * Il seme sta nello stato e non in una variabile nascosta, cosi' "rimescola"
 * e' semplicemente una partita nuova con un seme nuovo, e la stessa partita si
 * puo' rigiocare identica passando lo stesso seme -- che e' come si scrive un
 * test su una cosa che pesca a caso.
 */
export function newPlaytest(
  deck: BuiltDeck,
  tags: TagIndex,
  opts: PlaytestOpts = {},
): PlaytestState {
  const seed = opts.seed ?? Math.floor(Math.random() * 0xffffffff);
  const onThePlay = opts.onThePlay ?? true;
  const shuffled = shuffle(libraryOf(deck, tags), mulberry32(seed));
  const cmd = deck.commander;
  return {
    seed,
    onThePlay,
    phase: 'mulligan',
    turn: 0,
    mulligans: 0,
    library: shuffled.slice(7),
    hand: shuffled.slice(0, 7),
    board: [],
    resolved: [],
    commander: { uid: 0, name: cmd.it || cmd.n, card: cmd, sim: toSim(cmd, tags) },
    commanderCasts: 0,
    commanderTurn: null,
    landPlayed: false,
    pool: [],
    log: [],
  };
}

/**
 * Rimescola e riguarda sette carte. Il seme cambia in modo deducibile dal
 * precedente: la partita resta riproducibile anche dopo tre mulligan.
 */
export function mulligan(state: PlaytestState): PlaytestState {
  if (state.phase !== 'mulligan' || state.mulligans >= MAX_MULLIGANS) return state;
  const seed = (state.seed + 0x9e3779b1) >>> 0;
  const all = [...state.hand, ...state.library];
  const shuffled = shuffle(all, mulberry32(seed));
  return {
    ...state,
    seed,
    mulligans: state.mulligans + 1,
    library: shuffled.slice(7),
    hand: shuffled.slice(0, 7),
  };
}

/** Quante carte vanno rimesse sotto per tenere questa mano. */
export const toBottom = (state: PlaytestState): number => state.mulligans;

/**
 * Si tiene. Alla londinese si e' pescato sette comunque, e ora si rimette sotto
 * una carta per ogni mulligan fatto -- scegliendola, che e' tutto il punto della
 * regola londinese e la parte che il goldfish, dovendo decidere da solo,
 * approssima con un'euristica.
 */
export function keepHand(state: PlaytestState, bottomUids: number[]): PlaytestState {
  if (state.phase !== 'mulligan') return state;
  const want = toBottom(state);
  const bottom = new Set(bottomUids);
  if (bottom.size !== want) return state;

  const kept = state.hand.filter((c) => !bottom.has(c.uid));
  const under = state.hand.filter((c) => bottom.has(c.uid));
  const started: PlaytestState = {
    ...state,
    phase: 'gioco',
    hand: kept,
    library: [...state.library, ...under],
    log: [{
      turn: 0,
      text: want === 0
        ? `Mano da sette tenuta, ${state.onThePlay ? 'si parte' : 'si gioca secondi'}.`
        : `Mano tenuta a ${kept.length} dopo ${want === 1 ? 'un mulligan' : want + ' mulligan'}.`,
    }],
  };
  return beginTurn(started, 1);
}

/** Turno nuovo: si stappa, si scioglie la riserva, si pesca. */
function beginTurn(state: PlaytestState, turn: number): PlaytestState {
  const board = state.board.map((p) => ({ ...p, tapped: false, sick: false }));
  const drawing = !(turn === 1 && state.onThePlay);
  const next: PlaytestState = {
    ...state, turn, board, pool: [], landPlayed: false,
    log: [...state.log, { turn, text: `--- Turno ${turn}` }],
  };
  return drawing ? draw(next, 1) : next;
}

/** Passa al turno successivo. */
export function nextTurn(state: PlaytestState): PlaytestState {
  if (state.phase !== 'gioco') return state;
  return beginTurn(state, state.turn + 1);
}

/**
 * Pesca. Il mazzo che finisce non fa perdere la partita qui: non c'e' partita
 * da perdere, e dirlo e' piu' utile che simulare una sconfitta per decking.
 */
export function draw(state: PlaytestState, n = 1): PlaytestState {
  let { library, hand, log } = state;
  for (let i = 0; i < n; i++) {
    if (!library.length) {
      return { ...state, library, hand, log: [...log, { turn: state.turn, text: 'Il mazzo e finito.' }] };
    }
    const [top, ...rest] = library;
    library = rest;
    hand = [...hand, top];
    log = [...log, { turn: state.turn, text: `Pesca ${top.name}.` }];
  }
  return { ...state, library, hand, log };
}

/** La terra del turno. Una sola, come da regolamento. */
export function playLand(state: PlaytestState, uid: number): PlaytestState {
  if (state.phase !== 'gioco' || state.landPlayed) return state;
  const card = state.hand.find((c) => c.uid === uid);
  if (!card || !card.sim.land) return state;
  return {
    ...state,
    hand: state.hand.filter((c) => c.uid !== uid),
    board: [...state.board, { card, tapped: card.sim.tapped, sick: false }],
    landPlayed: true,
    log: [...state.log, {
      turn: state.turn,
      text: `Gioca ${card.name}${card.sim.tapped ? ' (entra TAPpata)' : ''}.`,
    }],
  };
}

/** Il mana disponibile adesso: la riserva, piu' ogni fonte stappata e pronta. */
export function manaUnits(state: PlaytestState): ManaUnit[] {
  const units: ManaUnit[] = state.pool.map((mask) => ({ mask, source: -1 }));
  state.board.forEach((p, i) => {
    if (!p.card.sim.source || p.tapped || p.sick) return;
    for (let k = 0; k < p.card.sim.amount; k++) units.push({ mask: p.card.sim.produces, source: i });
  });
  return units;
}

/** Quanto mana si puo' fare in questo istante. */
export const availableMana = (state: PlaytestState): number => manaUnits(state).length;

/**
 * La tassa del comandante: due mana in piu' per ogni volta che e' gia' stato
 * lanciato dalla zona di comando.
 */
export function commanderCost(state: PlaytestState): Cost {
  const base = state.commander.sim.cost;
  return { generic: base.generic + 2 * state.commanderCasts, pips: base.pips };
}

/** Il comandante e' in campo, o e' ancora in zona di comando? */
export const commanderOnBoard = (state: PlaytestState): boolean =>
  state.board.some((p) => p.card.uid === state.commander.uid);

/**
 * Paga un costo TAPpando le fonti giuste.
 *
 * Quel che avanza da una fonte gia' TAPpata finisce in riserva -- Sol Ring
 * usato per una magia da uno lascia un mana buono per il resto del turno --
 * mentre le fonti mai toccate restano semplicemente sul campo, stappate.
 */
function pay(state: PlaytestState, cost: Cost): Pick<PlaytestState, 'board' | 'pool'> | null {
  const units = manaUnits(state);
  const used = payIndices(cost, units.map((u) => u.mask));
  if (!used) return null;
  const spent = new Set(used);
  const tapped = new Set(used.map((i) => units[i].source).filter((i) => i >= 0));
  return {
    board: state.board.map((p, i) => (tapped.has(i) ? { ...p, tapped: true } : p)),
    pool: units
      .filter((u, i) => !spent.has(i) && (u.source === -1 || tapped.has(u.source)))
      .map((u) => u.mask),
  };
}

/** Il costo si paga con quel che c'e' sul campo adesso? */
export function canPayNow(state: PlaytestState, cost: Cost): boolean {
  return pay(state, cost) !== null;
}

/** Questa carta della mano si lancia adesso? */
export function canCast(state: PlaytestState, card: PlayCard): boolean {
  return state.phase === 'gioco' && card.sim.castable && canPayNow(state, card.sim.cost);
}

/** Aggiunge al campo una carta appena lanciata, col mana che eventualmente fa. */
function resolveOnBoard(
  paid: Pick<PlaytestState, 'board' | 'pool'>,
  card: PlayCard,
): Pick<PlaytestState, 'board' | 'pool'> {
  if (!staysOnBoard(card)) return paid;
  return {
    // Una rampa non-creatura entra stappata e paga gia' in questo turno; una
    // creatura che fa mana no, e la differenza si vede tutta al turno due.
    board: [...paid.board, { card, tapped: false, sick: card.sim.dork }],
    pool: paid.pool,
  };
}

/** Lancia una carta dalla mano. */
export function castCard(state: PlaytestState, uid: number): PlaytestState {
  if (state.phase !== 'gioco') return state;
  const card = state.hand.find((c) => c.uid === uid);
  if (!card || !card.sim.castable) return state;
  const paid = pay(state, card.sim.cost);
  if (!paid) return state;
  const placed = resolveOnBoard(paid, card);
  return {
    ...state,
    ...placed,
    hand: state.hand.filter((c) => c.uid !== uid),
    resolved: staysOnBoard(card) ? state.resolved : [...state.resolved, card],
    log: [...state.log, { turn: state.turn, text: `Lancia ${card.name} (${card.sim.v}).` }],
  };
}

/** Lancia il comandante dalla zona di comando, tassa inclusa. */
export function castCommander(state: PlaytestState): PlaytestState {
  if (state.phase !== 'gioco' || commanderOnBoard(state)) return state;
  const cost = commanderCost(state);
  const paid = pay(state, cost);
  if (!paid) return state;
  const tax = 2 * state.commanderCasts;
  return {
    ...state,
    ...resolveOnBoard(paid, state.commander),
    commanderCasts: state.commanderCasts + 1,
    commanderTurn: state.commanderTurn ?? state.turn,
    log: [...state.log, {
      turn: state.turn,
      text: `Lancia ${state.commander.name}${tax ? ` (+${tax} di tassa)` : ''}.`,
    }],
  };
}

/**
 * Il comandante torna in zona di comando. Senza avversari non muore mai da
 * solo, ma rimandarcelo e' l'unico modo di vedere quanto pesa la tassa, che e'
 * la voce che decide se un mazzo regge davvero il suo comandante.
 */
export function returnCommander(state: PlaytestState): PlaytestState {
  if (!commanderOnBoard(state)) return state;
  return {
    ...state,
    board: state.board.filter((p) => p.card.uid !== state.commander.uid),
    log: [...state.log, { turn: state.turn, text: `${state.commander.name} torna in zona di comando.` }],
  };
}

/** La curva della sola mano, sulle stesse caselle 0..7+ di quella del mazzo. */
export function handCurve(state: PlaytestState): number[] {
  const curve = new Array(8).fill(0);
  for (const c of state.hand) {
    if (c.sim.land) continue;
    curve[Math.min(7, c.sim.v)]++;
  }
  return curve;
}

/** Le due cose che si guardano in una mano, prima di ogni altra. */
export function handShape(state: PlaytestState): { lands: number; spells: number } {
  const lands = state.hand.filter((c) => c.sim.land).length;
  return { lands, spells: state.hand.length - lands };
}
