import type { Card } from '../types';
import { COLORS, COLOR_BIT } from '../types';
import { isLandCard } from './commander';
import { ROLES, type Role, type TagIndex } from './tagindex';
import type { BuiltDeck } from './build';

/**
 * Goldfish: si gioca il mazzo da soli, senza avversario, e si conta cosa
 * succede. Serve a rispondere alla domanda che il punteggio non tocca -- "questo
 * mazzo parte?" -- con dei numeri invece che con un'impressione.
 *
 * Non e' un motore di regole e non prova a esserlo: nessuna interazione, nessun
 * bersaglio, nessun effetto letto dal testo. Si simula il mana e la mano, cioe'
 * le due cose che l'indice sa davvero, e si dichiara il resto in `caveats`.
 * Il modo in cui un mazzo costruito da una collezione fallisce e' quasi sempre
 * uno di questi due, non una sequenza di gioco sbagliata.
 */

export interface GoldfishOpts {
  /** Partite simulate. Duemila bastano: l'errore sulle percentuali e' ~1%. */
  games?: number;
  /** Turni giocati per partita. Sei coprono la partenza, che e' cio' che conta. */
  turns?: number;
  seed?: number;
  /** In Commander chi parte non pesca al primo turno. */
  onThePlay?: boolean;
}

export interface RoleTiming {
  role: Role;
  /** Quante copie ne voleva il motore: viene da `BuiltDeck.roles`. */
  target: number;
  /** Turno mediano in cui la prima copia entra in gioco, se ci arriva. */
  median: number | null;
  /** Percentuale di partite in cui non ne esce nessuna entro i turni simulati. */
  never: number;
}

export interface GoldfishReport {
  games: number;
  turns: number;
  onThePlay: boolean;
  /** Percentuale di partite iniziate sotto le sette carte. */
  mulliganRate: number;
  /** Carte tenute in media dopo i mulligan. */
  avgOpening: number;
  /** Per turno: percentuale di partite in cui la posa di terra e' avvenuta. */
  landDrop: number[];
  /** Per turno: mana disponibile medio. */
  manaByTurn: number[];
  /** Per turno: mana value medio davvero speso in magie. */
  castByTurn: number[];
  /** Istogramma della curva del mazzo (0..7+), copiato per il confronto. */
  curve: number[];
  /** Per turno: percentuale di turni senza nemmeno una magia lanciata. */
  idleByTurn: number[];
  /** Dei turni fermi: quota in cui in mano c'era qualcosa di quasi giocabile e
   *  a mancare era il mana -- di solito il colore. E' un difetto della base di
   *  terre. */
  stuckOnMana: number;
  /** Dei turni fermi: quota in cui il mana c'era ma in mano non c'era niente
   *  alla sua portata. E' un difetto della curva o delle carte scelte. */
  stuckOnCards: number;
  commander: { median: number | null; byTurn: number[]; never: number };
  roles: RoleTiming[];
  /** Carte medie rimaste in mano a fine simulazione mai lanciabili. */
  deadCards: number;
  caveats: string[];
}

/** Costo scomposto: pip colorati come maschere, piu il generico. */
export interface Cost { generic: number; pips: number[] }

interface SimCard {
  o: string;
  v: number;
  cost: Cost;
  /** Senza un costo di mana stampato non si lancia dalla mano: nell'indice sono
   *  novantatre carte (sospese, evocate da altre carte, meta' di carte divise). */
  castable: boolean;
  land: boolean;
  /** Entra TAPpata: non produce nel turno in cui arriva. */
  tapped: boolean;
  /** Maschera dei colori prodotti. Zero = produce solo incolore. */
  produces: number;
  /** Quanto mana produce per attivazione. Sol Ring vale due. */
  amount: number;
  /** Produce mana ed e' un permanente: rampa che resta in gioco. */
  source: boolean;
  /** Creatura che produce mana: il mana arriva dal turno dopo. */
  dork: boolean;
  roles: Set<Role>;
}

/**
 * Quanto mana in piu' si considera "a portata" per dire che un turno fermo e'
 * colpa delle terre e non della curva. Due fonti: un turno o due di attesa.
 */
const REACH = 2;

const CAVEATS = [
  'Nessun avversario: niente rimozioni, contromagie o pressione sulla vita.',
  'Le magie si lanciano ma non fanno effetto: niente pescata extra, niente rampa che cerca terre.',
  'Il mana incolore richiesto ({C}) e le magie con {X} sono contati come generico.',
  'Le terre che entrano TAPpate a condizione sono contate come non tappate.',
];

