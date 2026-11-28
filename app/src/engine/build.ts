import type { Card } from '../types';
import { COLOR_BIT, COLORS } from '../types';
import {
  basicColor, commanderInventory, inventoryOf, isBasicLand, isLandCard, isOwnedCommander,
  MAX_LANDS, MAX_SPELLS, MIN_SPELLS, poolFor,
  type CommanderInventory, type InventoryOpts, type OwnedCard,
} from './commander';
import {
  BRACKET_RULES, COMBO_CAVEAT, CATEGORY_LABEL, classifyBracket, filterForBracket,
  type Bracket, type BracketReport,
} from './bracket';
import { cardScore, quality, synergy, synergyCtx } from './score';
import { ROLES, type Role, type TagIndex } from './tagindex';
import { THEMES } from './cube';
import { commanderThemeEvidence, commanderThemeNotes, countThemeSignals, themeSupportBonus, type ThemeSignal } from './theme';

export const DECK_SIZE = 100;          // comandante incluso

/** Quote di ruolo di un mazzo Commander sano. Non sono vincoli: sono obiettivi. */
export const ROLE_TARGET: Record<Role, number> = {
  ramp: 10, draw: 10, removal: 8, sweeper: 2,
  protection: 3, tutor: 2, recursion: 2, counter: 2,
};

/**
 * Le quote di ruolo del bracket richiesto. Cambia solo la ricerca carte: nei
 * bracket bassi il tetto sta sotto la quota normale, e puntare a 2 tutor quando
 * il pool ne ammette 0 significherebbe sprecare ogni giro di selezione a
 * cercare carte che il filtro ha gia' tolto.
 */
/**
 * La quota di contromagie vale solo per chi puo' giocarle. Chiederne due a un
 * mazzo senza blu significa dichiarare scoperto un ruolo che quel mazzo non
 * potra' mai coprire: nella scheda comparirebbe per sempre "counter 0/2", e la
 * penalita' dell'obiettivo diventerebbe una costante che sposta i punteggi fra
 * mazzi di colori diversi senza dire niente su nessuno dei due.
 *
 * Il blu non e' l'unico colore con contromagie -- il nero ne ha qualcuna -- ma
 * e' l'unico in cui contarci e' un piano, non un incidente.
 */
export function roleTargetFor(bracket?: Bracket, commander?: Card): Record<Role, number> {
  const counter = commander && !(commander.i & COLOR_BIT.U) ? 0 : ROLE_TARGET.counter;
  const tutor = bracket === undefined
    ? ROLE_TARGET.tutor
    : Math.min(ROLE_TARGET.tutor, BRACKET_RULES[bracket].tutors);
  return { ...ROLE_TARGET, counter, tutor };
}

/**
 * Quante volte la quota di un ruolo si puo' superare senza pagare penalita'.
 * Sopra questa soglia ogni carta in piu' costa come una mancante: gli slot
 * sono cento, e la ventesima carta che pesca li sta togliendo a qualcos'altro.
 */
const ROLE_SURPLUS_SLACK = 1.5;

/**
 * Curva di mana obiettivo per le carte non-terra, in frazioni.
 * Indice = mana value, l'ultimo raccoglie 7 e oltre.
 */
const TARGET_CURVE = [0.03, 0.08, 0.19, 0.20, 0.17, 0.12, 0.09, 0.12];

const curveBucket = (mv: number) => Math.min(7, Math.max(0, Math.round(mv)));

export interface BuiltDeck {
  commander: Card;
  themeId?: string;
  spells: Card[];
  lands: Card[];
  basics: { name: string; color: string; count: number }[];
  roles: Record<Role, { got: number; target: number }>;
  /** Bracket della lista come e' uscita, e quello richiesto se c'era. */
  bracket: BracketReport;
  curve: number[];
  avgMv: number;
  sources: Record<string, { have: number; want: number }>;
  score: number;
  poolSize: number;
  notes: string[];
}

/** Pip colorati nel costo. Gli ibridi contano per entrambi i colori. */
function pips(c: Card): Record<string, number> {
  const out: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const sym of c.m.match(/\{[^}]+\}/g) || []) {
    for (const col of COLORS) if (sym.includes(col)) out[col]++;
  }
  return out;
}

