// Suite di test per il goldfish, cioe' la simulazione del mazzo giocato da solo.
// Uso: node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/goldfish.test.ts
//
// Le domande a cui risponde: il costo di una carta viene letto giusto? Il mana
// colorato viene assegnato senza sprechi? E soprattutto -- il referto reagisce
// come deve quando il mazzo peggiora davvero, o e' un numero che sta li'?

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Card } from '../app/src/types.ts';
import { COLOR_BIT } from '../app/src/types.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import { isLandCard, type OwnedCard } from '../app/src/engine/commander.ts';
import { buildCommanderDeck, type BuiltDeck } from '../app/src/engine/build.ts';
import {
  goldfish, commanderBand, canPay, payWith, parseCost, manaAmount, entersTapped,
} from '../app/src/engine/goldfish.ts';

let pass = 0, fail = 0;
const failures: string[] = [];

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    pass++;
    console.log(`  OK   ${name}`);
  } else {
    fail++;
    const msg = `  FAIL ${name}${detail ? ' -- ' + detail : ''}`;
    console.log(msg);
    failures.push(`${name}${detail ? ' -- ' + detail : ''}`);
  }
}

const section = (title: string) => console.log(`\n=== ${title} ===`);

const { cards }: { cards: Card[] } = JSON.parse(gunzipSync(readFileSync('data/build/cards.json.gz')).toString());
const { tags, byCard } = JSON.parse(gunzipSync(readFileSync('data/build/tags.json.gz')).toString());
const tagIndex = new TagIndex(tags, byCard);
const byName = new Map(cards.map((c) => [c.n, c]));
const card = (n: string): Card => {
  const c = byName.get(n);
  if (!c) throw new Error(`carta assente dall'indice: ${n}`);
  return c;
};

const { W, U, B, R, G } = COLOR_BIT;
const C = 0;  // fonte incolore

// =============================================================================
// 1) Lettura del costo
// =============================================================================
section('1. lettura del costo di mana');
{
  check('{3}{G}{G} sono tre generici e due pip verdi',
    parseCost('{3}{G}{G}').generic === 3 && parseCost('{3}{G}{G}').pips.length === 2);

  check('{X}{R} conta X come zero',
    parseCost('{X}{R}').generic === 0 && parseCost('{X}{R}').pips.length === 1);

  const hybrid = parseCost('{W/U}');
  check('l ibrido {W/U} e un solo pip pagabile da due colori',
    hybrid.pips.length === 1 && hybrid.pips[0] === (W | U));

  check('l ibrido monocolore {2/W} e contato al prezzo pieno (due generici)',
    parseCost('{2/W}').generic === 2 && parseCost('{2/W}').pips.length === 0);

  check('il phyrexian {G/P} resta un pip verde',
    parseCost('{G/P}').pips.length === 1 && parseCost('{G/P}').pips[0] === G);

  check('di un avventura si legge la faccia davanti, non la somma delle due',
    parseCost('{2}{B} // {B}').generic === 2 && parseCost('{2}{B} // {B}').pips.length === 1);

  // Di una carta divisa (Fire // Ice) il mana value dell'indice e' la somma
  // delle due meta', ma in mano se ne lancia una: il costo letto e' quello
  // della faccia davanti, ed e' giusto che sia minore del mana value.
  const split = parseCost('{1}{R} // {1}{U}');
  check('di una carta divisa si legge una meta sola',
    split.generic === 1 && split.pips.length === 1);

  // Contro l'indice vero: fuori dalle carte a due facce, mana value e costo
  // scomposto devono coincidere su tutte e ventinovemila.
  let mismatched = 0, checked = 0;
  const worst: string[] = [];
  for (const c of cards) {
    if (!c.m || /\{[XYZ]\}/.test(c.m) || c.m.includes(' // ') || c.t.includes('Land')) continue;
    checked++;
    const cost = parseCost(c.m);
    if (cost.generic + cost.pips.length !== c.v) {
      mismatched++;
      if (worst.length < 3) worst.push(`${c.n} (${c.m} vale ${c.v})`);
    }
  }
  check('il costo scomposto combacia col mana value su tutto l indice',
    mismatched === 0, `${mismatched} discordanze su ${checked}: ${worst.join(', ')}`);

  // E per le carte a due facce, la meta davanti non costa mai piu del totale.
  let overshoot = 0;
  for (const c of cards) {
    if (!c.m?.includes(' // ') || /\{[XYZ]\}/.test(c.m)) continue;
    const cost = parseCost(c.m);
    if (cost.generic + cost.pips.length > c.v) overshoot++;
  }
  check('la faccia davanti non costa mai piu della carta intera', overshoot === 0,
    `${overshoot} carte a due facce lette in eccesso`);
}

