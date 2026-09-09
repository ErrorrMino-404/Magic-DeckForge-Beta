import type { Card } from '../types';
import type { TagIndex } from './tagindex';

/**
 * I bracket di Commander, cioe' la scala con cui Wizards ha reso dicibile
 * "quanto tira" un mazzo prima di sedersi al tavolo.
 *
 * Quattro delle regole sono verificabili contando le carte -- Game Changer,
 * distruzione di massa delle terre, turni extra, ricerca carte -- e quelle le
 * applichiamo. La quinta, "niente combo infinite da due carte", non lo e': non
 * esiste nell'indice un campo che dica quali coppie chiudono un loop, e
 * dedurlo dal testo darebbe soprattutto falsi positivi. Non la controlliamo, e
 * lo diciamo apertamente in `COMBO_CAVEAT` invece di lasciar credere che un
 * mazzo marcato "bracket 2" sia stato verificato anche su quello.
 */
export type Bracket = 1 | 2 | 3 | 4 | 5;

export const BRACKETS: Bracket[] = [1, 2, 3, 4, 5];

export interface BracketRule {
  n: Bracket;
  name: string;
  /** Una riga per la scelta: che tavolo e', non che regole ha. */
  blurb: string;
  /** Quante carte della lista Game Changer, comandante incluso. */
  gameChangers: number;
  /** Quante carte che distruggono le terre di tutti. */
  massLandDenial: number;
  /** Quante carte che regalano un turno extra. */
  extraTurns: number;
  /** Quante carte che cercano nel mazzo. Non e' un divieto: e' densita'. */
  tutors: number;
}

/**
 * I numeri seguono le regole ufficiali dove sono numeri ("fino a 3 Game
 * Changer" nel bracket 3) e le traducono in numeri dove il testo dice
 * "poche"/"nessuna": la ricerca carte e i turni extra sono descritti a parole,
 * e un motore deve pur decidere una soglia. Quelle soglie stanno qui, in
 * chiaro, per poterle discutere senza rileggere il costruttore.
 */
export const BRACKET_RULES: Record<Bracket, BracketRule> = {
  1: {
    n: 1, name: 'Esibizione',
    blurb: 'Mazzi a tema, si gioca per la scena piu che per vincere.',
    gameChangers: 0, massLandDenial: 0, extraTurns: 0, tutors: 0,
  },
  2: {
    n: 2, name: 'Base',
    blurb: 'Il mazzo da precon migliorato: la partita dura e nessuno esplode al quarto turno.',
    gameChangers: 0, massLandDenial: 0, extraTurns: 1, tutors: 2,
  },
  3: {
    n: 3, name: 'Potenziato',
    blurb: 'Costruito con cura, qualche carta forte, ancora niente combo rapide.',
    gameChangers: 3, massLandDenial: 0, extraTurns: 2, tutors: 5,
  },
  4: {
    n: 4, name: 'Ottimizzato',
    blurb: 'Le carte migliori che possiedi, senza limiti di lista.',
    gameChangers: Infinity, massLandDenial: Infinity, extraTurns: Infinity, tutors: 8,
  },
  5: {
    n: 5, name: 'cEDH',
    blurb: 'Si vince prima possibile. Il motore fa quel che puo con la tua collezione.',
    gameChangers: Infinity, massLandDenial: Infinity, extraTurns: Infinity, tutors: 12,
  },
};

export const COMBO_CAVEAT =
  'le combo infinite da due carte non sono controllate: quel vincolo dei bracket bassi va verificato a mano';

/** Nella lista Game Changer di Wizards. Il flag arriva da Scryfall, non da noi. */
export const isGameChanger = (c: Card): boolean => c.g === 1;

/**
 * Distruzione di massa delle terre. Il tag di Scryfall Tagger e' la fonte
 * buona; la regex prende le poche carte che il tag non ha ancora, e non le
 * "distruggi una terra" mirate, che nei bracket bassi sono ammesse.
 */
export const isMassLandDenial = (tags: TagIndex, c: Card): boolean =>
  tags.has(c.o, 'mass-land-denial')
  || /destroy all (?:non(?:basic )?)?lands?\b/i.test(c.x)
  || /each player sacrifices? (?:a|all|two|three|[0-9]+) lands?/i.test(c.x);

/**
 * Turno extra. Il verbo va vincolato: "prevent extra turns" e "skip your next
 * turn" nominano il turno extra proprio per negarlo.
 */
export const isExtraTurn = (tags: TagIndex, c: Card): boolean =>
  tags.has(c.o, 'extra-turn') || /takes? an extra turn/i.test(c.x);

/** Cerca una carta nel mazzo: e' il ruolo `tutor` dei tag, riusato qui. */
export const isTutor = (tags: TagIndex, c: Card): boolean => tags.rolesOf(c.o).has('tutor');

export type BracketCategory = 'gameChangers' | 'massLandDenial' | 'extraTurns' | 'tutors';

export const CATEGORY_LABEL: Record<BracketCategory, string> = {
  gameChangers: 'Game Changer',
  massLandDenial: 'distruzione di massa delle terre',
  extraTurns: 'turni extra',
  tutors: 'ricerca carte',
};

/** In che categorie vincolate ricade una carta. Puo' ricadere in piu' di una. */
export function categoriesOf(tags: TagIndex, c: Card): BracketCategory[] {
  const out: BracketCategory[] = [];
  if (isGameChanger(c)) out.push('gameChangers');
  if (isMassLandDenial(tags, c)) out.push('massLandDenial');
  if (isExtraTurn(tags, c)) out.push('extraTurns');
  if (isTutor(tags, c)) out.push('tutors');
  return out;
}