/** Quante terre servono, dedotto dalla curva: mazzi cari ne vogliono di piu. */
function landTarget(avgMv: number): number {
  return Math.round(Math.max(33, Math.min(39, 30 + avgMv * 1.9)));
}

/** Keep the curve preference inside the legal 60--66 spell / 33--39 land range. */
function spellTarget(avgMv: number, inventory: CommanderInventory): number {
  const curveTarget = DECK_SIZE - 1 - landTarget(avgMv);
  const neededForAvailableLands = 99 - Math.min(39, inventory.landCapacity);
  return Math.min(MAX_SPELLS, Math.max(MIN_SPELLS, curveTarget, neededForAvailableLands));
}

/**
 * Obiettivo del mazzo: somma dei punteggi carta, meno le penalita per curva
 * storta e ruoli scoperti. E questa funzione che la ricerca locale massimizza.
 */
function objective(
  spells: Card[],
  scores: Map<string, number>,
  roleOf: Map<string, Set<Role>>,
  roleTarget: Record<Role, number> = ROLE_TARGET,
  theme?: { signalOf: (card: Card) => ThemeSignal | undefined; fixed: ReturnType<typeof countThemeSignals> },
): number {
  let sum = 0;
  for (const c of spells) sum += scores.get(c.o)!;
  if (theme) {
    const { pairs } = countThemeSignals(spells, theme.signalOf, theme.fixed);
    // The objective rewards complementary cards and leaves slots for interaction.
    sum += 5.2 * Math.log1p(Math.sqrt(pairs) / 8);
  }

  const hist = new Array(8).fill(0);
  for (const c of spells) hist[curveBucket(c.v)]++;
  let curvePenalty = 0;
  for (let i = 0; i < 8; i++) {
    curvePenalty += Math.abs(hist[i] / (spells.length || 1) - TARGET_CURVE[i]);
  }

  const got: Record<string, number> = {};
  for (const c of spells) for (const r of roleOf.get(c.o) || []) got[r] = (got[r] || 0) + 1;
  let rolePenalty = 0;
  for (const r of ROLES) {
    const want = roleTarget[r];
    if (!want) continue;
    const have = got[r] || 0;
    rolePenalty += Math.max(0, want - have) / want;
    // E anche il troppo pesa, oltre una soglia larga.
    //
    // Senza questo termine la penalita' guardava solo i ruoli scoperti: una
    // volta raggiunta la quota, riempirla ancora non costava niente, e una
    // carta che prende un bonus di sinergia vinceva ogni scambio della ricerca
    // locale finche' ce n'erano. Su Principe Imrahil il Bello il mazzo usciva
    // con 24 carte di pescata su una quota di 10, e gli slot mangiati erano
    // quelli di rimozione e di creature. La soglia e' larga di proposito: un
    // comandante che vive di pescata deve poterne avere piu' del minimo, non
    // il doppio e mezzo.
    rolePenalty += Math.max(0, have - want * ROLE_SURPLUS_SLACK) / want;
  }

  // I moltiplicatori mettono le tre voci sulla stessa scala: la somma dei
  // punteggi sta sull ordine di 60 x 0.5 = 30.
  return sum - curvePenalty * 12 - rolePenalty * 3;
}

export interface BuildOpts extends InventoryOpts {
  themeId?: string;
  /** Iterazioni massime di ricerca locale. Ognuna vale una sostituzione. */
  maxSwaps?: number;
  /**
   * oracle_id da tenere nel mazzo qualunque cosa dica il punteggio: e' cosi'
   * che il nucleo scelto dall'assistente AI sopravvive alla ricerca locale,
   * che altrimenti sostituirebbe le sue carte con quelle di punteggio piu'
   * alto e cancellerebbe le sinergie per cui erano state scelte.
   *
   * Non e' una scorciatoia per aggirare i controlli: gli id che non sono nel
   * pool -- non posseduti, fuori identita' di colore, terre -- vengono
   * ignorati, e il resto del mazzo si costruisce con le solite regole.
   */
  pinned?: string[];
  /**
   * Il bracket a cui il mazzo deve stare. Non e' un filtro cosmetico: riduce il
   * pool prima della selezione, quindi le carte fuori bracket non entrano nemmeno
   * per caso durante la ricerca locale. Senza, si costruisce come sempre e il
   * bracket risultante viene solo dichiarato.
   */
  bracket?: Bracket;
}