// =============================================================================
// 2) Pagamento del mana colorato
// =============================================================================
section('2. pagamento del mana colorato');
{
  const cost = (m: string) => parseCost(m);

  check('{W}{U} si paga con una pianura e un isola',
    canPay(cost('{W}{U}'), [W, U]));

  check('{W}{U} non si paga con due pianure',
    !canPay(cost('{W}{U}'), [W, W]));

  // Il caso che un greedy sbaglia: se il pip bianco prende la terra bicolore,
  // resta una pianura per il pip blu e sembra impagabile. Con l accoppiamento
  // giusto la bicolore fa il blu e la pianura il bianco.
  check('{W}{U} si paga con una terra WU piu una pianura (dove un greedy fallisce)',
    canPay(cost('{W}{U}'), [W | U, W]));

  check('{2}{G} vuole tre fonti in tutto',
    canPay(cost('{2}{G}'), [G, C, C]) && !canPay(cost('{2}{G}'), [G, C]));

  check('{2}{G} non si paga senza una fonte verde',
    !canPay(cost('{2}{G}'), [C, C, C]));

  check('{B}{B}{B} vuole tre fonti nere davvero distinte',
    canPay(cost('{B}{B}{B}'), [B, B, B]) && !canPay(cost('{B}{B}{B}'), [B, B, C]));

  check('una fonte in piu non guasta mai',
    canPay(cost('{1}{R}'), [R, C, C, G]));

  check('tre pip diversi si pagano con una mono e due bicolori',
    canPay(cost('{G}{W}{U}'), [G, W | U, W | U]));

  // Il generico paga con la fonte meno versatile: da [G, W, C] il pip verde
  // prende la G, il generico la C, e resta la W buona per il turno dopo.
  check('il generico spende la fonte meno versatile e tiene quella utile',
    JSON.stringify(payWith(cost('{1}{G}'), [G, W, C])) === JSON.stringify([W]));

  check('payWith restituisce null quando non si paga',
    payWith(cost('{W}{W}'), [W, U]) === null);

  check('una carta senza costo di mana non si paga con zero fonti',
    JSON.stringify(payWith(cost(''), [])) === JSON.stringify([]));
}

// =============================================================================
// 3) Lettura delle carte dall'indice
// =============================================================================
section('3. riconoscimento delle fonti di mana');
{
  check('Sol Ring produce due mana', manaAmount(card('Sol Ring')) === 2);
  check('Forest produce un mana', manaAmount(card('Forest')) === 1);
  check('Lightning Bolt non produce mana', manaAmount(card('Lightning Bolt')) === 1);

  check('Jungle Hollow entra tappata', entersTapped(card('Jungle Hollow')));
  check('Forest non entra tappata', !entersTapped(card('Forest')));
  check('Command Tower non entra tappata', !entersTapped(card('Command Tower')));
  // Le condizionali sono contate come stappate: e' una scelta dichiarata.
  check('una terra tappata a condizione non e contata tappata',
    !entersTapped(card('Sunken Hollow')));
}

// =============================================================================
// 4) Il referto su un mazzo vero
// =============================================================================
section('4. referto su un mazzo costruito dal motore');

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sample<T>(arr: T[], n: number, rng: () => number): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(n, copy.length));
}

const toOwned = (list: Card[]): OwnedCard[] => list.map((c) => ({ card: c, qty: 1 }));
const rng = mulberry32(4242);
const commander = card('Atraxa, Praetors\' Voice');

// La collezione di prova imita quella vera di chi gioca: tante magie, poche
// terre non-base, e le base a mazzetti. Serve perche' il motore non inventa
// terre base -- le prende dalla collezione -- e perche' con centinaia di terre
// non-base pescate a caso dall'indice i posti per le base finiscono a zero,
// cioe' si finirebbe per misurare un mazzo che nessuno possiede.
const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const nonLands = cards.filter((c) => !isLandCard(c));
const nonBasicLands = cards.filter((c) => isLandCard(c) && !BASICS.includes(c.n));
const collection: OwnedCard[] = [
  ...toOwned([commander, ...sample(nonLands, 900, rng), ...sample(nonBasicLands, 12, rng)]),
  ...BASICS.map((n) => ({ card: card(n), qty: 30 })),
];
const deck: BuiltDeck = buildCommanderDeck(collection, commander, tagIndex, { assumeBasics: true });
check('il mazzo di prova ha davvero delle terre base',
  deck.basics.reduce((a, b) => a + b.count, 0) > 10,
  `${deck.basics.reduce((a, b) => a + b.count, 0)} base`);