/** X vale zero: non si conosce quanto mana ci sara' da versarci. */
export function parseCost(mana: string): Cost {
  let generic = 0;
  const pips: number[] = [];
  // Avventure e carte divise portano due costi separati da "//": si lancia una
  // faccia sola, e il mana value dell'indice e' quello davanti.
  for (const sym of (mana.split(' // ')[0].match(/\{[^}]+\}/g) || [])) {
    const body = sym.slice(1, -1);
    if (/^\d+$/.test(body)) { generic += Number(body); continue; }
    if (/^[XYZ]$/.test(body)) continue;
    if (body === 'C' || body === 'S') { generic += 1; continue; }
    // Ibrido monocolore ({2/W}): contato come generico, cioe' al prezzo pieno.
    // Sovrastimare il costo non fa mai dire "lanciabile" a una carta che non lo e'.
    const monoHybrid = /^(\d+)\/[WUBRG]$/.exec(body);
    if (monoHybrid) { generic += Number(monoHybrid[1]); continue; }
    let mask = 0;
    for (const col of COLORS) if (body.includes(col)) mask |= COLOR_BIT[col];
    if (mask) pips.push(mask); else generic += 1;
  }
  return { generic, pips };
}

/**
 * Il mana prodotto per attivazione, letto dal testo. Serve solo a non trattare
 * Sol Ring e Mana Vault come una terra qualsiasi: sono la differenza fra un
 * quattro al turno tre e un quattro al turno quattro.
 */
export function manaAmount(card: Card): number {
  let best = 1;
  for (const m of card.x.matchAll(/[Aa]dd ((?:\{[^}]+\})+)/g)) {
    const n = (m[1].match(/\{[^}]+\}/g) || []).length;
    if (n > best) best = n;
  }
  return best;
}

/**
 * Entra TAPpata. Le condizionali ("unless you control...") sono contate come non
 * tappate: la condizione si soddisfa quasi sempre proprio nei turni in cui pesa.
 */
export function entersTapped(card: Card): boolean {
  return card.x.split('\n').some((line) =>
    /enters (?:the battlefield )?tapped/i.test(line) && !/unless/i.test(line));
}