/** Nomi canonici delle terre base, per quando si assumono illimitate. */
const BASIC_FOR: Record<string, string> = {
  W: 'Plains', U: 'Island', B: 'Swamp', R: 'Mountain', G: 'Forest', C: 'Wastes',
};

export function buildCommanderDeck(
  owned: OwnedCard[],
  commander: Card,
  tags: TagIndex,
  opts: BuildOpts = {},
): BuiltDeck {
  if (!isOwnedCommander(inventoryOf(owned), commander)) {
    throw new Error('Il comandante deve essere posseduto e legale in Commander.');
  }
  const maxSwaps = opts.maxSwaps ?? 60;
  const ctx = synergyCtx(tags, commander);
  const inventory = commanderInventory(owned, commander, opts);
  const roleTarget = roleTargetFor(opts.bracket, commander);
  const theme = THEMES.find(candidate => candidate.id === opts.themeId);
  const candidates = theme ? [commander, ...inventory.pool] : [];
  const signals = theme && new Map(candidates.map(c => [c.o, commanderThemeEvidence(c, theme)]));
  const signalOf = (c: Card) => signals?.get(c.o);
  const pinnedIds = new Set(opts.pinned ?? []);
  const baseRank = (c: Card) => cardScore(ctx, c);
  const preliminary = theme && opts.bracket !== undefined ? themeSupportBonus(candidates, signalOf) : undefined;
  const bracketRank = preliminary ? (c: Card) => baseRank(c) + preliminary(c) + Number(pinnedIds.has(c.o)) * 2 : baseRank;

  // Il bracket taglia qui, prima di ogni scelta: da questo punto in poi il
  // costruttore non sa nemmeno che esistevano le carte escluse. Le terre
  // passano dallo stesso filtro -- fra i Game Changer ce ne sono diverse.
  const restricted = opts.bracket === undefined
    ? { kept: inventory.pool, dropped: [] as ReturnType<typeof filterForBracket>['dropped'] }
    : filterForBracket(inventory.pool, tags, opts.bracket, bracketRank, [commander]);
  const pool = restricted.kept;
  const legalCandidates = theme && [commander, ...pool];
  const support = legalCandidates && themeSupportBonus(legalCandidates, signalOf);
  const scores = new Map(pool.map(c => [c.o, baseRank(c) + (support?.(c) ?? 0)]));

  const roleOf = new Map<string, Set<Role>>();
  for (const c of pool) roleOf.set(c.o, tags.rolesOf(c.o));

  // Le terre fissate passano davanti: le magie si bloccano nella selezione piu'
  // sotto, ma le terre si tagliano per qualita' e una terra fissata in fondo
  // alla classifica sparirebbe senza che nessuno lo dica.
  const landRank = (c: Card) => quality(c) + (support?.(c) ?? 0);
  const poolLands = pool.filter(isLandCard).sort((a, b) =>
    Number(pinnedIds.has(b.o)) - Number(pinnedIds.has(a.o)) || landRank(b) - landRank(a));
  const poolSpells = pool.filter((c) => !isLandCard(c));

  // La capacita' di terre va riletta dopo il filtro: le terre escluse dal
  // bracket non sono piu' disponibili, e dedurre le magie da una capacita'
  // gonfiata lascerebbe il mazzo sotto le 100 carte.
  const stock: CommanderInventory = {
    ...inventory,
    lands: poolLands,
    landCount: poolLands.length,
    landCapacity: inventory.landCapacity - (inventory.lands.length - poolLands.length),
  };

  // --- selezione delle magie -------------------------------------------------
  // Prima i ruoli, poi il resto a punteggio. Al contrario il mazzo si
  // riempirebbe di bombe scoordinate senza rimozioni ne ramp.
  const byScore = [...poolSpells].sort((a, b) => scores.get(b.o)! - scores.get(a.o)!);
  const chosen: Card[] = [];
  const taken = new Set<string>();

  // Le carte fissate vanno per prime e restano nelle posizioni 0..pinned-1 per
  // tutto il resto della funzione: la ricerca locale sostituisce sul posto e le
  // riduzioni tagliano dalla coda, quindi basta non toccare quelle posizioni.
  // Il tetto e' MIN_SPELLS: sopra, il taglio a fine costruzione ne mangerebbe
  // una parte proprio mentre l'utente crede di averle bloccate.
  const spellById = new Map(poolSpells.map((c) => [c.o, c]));
  for (const id of opts.pinned ?? []) {
    if (chosen.length >= MIN_SPELLS) break;
    const card = spellById.get(id);
    if (!card || taken.has(card.o)) continue;
    chosen.push(card);
    taken.add(card.o);
  }
  const pinnedCount = chosen.length;

  const roleCount: Record<string, number> = {};
  for (const c of chosen) {
    for (const r of roleOf.get(c.o) || []) roleCount[r] = (roleCount[r] || 0) + 1;
  }
  for (const r of ROLES) {
    const want = roleTarget[r];
    if (!want) continue;
    for (const c of byScore) {
      if ((roleCount[r] || 0) >= want) break;
      if (taken.has(c.o) || !roleOf.get(c.o)?.has(r)) continue;
      chosen.push(c);
      taken.add(c.o);
      for (const rr of roleOf.get(c.o) || []) roleCount[rr] = (roleCount[rr] || 0) + 1;
    }
  }

  // Quante magie ci stanno dipende dalle terre, che dipendono dalla curva.
  // Una stima basta: dopo la ricerca locale la curva non cambia molto.
  const provisional = chosen.length
    ? chosen.reduce((a, c) => a + c.v, 0) / chosen.length
    : 3;
  let spellSlots = spellTarget(provisional, stock);

  // Il riempimento a punteggio in due passate.
  //
  // La prima salta le carte che sfonderebbero un ruolo gia' servito: e' qui
  // che nasceva il mazzo con 35 carte di pescata su una quota di 10, perche'
  // il punteggio da solo pesca sempre dalla stessa parte del pool e la ricerca
  // locale non riusciva piu' a smontare quello che questa passata aveva fatto.
  // La seconda passata riempie senza vincoli: cento carte vanno trovate, e un
  // ruolo gonfiato e' comunque meglio di un mazzo incompleto.
  const overCap = (c: Card) => {
    for (const r of roleOf.get(c.o) || []) {
      const want = roleTarget[r];
      if (want && (roleCount[r] || 0) >= want * ROLE_SURPLUS_SLACK) return true;
    }
    return false;
  };
  const addChosen = (c: Card) => {
    chosen.push(c);
    taken.add(c.o);
    for (const r of roleOf.get(c.o) || []) roleCount[r] = (roleCount[r] || 0) + 1;
  };
  for (const c of byScore) {
    if (chosen.length >= spellSlots) break;
    if (taken.has(c.o) || overCap(c)) continue;
    addChosen(c);
  }
  for (const c of byScore) {
    if (chosen.length >= spellSlots) break;
    if (taken.has(c.o)) continue;
    addChosen(c);
  }

  // --- ricerca locale --------------------------------------------------------
  // Salita a passi discreti: ogni giro applica la sostituzione che migliora di
  // piu l obiettivo. Scegliere 63 carte fra centinaia non e risolvibile in modo
  // esatto, ma qui converge in pochi passi.
  const bench = byScore.filter((c) => !taken.has(c.o)).slice(0, 80);
  const themeCoverage = (lands: Card[]) => countThemeSignals([commander, ...lands], signalOf);
  const themeContext = theme ? { signalOf, fixed: themeCoverage(poolLands.slice(0, DECK_SIZE - 1 - chosen.length)) } : undefined;
  const evaluate = () => objective(chosen, scores, roleOf, roleTarget, themeContext);
  let best = evaluate();

  for (let iter = 0; iter < maxSwaps && bench.length; iter++) {
    let bestGain = 0;
    let outIdx = -1;
    let inIdx = -1;

    // I peggiori in mazzo sono i candidati piu promettenti all uscita.
    const order = chosen
      .map((c, i) => ({ i, s: scores.get(c.o)! }))
      .filter(({ i }) => i >= pinnedCount)
      .sort((a, b) => a.s - b.s)
      .slice(0, 20);

    for (const { i } of order) {
      const removed = chosen[i];
      for (let j = 0; j < bench.length; j++) {
        chosen[i] = bench[j];
        const v = evaluate();
        if (v - best > bestGain) {
          bestGain = v - best;
          outIdx = i;
          inIdx = j;
        }
      }
      chosen[i] = removed;
    }

    if (outIdx < 0) break;
    const swappedOut = chosen[outIdx];
    chosen[outIdx] = bench[inIdx];
    bench[inIdx] = swappedOut;
    best += bestGain;
  }

  // --- base di terre ---------------------------------------------------------
  // The first role-heavy draft can overestimate the curve. Reconcile the
  // target a few times, always drawing only from actual owned spells.
  for (let pass = 0; pass < 3; pass++) {
    const currentAvg = chosen.length ? chosen.reduce((a, c) => a + c.v, 0) / chosen.length : 3;
    const target = spellTarget(currentAvg, stock);
    if (themeContext && chosen.length > target) {
      while (chosen.length > target) {
        let bestIndex = chosen.length - 1;
        let bestReducedScore = -Infinity;
        for (let i = pinnedCount; i < chosen.length; i++) {
          const [removed] = chosen.splice(i, 1);
          const reducedScore = evaluate();
          chosen.splice(i, 0, removed);
          if (reducedScore > bestReducedScore) {
            bestIndex = i;
            bestReducedScore = reducedScore;
          }
        }
        chosen.splice(bestIndex, 1);
      }
    } else if (chosen.length > target) {
      chosen.splice(target);
    }
    if (chosen.length < target) {
      if (themeContext) {
        for (const r of ROLES) roleCount[r] = 0;
        for (const c of chosen) {
          for (const r of roleOf.get(c.o) || []) roleCount[r]++;
        }
      }
      const inDeck = new Set(chosen.map((c) => c.o));
      for (const c of byScore) {
        if (chosen.length >= target) break;
        if (inDeck.has(c.o) || overCap(c)) continue;
        chosen.push(c);
        inDeck.add(c.o);
        for (const r of roleOf.get(c.o) || []) roleCount[r] = (roleCount[r] || 0) + 1;
      }
      for (const c of byScore) {
        if (chosen.length >= target) break;
        if (inDeck.has(c.o)) continue;
        chosen.push(c);
        inDeck.add(c.o);
        for (const r of roleOf.get(c.o) || []) roleCount[r] = (roleCount[r] || 0) + 1;
      }
    }
    if (target === spellTarget(chosen.length ? chosen.reduce((a, c) => a + c.v, 0) / chosen.length : 3, stock)) break;
  }

  const avgMv = chosen.length ? chosen.reduce((a, c) => a + c.v, 0) / chosen.length : 0;
  spellSlots = spellTarget(avgMv || 3, stock);

  // Le terre riempiono quello che resta DAVVERO, non quello che avremmo voluto:
  // se la collezione non ha abbastanza magie, `chosen.length` sta sotto
  // `spellSlots` e dedurre le terre dal target lascerebbe il mazzo incompleto.
  // Il tetto e' quanto se ne possiede: non si inventano terre.
  const landSlots = Math.min(DECK_SIZE - 1 - chosen.length, stock.landCapacity);
  const lands = poolLands.slice(0, Math.min(poolLands.length, landSlots));
  if (themeContext) themeContext.fixed = themeCoverage(lands);

  // Le basi seguono i pip effettivi del mazzo, non i colori dell identita: un
  // mazzo puo essere nominalmente tricolore e in pratica quasi mono.
  const need: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  for (const c of chosen) {
    const p = pips(c);
    for (const col of COLORS) need[col] += p[col];
  }
  const identity = COLORS.filter((col) => commander.i & (1 << COLORS.indexOf(col)));
  const basicColors = identity.length ? identity : ['C'];
  const pipTotal = basicColors.reduce((a, col) => a + need[col], 0);

  const basicSlots = Math.max(0, landSlots - lands.length);
  const basics: BuiltDeck['basics'] = [];

  // Ripartizione col metodo dei resti maggiori: prima le quote intere, poi i
  // posti avanzati ai colori col resto piu alto. Garantisce che la somma faccia
  // esattamente basicSlots. Arrotondare ogni colore per conto suo e lasciare
  // il residuo all ultimo poteva invece sforare, e il residuo negativo veniva
  // scartato in silenzio lasciando il mazzo sopra le 100 carte.
  if (basicSlots > 0) {
    const share = basicColors.map((col) => {
      // Senza pip colorati (comandante incolore, o solo costi generici) la
      // ripartizione proporzionale non e definita: divido in parti uguali.
      const exact = pipTotal > 0
        ? (need[col] / pipTotal) * basicSlots
        : basicSlots / basicColors.length;
      return { col, n: Math.floor(exact), rest: exact - Math.floor(exact) };
    });
    let left = basicSlots - share.reduce((a, s) => a + s.n, 0);
    for (const s of [...share].sort((a, b) => b.rest - a.rest)) {
      if (left <= 0) break;
      s.n++;
      left--;
    }
    const wanted = new Map(share.map((s) => [s.col, s.n]));
    const available = inventory.basics.map((stock) => ({ ...stock, color: basicColor(stock.card)! }));
    const addBasic = (stock: typeof available[number], count: number) => {
      if (count <= 0) return;
      const existing = basics.find((basic) => basic.name === stock.card.n && basic.color === stock.color);
      if (existing) existing.count += count;
      else basics.push({ name: stock.card.n, color: stock.color, count });
    };
    let remaining = basicSlots;
    for (const col of basicColors) {
      let want = wanted.get(col) ?? 0;
      for (const stock of available) {
        if (remaining <= 0 || want <= 0 || stock.color !== col) continue;
        const count = Math.min(stock.qty, want, remaining);
        addBasic(stock, count);
        stock.qty -= count;
        want -= count;
        remaining -= count;
      }
    }
    // A collection may have the wrong mix of basics. Use any legal owned
    // basic before declaring the result incomplete; never invent a land.
    for (const stock of available) {
      if (remaining <= 0) break;
      const count = Math.min(stock.qty, remaining);
      addBasic(stock, count);
      stock.qty -= count;
      remaining -= count;
    }

    // Con le basi assunte illimitate si completa con quelle canoniche: nessuno
    // scansiona le proprie Pianure, e senza questo quasi nessun mazzo chiude.
    if (opts.assumeBasics && remaining > 0) {
      for (const col of basicColors) {
        if (remaining <= 0) break;
        const want = Math.min(wanted.get(col) ?? 0, remaining);
        const already = basics.filter((b) => b.color === col).reduce((a, b) => a + b.count, 0);
        const add = Math.max(0, want - already);
        if (add <= 0) continue;
        const name = BASIC_FOR[col];
        const existing = basics.find((b) => b.name === name && b.color === col);
        if (existing) existing.count += add;
        else basics.push({ name, color: col, count: add });
        remaining -= add;
      }
      // Gli arrotondamenti residui vanno al colore piu' richiesto.
      if (remaining > 0) {
        const col = basicColors.slice().sort((a, b) => (need[b] ?? 0) - (need[a] ?? 0))[0];
        const name = BASIC_FOR[col];
        const existing = basics.find((b) => b.name === name && b.color === col);
        if (existing) existing.count += remaining;
        else basics.push({ name, color: col, count: remaining });
        remaining = 0;
      }
    }
  }

  // --- diagnostica -----------------------------------------------------------
  const roles = Object.fromEntries(ROLES.map((r) => {
    let got = 0;
    for (const c of chosen) if (roleOf.get(c.o)?.has(r)) got++;
    return [r, { got, target: roleTarget[r] }];
  })) as BuiltDeck['roles'];

  const curve = new Array(8).fill(0);
  for (const c of chosen) curve[curveBucket(c.v)]++;

  // Fonti per colore: terre piu produttori di mana fra le magie.
  const sources: BuiltDeck['sources'] = {};
  for (const col of identity) {
    const bit = 1 << COLORS.indexOf(col);
    let have = basics.find((b) => b.color === col)?.count ?? 0;
    for (const l of lands) if ((l.p ?? l.i) & bit) have++;
    for (const c of chosen) if (c.p && (c.p & bit)) have++;
    // Soglia alla Karsten, semplificata: piu pip di quel colore, piu fonti.
    const want = need[col] === 0 ? 0 : Math.min(20, 9 + Math.round(need[col] * 0.45));
    sources[col] = { have, want };
  }

  const notes: string[] = [];
  if (theme) notes.push(...commanderThemeNotes(theme, [commander, ...chosen, ...lands], legalCandidates, signalOf));
  for (const r of ROLES) {
    const { got, target } = roles[r];
    if (target && got < target) {
      notes.push(`${r}: ${got}/${target} - la collezione non ne ha abbastanza`);
    }
  }
  for (const [col, s] of Object.entries(sources)) {
    if (s.have < s.want) {
      notes.push(`fonti di ${col}: ${s.have}/${s.want} - il mana sara instabile`);
    }
  }

  // --- bracket ---------------------------------------------------------------
  // Il bracket dichiarato e' quello della lista uscita, non quello chiesto: se
  // la collezione non aveva abbastanza carte fuori lista il mazzo puo' finire
  // piu' in basso di quanto si voleva, e va detto invece di stampare l'etichetta
  // richiesta su qualcosa che non la merita.
  const bracket = classifyBracket([commander, ...chosen, ...lands], tags, opts.bracket);
  if (opts.bracket !== undefined) {
    const rule = BRACKET_RULES[opts.bracket];
    notes.push(`bracket ${opts.bracket} (${rule.name}): ${COMBO_CAVEAT}`);
    // Un comandante puo' essere lui stesso un Game Changer: nessun filtro sul
    // pool lo puo' togliere, ed e' l'unico modo in cui il bracket richiesto
    // resta irraggiungibile.
    for (const violation of bracket.violations) notes.push(violation);
    const byCategory = new Map<string, number>();
    for (const { category } of restricted.dropped) {
      byCategory.set(category, (byCategory.get(category) ?? 0) + 1);
    }
    for (const [category, n] of byCategory) {
      notes.push(
        `bracket ${opts.bracket}: ${n} cart${n === 1 ? 'a' : 'e'} di ` +
        `${CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL]} lasciate fuori dal pool`,
      );
    }
  }

  const landTotal = lands.length + basics.reduce((a, b) => a + b.count, 0);
  const total = 1 + chosen.length + landTotal;
  if (total < DECK_SIZE) {
    const missingSpells = Math.max(0, spellSlots - chosen.length);
    const missingLands = Math.max(0, landSlots - landTotal);
    notes.push(`mazzo incompleto: ${total}/100; mancano ${DECK_SIZE - total} carte possedute legali`);
    if (missingSpells) notes.push(`magie insufficienti: mancano ${missingSpells} magie nei colori del comandante`);
    if (missingLands) notes.push(`terre insufficienti: mancano ${missingLands} terre possedute legali`);
  } else if (landTotal > MAX_LANDS) {
    // Le 100 carte sono una regola del formato, [33,39] terre solo una buona
    // pratica: quando la collezione non ha abbastanza magie legali si chiude
    // con terre base. Il mazzo e legale ma sbilanciato, e va detto.
    notes.push(
      `magie insufficienti: nei colori del comandante ne mancano ` +
      `${DECK_SIZE - 1 - MAX_LANDS - chosen.length}, il mazzo e chiuso con ` +
      `${landTotal} terre invece di ${MAX_LANDS}`,
    );
  }

  return {
    commander,
    ...(theme && { themeId: theme.id }),
    spells: chosen,
    lands,
    basics,
    roles,
    bracket,
    curve,
    avgMv,
    sources,
    score: evaluate(),
    poolSize: pool.length,
    notes,
  };
}

/** Totale carte, comandante incluso: deve fare 100. */
export const deckTotal = (d: BuiltDeck) =>
  1 + d.spells.length + d.lands.length + d.basics.reduce((a, b) => a + b.count, 0);

export { isBasicLand, poolFor, synergy, type OwnedCard };