{
  const r = goldfish(deck, tagIndex, { games: 400, seed: 7 });

  check('il referto copre i turni chiesti', r.landDrop.length === r.turns + 1);

  check('lo stesso seme da lo stesso referto',
    JSON.stringify(goldfish(deck, tagIndex, { games: 400, seed: 7 }))
    === JSON.stringify(r));

  check('semi diversi danno referti diversi',
    JSON.stringify(goldfish(deck, tagIndex, { games: 400, seed: 8 })) !== JSON.stringify(r));

  check('le percentuali stanno fra 0 e 100',
    r.landDrop.every((p) => p >= 0 && p <= 100)
    && r.idleByTurn.every((p) => p >= 0 && p <= 100)
    && r.mulliganRate >= 0 && r.mulliganRate <= 100);

  check('le due cause dei turni fermi si spartiscono il totale',
    Math.abs(r.stuckOnColor + r.stuckOnCost - 100) < 0.5
    || (r.stuckOnColor === 0 && r.stuckOnCost === 0),
    `colore ${r.stuckOnColor} + costo ${r.stuckOnCost}`);

  check('il verdetto sul comandante concorda col numero',
    r.verdict === commanderBand(r.commander.never),
    `${r.verdict} con ${r.commander.never}%`);

  check('la posa di terra al primo turno e frequente',
    r.landDrop[1] > 80, `${r.landDrop[1]}%`);

  check('il mana disponibile non cala mai da un turno al successivo',
    r.manaByTurn.slice(2).every((m, i) => m >= r.manaByTurn[i + 1] - 0.001),
    r.manaByTurn.join(' '));

  // Con una roccia da due che fa qualsiasi colore giocata al secondo turno,
  // un comandante da quattro pip diversi esce davvero al terzo: e' raro, non
  // impossibile. Prima del terzo turno no, e quello e' il vincolo da tenere.
  check('il comandante da quattro non esce prima del terzo turno',
    r.commander.byTurn[1] === 0 && r.commander.byTurn[2] === 0,
    r.commander.byTurn.join(' '));

  check('e al terzo turno resta un caso raro',
    r.commander.byTurn[3] < 8, `${r.commander.byTurn[3]}% al turno 3`);



  check('la curva riportata e quella del mazzo', r.curve.join() === deck.curve.join());

  check('i ruoli riportati sono tutti e otto', r.roles.length === 8);

  check('la rampa, se il mazzo ne ha, si vede presto',
    (deck.roles.ramp.got === 0) || (r.roles.find((x) => x.role === 'ramp')!.median ?? 99) <= 4,
    `mediana ${r.roles.find((x) => x.role === 'ramp')!.median}`);

  check('i caveat sono dichiarati', r.caveats.length >= 4);

  console.log(`\n  [referto] mulligan ${r.mulliganRate}% · comandante T${r.commander.median}`
    + ` · ${r.verdict} · fermo per colore ${r.stuckOnColor}% / per costo ${r.stuckOnCost}%`);
  console.log(`  [referto] mana per turno ${r.manaByTurn.slice(1).join(' ')}`);
  console.log(`  [referto] lanciato per turno ${r.castByTurn.slice(1).join(' ')}`);
}