export interface BracketCount {
  gameChangers: Card[];
  massLandDenial: Card[];
  extraTurns: Card[];
  tutors: Card[];
}

/** Conta le carte vincolate di una lista. Il comandante va incluso: conta anche lui. */
export function countRestricted(cards: Card[], tags: TagIndex): BracketCount {
  const out: BracketCount = { gameChangers: [], massLandDenial: [], extraTurns: [], tutors: [] };
  for (const c of cards) for (const cat of categoriesOf(tags, c)) out[cat].push(c);
  return out;
}

export interface BracketReport {
  /** Il bracket piu' basso che questa lista rispetta, per quel che si puo' contare. */
  bracket: Bracket;
  /** Il bracket richiesto a chi ha costruito, quando c'era una richiesta. */
  target?: Bracket;
  counts: BracketCount;
  /** Perche' non scende piu' in basso: una riga per vincolo superato. */
  reasons: string[];
  /** Vincoli del bracket richiesto che la lista non rispetta. */
  violations: string[];
}

const overCap = (count: number, cap: number) => count > cap;

/**
 * Il bracket di una lista gia' fatta.
 *
 * Si sale dal basso e ci si ferma al primo bracket che regge tutti i conteggi.
 * Il 4 e il 5 non hanno limiti di lista e si distinguono solo per come e'
 * costruito il mazzo, non per cosa contiene: una lista senza combo dichiarate
 * non puo' essere riconosciuta cEDH da un conteggio, quindi il massimo che
 * questa funzione restituisce e' 4.
 */
export function classifyBracket(
  cards: Card[],
  tags: TagIndex,
  target?: Bracket,
): BracketReport {
  const counts = countRestricted(cards, tags);
  const size = (cat: BracketCategory) => counts[cat].length;

  const fits = (b: Bracket) => {
    const rule = BRACKET_RULES[b];
    return !overCap(size('gameChangers'), rule.gameChangers)
      && !overCap(size('massLandDenial'), rule.massLandDenial)
      && !overCap(size('extraTurns'), rule.extraTurns)
      && !overCap(size('tutors'), rule.tutors);
  };

  const bracket = ([1, 2, 3] as Bracket[]).find(fits) ?? 4;

  const reasons: string[] = [];
  if (bracket > 1) {
    const below = BRACKET_RULES[(bracket - 1) as Bracket];
    for (const cat of Object.keys(CATEGORY_LABEL) as BracketCategory[]) {
      if (overCap(size(cat), below[cat])) {
        reasons.push(`${size(cat)} carte di ${CATEGORY_LABEL[cat]}: sopra il limite del bracket ${below.n}`);
      }
    }
  }

  const violations: string[] = [];
  if (target !== undefined) {
    const rule = BRACKET_RULES[target];
    for (const cat of Object.keys(CATEGORY_LABEL) as BracketCategory[]) {
      if (overCap(size(cat), rule[cat])) {
        violations.push(
          `bracket ${target}: ${size(cat)} carte di ${CATEGORY_LABEL[cat]} contro un massimo di ${rule[cat]}`,
        );
      }
    }
  }

  return { bracket, target, counts, reasons, violations };
}

export interface BracketFilter {
  /** Le carte che il bracket ammette, nell'ordine ricevuto. */
  kept: Card[];
  /** Le escluse, con la categoria che le ha fatte fuori. */
  dropped: { card: Card; category: BracketCategory }[];
}

/**
 * Il pool ridotto a quello che il bracket ammette.
 *
 * Filtrare il pool *prima* di costruire, invece di controllare il mazzo dopo,
 * e' quello che rende il vincolo davvero rispettato: la ricerca locale scambia
 * carte a ogni giro, e un controllo finale potrebbe solo bocciare il risultato
 * senza saperlo riparare. Se nel pool non c'e' nulla di proibito, non c'e'
 * scambio che possa introdurlo.
 *
 * Per i limiti a quota -- tre Game Changer, non zero -- si tengono le migliori
 * secondo `rank` e si scartano le altre: il mazzo avra' i tre Game Changer che
 * gli servono davvero, non i primi tre incontrati.
 *
 * `reserved` sono le carte che occupano gia' una quota senza stare nel pool:
 * il comandante, che nei conteggi ufficiali conta come tutte le altre.
 */
export function filterForBracket(
  pool: Card[],
  tags: TagIndex,
  bracket: Bracket,
  rank: (c: Card) => number,
  reserved: Card[] = [],
): BracketFilter {
  const rule = BRACKET_RULES[bracket];
  const budget: Record<BracketCategory, number> = {
    gameChangers: rule.gameChangers,
    massLandDenial: rule.massLandDenial,
    extraTurns: rule.extraTurns,
    tutors: rule.tutors,
  };
  for (const c of reserved) for (const cat of categoriesOf(tags, c)) budget[cat]--;

  // Le quote si assegnano alle carte migliori: senza quest'ordine il pool
  // deciderebbe per posizione, cioe' per come e' stata scansionata la collezione.
  const byRank = pool.map((card, i) => ({ card, i })).sort((a, b) =>
    rank(b.card) - rank(a.card) || a.i - b.i);

  const dropped: BracketFilter['dropped'] = [];
  const out = new Set<Card>();
  for (const { card } of byRank) {
    const cats = categoriesOf(tags, card);
    const over = cats.find((cat) => budget[cat] <= 0);
    if (over) {
      dropped.push({ card, category: over });
      continue;
    }
    for (const cat of cats) budget[cat]--;
    out.add(card);
  }

  return { kept: pool.filter((c) => out.has(c)), dropped };
}