function toSim(card: Card, tags: TagIndex): SimCard {
  const land = isLandCard(card);
  const produces = card.p ?? (land ? card.i : 0);
  const makesMana = land || (card.p !== undefined && card.p !== 0) || /[Aa]dd \{/.test(card.x);
  return {
    o: card.o,
    v: card.v,
    cost: parseCost(card.m),
    castable: !land && card.m !== '',
    land,
    tapped: land && entersTapped(card),
    produces,
    amount: manaAmount(card),
    source: makesMana && /Creature|Artifact|Enchantment|Land/.test(card.t),
    dork: !land && makesMana && /Creature/.test(card.t),
    roles: tags.rolesOf(card.o),
  };
}

/** Terra base sintetica: l'indice non la porta come carta del mazzo salvato. */
function basicSim(color: string): SimCard {
  return {
    o: `basic:${color}`,
    v: 0,
    cost: { generic: 0, pips: [] },
    castable: false,
    land: true,
    tapped: false,
    produces: COLOR_BIT[color] ?? 0,
    amount: 1,
    source: true,
    dork: false,
    roles: new Set(),
  };
}

/**
 * Paga il costo e restituisce le fonti che restano, oppure null se non si puo'.
 *
 * I pip colorati si assegnano con un accoppiamento bipartito, non con un greedy:
 * un greedy sbaglia quando una fonte sola serve a due pip diversi (una terra WU
 * accanto a una pianura, contro un costo {W}{U}), e quel caso e' esattamente il
 * difetto che il simulatore deve saper vedere.
 *
 * Il generico si paga poi con le fonti meno versatili rimaste: spendere la terra
 * bicolore per il generico e tenersi la base e' il modo di giocare male, e
 * falserebbe in peggio i turni successivi.
 */
export function payWith(cost: Cost, sources: number[]): number[] | null {
  const n = sources.length;
  if (n < cost.generic + cost.pips.length) return null;
  const owner: number[] = new Array(n).fill(-1);
  const assign = (pip: number, seen: boolean[]): boolean => {
    for (let i = 0; i < n; i++) {
      if (seen[i] || !(sources[i] & cost.pips[pip])) continue;
      seen[i] = true;
      if (owner[i] === -1 || assign(owner[i], seen)) { owner[i] = pip; return true; }
    }
    return false;
  };
  for (let p = 0; p < cost.pips.length; p++) {
    if (!assign(p, new Array(n).fill(false))) return null;
  }

  const free = sources.map((mask, i) => ({ mask, i })).filter(({ i }) => owner[i] === -1);
  if (free.length < cost.generic) return null;
  const bits = (m: number) => COLORS.reduce((n2, col) => n2 + (m & COLOR_BIT[col] ? 1 : 0), 0);
  free.sort((a, b) => bits(a.mask) - bits(b.mask));
  return free.slice(cost.generic).map(({ mask }) => mask);
}

/** Il costo si paga con queste fonti? */
export function canPay(cost: Cost, sources: number[]): boolean {
  return payWith(cost, sources) !== null;
}

/** PRNG con seme: due esecuzioni sullo stesso mazzo devono dare lo stesso referto. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rnd: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Una mano si tiene con due-cinque terre. Sotto non parti, sopra non fai nulla. */
const keepable = (hand: SimCard[]): boolean => {
  const lands = hand.filter((c) => c.land).length;
  return lands >= 2 && lands <= 5;
};

export function goldfish(
  deck: BuiltDeck,
  tags: TagIndex,
  opts: GoldfishOpts = {},
): GoldfishReport {
  const games = opts.games ?? 2000;
  const turns = opts.turns ?? 6;
  const onThePlay = opts.onThePlay ?? true;
  const rnd = mulberry32(opts.seed ?? 20260910);

  const library: SimCard[] = [
    ...deck.spells.map((c) => toSim(c, tags)),
    ...deck.lands.map((c) => toSim(c, tags)),
  ];
  for (const b of deck.basics) {
    for (let i = 0; i < b.count; i++) library.push(basicSim(b.color));
  }
  const commander = toSim(deck.commander, tags);

  // Accumulatori. Gli indici per turno sono 1-based: la posizione 0 resta vuota.
  const zero = () => new Array(turns + 1).fill(0);
  const landDrop = zero(), manaSum = zero(), castSum = zero(), idle = zero();
  const cmdByTurn = zero();
  let mulliganed = 0, openingSum = 0, cmdNever = 0, deadSum = 0;
  let manaStuck = 0, cardStuck = 0, stuckTurns = 0;
  const cmdTurns: number[] = [];
  const roleTurns: Record<Role, number[]> = Object.fromEntries(
    ROLES.map((r) => [r, [] as number[]]),
  ) as Record<Role, number[]>;
  const roleNever: Record<Role, number> = Object.fromEntries(
    ROLES.map((r) => [r, 0]),
  ) as Record<Role, number>;

  for (let g = 0; g < games; g++) {
    // --- mulligan alla londinese, al massimo due: sotto le cinque non si scende.
    let deckOrder = shuffle(library, rnd);
    let hand = deckOrder.slice(0, 7);
    let keep = 7;
    for (let m = 0; m < 2 && !keepable(hand); m++) {
      deckOrder = shuffle(library, rnd);
      hand = deckOrder.slice(0, 7);
      keep = 6 - m;
    }
    if (keep < 7) {
      // Alla londinese si pesca sempre sette e si rimettono sotto le peggiori:
      // qui si scartano le terre in eccesso, o le carte piu care se ne mancano.
      const lands = hand.filter((c) => c.land).length;
      const drop = hand
        .slice()
        .sort((a, b) => (lands > 3 ? Number(b.land) - Number(a.land) : b.v - a.v))
        .slice(0, 7 - keep);
      hand = hand.filter((c) => !drop.includes(c));
      mulliganed++;
    }
    openingSum += hand.length;
    let drawn = 7;

    const battlefield: SimCard[] = [];
    /** Permanenti arrivati in questo turno: una terra tappata e una creatura
     *  che produce mana non danno nulla subito. Un artefatto invece si', ed e'
     *  la ragione per cui Sol Ring cambia la partita. */
    const notReady = new Set<SimCard>();
    let cmdCast: number | null = null;
    const roleSeen = new Set<Role>();

    for (let turn = 1; turn <= turns; turn++) {
      if (!(turn === 1 && onThePlay) && drawn < deckOrder.length) {
        hand.push(deckOrder[drawn++]);
      }
      notReady.clear();

      const ready = battlefield.filter((p) => p.source).length;

      // --- posa di terra. Se in mano c'e' qualcosa che si lancia con una fonte
      // in piu', serve una terra che entri stappata; altrimenti tanto vale
      // togliersi di mezzo una tappata adesso, che a nulla serve dopo.
      const landsInHand = hand.filter((c) => c.land);
      if (landsInHand.length) {
        const untapped = landsInHand.filter((c) => !c.tapped);
        const pick = untapped.length && hand.some((c) => !c.land && c.v <= ready + 1)
          ? untapped[0]
          : (landsInHand.find((c) => c.tapped) ?? landsInHand[0]);
        hand.splice(hand.indexOf(pick), 1);
        battlefield.push(pick);
        landDrop[turn]++;
        if (pick.tapped) notReady.add(pick);
      }

      // --- mana disponibile: ogni fonte in gioco, purche' non appena arrivata.
      let sources: number[] = [];
      for (const p of battlefield) {
        if (!p.source || notReady.has(p)) continue;
        for (let i = 0; i < p.amount; i++) sources.push(p.produces);
      }
      manaSum[turn] += sources.length;

      // --- si lancia. Prima il comandante appena si puo' (e' il motore del
      // mazzo), poi la rampa nei primi turni, poi la magia piu cara che passa.
      let spent = 0;
      for (;;) {
        const spend = (c: SimCard, rest: number[]) => {
          sources = rest;
          // Una rampa non-creatura entra stappata e paga gia' in questo turno.
          if (c.source && !c.dork) for (let i = 0; i < c.amount; i++) sources.push(c.produces);
          spent += c.v;
          battlefield.push(c);
          if (c.dork) notReady.add(c);
          for (const r of c.roles) if (!roleSeen.has(r)) { roleSeen.add(r); roleTurns[r].push(turn); }
        };

        const cmdRest = cmdCast === null ? payWith(commander.cost, sources) : null;
        if (cmdRest) {
          spend(commander, cmdRest);
          cmdCast = turn;
          cmdByTurn[turn]++;
          continue;
        }
        const castable = hand
          .map((c) => ({ c, rest: c.castable ? payWith(c.cost, sources) : null }))
          .filter((x): x is { c: SimCard; rest: number[] } => x.rest !== null);
        if (!castable.length) break;
        castable.sort((a, b) =>
          (turn <= 3 ? Number(b.c.roles.has('ramp')) - Number(a.c.roles.has('ramp')) : 0)
          || b.c.v - a.c.v);
        const { c: chosen, rest } = castable[0];
        hand.splice(hand.indexOf(chosen), 1);
        spend(chosen, rest);
      }
      castSum[turn] += spent;

      // --- turno fermo: la distinzione utile e' *perche'*. Se in mano c'e' una
      // magia che con un paio di fonti in piu' si lancerebbe, il difetto e' la
      // base di terre -- quasi sempre il colore. Se invece tutto quel che resta
      // costa molto piu' del mana disponibile, il difetto e' la curva: quelle
      // carte non sarebbero uscite comunque. Contare "una carta qualsiasi in
      // mano" invece che "una carta alla portata" darebbe screw quasi sempre,
      // che e' come non misurare niente.
      if (spent === 0) {
        idle[turn]++;
        stuckTurns++;
        const spells = hand.filter((c) => c.castable);
        if (spells.some((c) => c.v <= sources.length + REACH)) manaStuck++;
        else cardStuck++;
      }
    }

    if (cmdCast === null) cmdNever++; else cmdTurns.push(cmdCast);
    for (const r of ROLES) if (!roleSeen.has(r)) roleNever[r]++;
    deadSum += hand.filter((c) => c.castable).length;
  }

  const pct = (n: number) => Math.round((n / games) * 1000) / 10;
  const avg = (n: number) => Math.round((n / games) * 100) / 100;
  const targets = deck.roles;

  return {
    games,
    turns,
    onThePlay,
    mulliganRate: pct(mulliganed),
    avgOpening: avg(openingSum),
    landDrop: landDrop.map(pct),
    manaByTurn: manaSum.map(avg),
    castByTurn: castSum.map(avg),
    curve: deck.curve.slice(),
    idleByTurn: idle.map(pct),
    stuckOnMana: stuckTurns ? Math.round((manaStuck / stuckTurns) * 1000) / 10 : 0,
    stuckOnCards: stuckTurns ? Math.round((cardStuck / stuckTurns) * 1000) / 10 : 0,
    commander: { median: median(cmdTurns), byTurn: cmdByTurn.map(pct), never: pct(cmdNever) },
    roles: ROLES.map((r) => ({
      role: r,
      target: targets[r]?.target ?? 0,
      median: median(roleTurns[r]),
      never: pct(roleNever[r]),
    })),
    deadCards: avg(deadSum),
    caveats: CAVEATS.slice(),
  };
}