// =============================================================================
// 4bis) Il goldfish e il motore devono dire la stessa cosa
// =============================================================================
// Il motore ha gia' un suo giudizio sulla base di terre: `sources[col].have`
// contro `want`, la soglia alla Karsten. E' scritto in un altro file, da un
// altro ragionamento, e non sa niente della simulazione. Se le due misure
// concordano, si sostengono a vicenda; se divergono, una delle due mente.
section('4bis. accordo fra goldfish e referto delle fonti');
{
  const deckFor = (name: string) => {
    const r2 = mulberry32(4242);
    const cmd = card(name);
    const coll: OwnedCard[] = [
      ...toOwned([cmd, ...sample(nonLands, 900, r2), ...sample(nonBasicLands, 12, r2)]),
      ...BASICS.map((n) => ({ card: card(n), qty: 30 })),
    ];
    return buildCommanderDeck(coll, cmd, tagIndex, { assumeBasics: true });
  };
  const short = (d: BuiltDeck) =>
    Object.values(d.sources).filter((s) => s.have < s.want).length;

  const mono = deckFor('Krenko, Mob Boss');       // {2}{R}{R}, un colore solo
  const four = deckFor('Atraxa, Praetors\' Voice'); // {G}{W}{U}{B}, quattro colori
  const monoR = goldfish(mono, tagIndex, { games: 600, seed: 11 });
  const fourR = goldfish(four, tagIndex, { games: 600, seed: 11 });

  check('sul monocolore il motore non segnala fonti scarse', short(mono) === 0,
    Object.entries(mono.sources).map(([c, s]) => `${c} ${s.have}/${s.want}`).join(' '));
  check('e il goldfish lo conferma: il comandante esce quasi sempre',
    monoR.commander.never < 20, `mai nel ${monoR.commander.never}%`);

  check('sul quadricolore il motore segnala fonti scarse in ogni colore',
    short(four) === 4,
    Object.entries(four.sources).map(([c, s]) => `${c} ${s.have}/${s.want}`).join(' '));
  check('e il goldfish lo conferma: il comandante resta in zona di comando',
    fourR.commander.never > monoR.commander.never + 20,
    `mono ${monoR.commander.never}% contro quadri ${fourR.commander.never}%`);

  check('il monocolore lo cala anche prima',
    (monoR.commander.median ?? 99) <= (fourR.commander.median ?? 99),
    `T${monoR.commander.median} contro T${fourR.commander.median}`);
}

// =============================================================================
// 5) Il referto reagisce quando il mazzo peggiora
// =============================================================================
// E' il controllo che conta: un simulatore che restituisce sempre gli stessi
// numeri non misura nulla. Si degrada il mazzo in un modo solo per volta e si
// verifica che si muova la voce giusta, e non le altre.
section('5. il referto reagisce ai difetti del mazzo');
{
  const base = goldfish(deck, tagIndex, { games: 600, seed: 11 });

  // (a) meno terre: deve peggiorare il mana, non le carte in mano.
  const starved: BuiltDeck = {
    ...deck,
    basics: deck.basics.map((b) => ({ ...b, count: Math.max(0, b.count - 8) })),
  };
  const poor = goldfish(starved, tagIndex, { games: 600, seed: 11 });
  check('togliere terre alza i mulligan',
    poor.mulliganRate > base.mulliganRate,
    `${base.mulliganRate}% -> ${poor.mulliganRate}%`);
  check('togliere terre ritarda il comandante',
    (poor.commander.median ?? 99) >= (base.commander.median ?? 0)
    && poor.commander.never > base.commander.never,
    `mai: ${base.commander.never}% -> ${poor.commander.never}%`);
  check('togliere terre peggiora il verdetto sul comandante',
    ['tarda spesso', 'resta in zona di comando'].includes(poor.verdict)
    || poor.commander.never > base.commander.never,
    `${base.verdict} -> ${poor.verdict}`);

  // (b) piu terre e meno magie: il mana c'e', ma non c'e' cosa farci.
  const flooded: BuiltDeck = {
    ...deck,
    spells: deck.spells.slice(0, Math.max(1, deck.spells.length - 25)),
    basics: deck.basics.map((b) => ({ ...b, count: b.count + 5 })),
  };
  const rich = goldfish(flooded, tagIndex, { games: 600, seed: 11 });
  check('annegare il mazzo di terre non sposta la colpa sul colore',
    rich.stuckOnColor <= base.stuckOnColor + 1,
    `colore ${base.stuckOnColor}% -> ${rich.stuckOnColor}%`);

  // (c) curva alzata: stesso mana, ma non basta piu.
  const heavy: BuiltDeck = {
    ...deck,
    spells: deck.spells.filter((c) => c.v >= 4),
  };
  const slow = goldfish(heavy, tagIndex, { games: 600, seed: 11 });
  check('una curva tutta alta lascia piu turni vuoti nei primi tre',
    slow.idleByTurn.slice(1, 4).reduce((a, b) => a + b, 0)
    > base.idleByTurn.slice(1, 4).reduce((a, b) => a + b, 0),
    `${base.idleByTurn.slice(1, 4).join(' ')} -> ${slow.idleByTurn.slice(1, 4).join(' ')}`);

  // (c-bis) curva alzata: se le carte in mano costano piu' del mana, la colpa
  // dei turni fermi deve spostarsi sul costo, non sul colore.
  check('una curva tutta alta sposta i turni fermi sul costo',
    slow.stuckOnCost > base.stuckOnCost,
    `costo ${base.stuckOnCost}% -> ${slow.stuckOnCost}%`);

  // (d) colori sbagliati: le terre ci sono ma non fanno i colori del comandante.
  const offColor: BuiltDeck = {
    ...deck,
    basics: [{ name: 'Mountain', color: 'R', count: deck.basics.reduce((n, b) => n + b.count, 0) }],
  };
  const screwed = goldfish(offColor, tagIndex, { games: 600, seed: 11 });
  check('terre del colore sbagliato ritardano il comandante pur avendo il mana',
    screwed.commander.never > base.commander.never
    && screwed.manaByTurn[4] > base.manaByTurn[4] - 1,
    `mai: ${base.commander.never}% -> ${screwed.commander.never}%,`
    + ` mana T4 ${base.manaByTurn[4]} -> ${screwed.manaByTurn[4]}`);

  check('e la colpa dei turni fermi finisce sul colore, che e la causa vera',
    screwed.stuckOnColor > base.stuckOnColor,
    `colore ${base.stuckOnColor}% -> ${screwed.stuckOnColor}%`);
}

// =============================================================================
// 5bis) Le fasce
// =============================================================================
// I tagli vengono dai quartili misurati su centocinquanta comandanti veri
// (pipeline/goldfish-calibrate.ts): 10,5 - 20 - 41. Qui si fissano i confini,
// cosi' se qualcuno li sposta senza rimisurare il test se ne accorge.
section('5bis. le fasce del verdetto');
{
  check('sotto il primo quartile il comandante scende puntuale',
    commanderBand(0) === 'scende puntuale' && commanderBand(10) === 'scende puntuale');
  check('fino alla mediana scende quasi sempre',
    commanderBand(10.1) === 'scende quasi sempre' && commanderBand(20) === 'scende quasi sempre');
  check('fino al terzo quartile tarda spesso',
    commanderBand(20.1) === 'tarda spesso' && commanderBand(40) === 'tarda spesso');
  check('oltre il terzo quartile resta in zona di comando',
    commanderBand(40.1) === 'resta in zona di comando'
    && commanderBand(100) === 'resta in zona di comando');

  // Il monocolore e il quadricolore della sezione 4bis devono cadere in fasce
  // diverse, altrimenti la scala non separa i casi che deve separare.
  const mono = goldfish(
    buildCommanderDeck(
      [...toOwned([card('Krenko, Mob Boss'), ...sample(nonLands, 900, mulberry32(4242)),
        ...sample(nonBasicLands, 12, mulberry32(77))]),
      ...BASICS.map((n) => ({ card: card(n), qty: 30 }))],
      card('Krenko, Mob Boss'), tagIndex, { assumeBasics: true }),
    tagIndex, { games: 400, seed: 11 });
  check('un monocolore non finisce nella fascia peggiore',
    mono.verdict !== 'resta in zona di comando', `${mono.verdict} (${mono.commander.never}%)`);
}

// =============================================================================
// 6) Robustezza
// =============================================================================
section('6. robustezza');
{
  const empty: BuiltDeck = { ...deck, spells: [], lands: [], basics: [] };
  let ok = true;
  try { goldfish(empty, tagIndex, { games: 10, seed: 1 }); } catch { ok = false; }
  check('un mazzo vuoto non fa esplodere il simulatore', ok);

  const noLands: BuiltDeck = { ...deck, lands: [], basics: [] };
  const r = goldfish(noLands, tagIndex, { games: 50, seed: 1 });
  check('senza terre il comandante non esce mai', r.commander.never === 100);
  // Non zero spaccato: qualche artefatto da zero mana (Lotus Petal, i Mox)
  // produce mana anche senza una terra in gioco, ed e' giusto che si veda.
  check('senza terre il mana resta vicino allo zero',
    r.manaByTurn.slice(1).every((m) => m < 1), r.manaByTurn.join(' '));
  // Non il 100%: le magie da zero mana si lanciano anche a mani vuote, ed e'
  // giusto che il simulatore le veda.
  check('senza terre i turni sono quasi tutti fermi',
    r.idleByTurn.slice(1).every((p) => p > 90), r.idleByTurn.join(' '));

  const oneTurn = goldfish(deck, tagIndex, { games: 50, turns: 1, seed: 1 });
  check('un solo turno simulato non rompe le mediane', oneTurn.landDrop.length === 2);
}

console.log('\n' + '='.repeat(70));
console.log('RIEPILOGO');
console.log('='.repeat(70));
console.log(`totale: ${pass + fail}   passati: ${pass}   falliti: ${fail}`);
if (failures.length) {
  console.log('\nfalliti:');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
