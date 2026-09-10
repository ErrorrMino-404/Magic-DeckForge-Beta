// Suite di test per la prova a mano, cioe' il mazzo giocato una carta alla volta.
// Uso: node --experimental-transform-types --experimental-loader ./pipeline/ts-extension-loader.mjs pipeline/playtest.test.ts
//
// Le domande a cui risponde: la mano di partenza e il mulligan si comportano
// come da regolamento? Il mana che il pannello mostra e' lo stesso che il
// goldfish userebbe per decidere? E soprattutto -- TAPpare la fonte giusta:
// una roccia che fa due mana usata per una magia da uno deve lasciare l'altro
// in riserva, non buttarlo via, perche' e' esattamente li' che si sente la
// differenza fra un mazzo che parte e uno che sembra partire.

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Card } from '../app/src/types.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import { isLandCard, type OwnedCard } from '../app/src/engine/commander.ts';
import { buildCommanderDeck, type BuiltDeck } from '../app/src/engine/build.ts';
import {
  basicSim, entersTapped, mulberry32, parseCost, payIndices, payWith, toSim,
} from '../app/src/engine/goldfish.ts';
import {
  MAX_MULLIGANS, availableMana, canCast, castCard, castCommander, commanderCost,
  commanderOnBoard, draw, handCurve, handShape, keepHand, mulligan, newPlaytest,
  nextTurn, playLand, returnCommander, toBottom,
  type PlayCard, type PlaytestState,
} from '../app/src/engine/playtest.ts';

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

// -----------------------------------------------------------------------------
// Un mazzo di prova vero, costruito come lo costruisce l'app. Monorosso: i
// colori di Krenko sono uno solo, cosi' quando una magia non si lancia la causa
// e' il mana e non un pip che manca, e i test dicono una cosa sola per volta.
// -----------------------------------------------------------------------------
function sample<T>(arr: T[], n: number, rng: () => number): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(n, copy.length));
}

const BASICS = ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'];
const rng = mulberry32(4242);
const commander = card('Krenko, Mob Boss');
const nonLands = cards.filter((c) => !isLandCard(c));
const nonBasicLands = cards.filter((c) => isLandCard(c) && !BASICS.includes(c.n));
const collection: OwnedCard[] = [
  ...[commander, ...sample(nonLands, 900, rng), ...sample(nonBasicLands, 12, rng)]
    .map((c) => ({ card: c, qty: 1 })),
  ...BASICS.map((n) => ({ card: card(n), qty: 30 })),
];
const deck: BuiltDeck = buildCommanderDeck(collection, commander, tagIndex, { assumeBasics: true });
const deckCards = deck.spells.length + deck.lands.length
  + deck.basics.reduce((a, b) => a + b.count, 0);

/** Una copia giocabile, per costruire a mano le situazioni da verificare. */
let uid = 1000;
const copyOf = (c: Card): PlayCard => ({ uid: uid++, name: c.n, card: c, sim: toSim(c, tagIndex) });
const basic = (color: string, name: string): PlayCard =>
  ({ uid: uid++, name, card: null, sim: basicSim(color) });

/**
 * Una partita in corso con esattamente questa mano e questo campo. Serve a
 * interrogare una situazione precisa senza doverla pescare per caso.
 */
function situation(hand: PlayCard[], board: PlayCard[] = []): PlaytestState {
  const base = newPlaytest(deck, tagIndex, { seed: 1, onThePlay: true });
  return {
    ...base,
    phase: 'gioco',
    turn: 1,
    hand,
    library: [],
    board: board.map((c) => ({ card: c, tapped: false, sick: false })),
    pool: [],
    landPlayed: false,
  };
}

// =============================================================================
// 1) Il pagamento per indice e quello per maschera sono la stessa funzione
// =============================================================================
// La prova a mano deve TAPpare i permanenti giusti, il goldfish no: se le due
// risposte divergessero, la stessa magia risulterebbe lanciabile in una
// schermata e non nell'altra sullo stesso mazzo.
section('1. payIndices concorda con payWith');
{
  const { R, G, W } = { R: 8, G: 16, W: 1 };
  const casi: { cost: string; sources: number[] }[] = [
    { cost: '{R}', sources: [R] },
    { cost: '{R}', sources: [G] },
    { cost: '{2}{R}{R}', sources: [R, R, G, W] },
    { cost: '{W}{U}', sources: [W | 2, W] },
    { cost: '{3}', sources: [0, 0, R] },
    { cost: '{G}{G}{G}', sources: [G, G] },
    { cost: '', sources: [] },
  ];
  const stessoEsito = casi.every(({ cost, sources }) => {
    const c = parseCost(cost);
    return (payWith(c, sources) === null) === (payIndices(c, sources) === null);
  });
  check('le due funzioni sono d accordo su cosa si paga', stessoEsito);

  const c = parseCost('{2}{R}{R}');
  const used = payIndices(c, [R, R, G, W])!;
  check('spende esattamente quante fonti costa la magia',
    used.length === c.generic + c.pips.length, `${used.length} fonti`);
  check('non spende due volte la stessa fonte', new Set(used).size === used.length);

  const sources = [R, R, G, W];
  const rest = payWith(c, sources)!;
  check('quel che spende e quel che resta ricompongono le fonti',
    used.length + rest.length === sources.length);

  // Il caso che un greedy sbaglia: la fonte bicolore va al pip che solo lei
  // sa pagare, non al primo che capita.
  const due = parseCost('{W}{U}');
  const idx = payIndices(due, [W | 2, W])!;
  check('la fonte bicolore finisce sul pip che solo lei paga',
    idx.length === 2 && new Set(idx).size === 2);
}

// =============================================================================
// 2) Mano di partenza e mulligan
// =============================================================================
section('2. mano di partenza e mulligan');
{
  const s = newPlaytest(deck, tagIndex, { seed: 99 });
  check('si comincia guardando sette carte', s.hand.length === 7 && s.phase === 'mulligan');
  check('il comandante non sta nel mazzo',
    s.library.length === deckCards - 7, `${s.library.length} in mazzo su ${deckCards - 7}`);
  check('nessuna copia compare due volte',
    new Set([...s.hand, ...s.library].map((c) => c.uid)).size === deckCards);

  check('lo stesso seme da la stessa mano',
    newPlaytest(deck, tagIndex, { seed: 99 }).hand.map((c) => c.uid).join()
    === s.hand.map((c) => c.uid).join());
  check('semi diversi danno mani diverse',
    newPlaytest(deck, tagIndex, { seed: 100 }).hand.map((c) => c.uid).join()
    !== s.hand.map((c) => c.uid).join());

  const m1 = mulligan(s);
  check('dopo un mulligan si riguardano sette carte', m1.hand.length === 7);
  check('il mulligan rimescola tutto il mazzo',
    m1.library.length === s.library.length, `${m1.library.length}`);
  check('e chiede di rimetterne sotto una', toBottom(m1) === 1);
  check('la mano dopo il mulligan non e la stessa',
    m1.hand.map((c) => c.uid).join() !== s.hand.map((c) => c.uid).join());

  check('tenere senza scegliere le carte da mettere sotto non fa niente',
    keepHand(m1, []) === m1);
  check('e nemmeno sceglierne troppe',
    keepHand(m1, m1.hand.slice(0, 2).map((c) => c.uid)) === m1);

  const under = m1.hand[3];
  const kept = keepHand(m1, [under.uid]);
  check('tenendo a sei si comincia il primo turno',
    kept.phase === 'gioco' && kept.turn === 1);
  check('la mano tenuta e di sei carte', kept.hand.length === 6);
  check('la carta scartata torna in fondo al mazzo',
    kept.library[kept.library.length - 1].uid === under.uid);
  check('e non e piu in mano', !kept.hand.some((c) => c.uid === under.uid));

  let giu = s;
  for (let i = 0; i < MAX_MULLIGANS + 2; i++) giu = mulligan(giu);
  check('i mulligan hanno un fondo', giu.mulligans === MAX_MULLIGANS);

  const zero = keepHand(s, []);
  check('tenere sette non mette niente sotto',
    zero.hand.length === 7 && zero.library.length === s.library.length);
}

// =============================================================================
// 3) Chi parte non pesca
// =============================================================================
section('3. primo turno e pescata');
{
  const primo = keepHand(newPlaytest(deck, tagIndex, { seed: 5, onThePlay: true }), []);
  check('chi parte al primo turno non pesca', primo.hand.length === 7);

  const secondo = keepHand(newPlaytest(deck, tagIndex, { seed: 5, onThePlay: false }), []);
  check('chi gioca secondo pesca subito', secondo.hand.length === 8);

  check('dal secondo turno pescano tutti e due',
    nextTurn(primo).hand.length === 8 && nextTurn(secondo).hand.length === 9);
  check('passare turno stappa e azzera la posa di terra',
    nextTurn(primo).turn === 2 && nextTurn(primo).landPlayed === false);

  const vuoto = draw({ ...primo, library: [] }, 1);
  check('pescare da un mazzo finito non rompe niente',
    vuoto.hand.length === primo.hand.length
    && vuoto.log[vuoto.log.length - 1].text.includes('finito'));
}

// =============================================================================
// 4) Terre e mana
// =============================================================================
section('4. terre e mana');
{
  const montagna = basic('R', 'Mountain');
  const altra = basic('R', 'Mountain');
  const s = situation([montagna, altra]);

  const posata = playLand(s, montagna.uid);
  check('la terra posata arriva sul campo',
    posata.board.length === 1 && posata.hand.length === 1);
  check('e da un mana subito', availableMana(posata) === 1);
  check('la seconda terra dello stesso turno non si gioca',
    playLand(posata, altra.uid) === posata);
  check('ma al turno dopo si', playLand(nextTurn(posata), altra.uid).board.length === 2);

  const tappata = copyOf(cards.find((c) => isLandCard(c) && entersTapped(c) && c.p)!);
  const conTappata = playLand(situation([tappata]), tappata.uid);
  check('una terra che entra TAPpata non produce nel turno in cui arriva',
    availableMana(conTappata) === 0, `${tappata.name}: ${availableMana(conTappata)}`);
  check('e produce dal turno successivo', availableMana(nextTurn(conTappata)) >= 1);

  // Sol Ring: una roccia non-creatura entra stappata e paga gia' adesso. E' la
  // ragione per cui un quattro puo' uscire al turno tre invece che al quattro.
  const solRing = copyOf(card('Sol Ring'));
  const perSolRing = basic('R', 'Mountain');
  const conMana = playLand(situation([solRing, perSolRing]), perSolRing.uid);
  const lanciato = castCard(conMana, solRing.uid);
  check('Sol Ring si lancia con una terra sola', lanciato.board.length === 2);
  check('e mette subito due mana disponibili', availableMana(lanciato) === 2,
    `${availableMana(lanciato)}`);

  // La stessa roccia usata per pagare uno: l'altro mana non si butta.
  const bolt = copyOf(card('Lightning Bolt'));
  const conRing = situation([bolt], [solRing, basic('R', 'Mountain')]);
  const dopoBolt = castCard(conRing, bolt.uid);
  check('un istantaneo lanciato non resta sul campo',
    dopoBolt.resolved.length === 1 && dopoBolt.board.length === 2);
  check('e la fonte da due lascia in riserva quello che avanza',
    dopoBolt.pool.length + availableMana(dopoBolt) >= 1, `riserva ${dopoBolt.pool.length}`);

  // Una creatura che fa mana no: il mana arriva dal turno dopo.
  const elfo = copyOf(card('Llanowar Elves'));
  const conForesta = castCard(situation([elfo], [basic('G', 'Forest')]), elfo.uid);
  check('una creatura che fa mana non produce nel turno in cui scende',
    availableMana(conForesta) === 0, `${availableMana(conForesta)}`);
  check('ma dal turno dopo si', availableMana(nextTurn(conForesta)) === 2);
}

// =============================================================================
// 5) Lanciare: i colori contano
// =============================================================================
section('5. cosa si lancia e cosa no');
{
  const bolt = copyOf(card('Lightning Bolt'));
  const colGiusto = situation([bolt], [basic('R', 'Mountain')]);
  const colSbagliato = situation([bolt], [basic('U', 'Island')]);
  check('una magia rossa si lancia con una Montagna', canCast(colGiusto, bolt));
  check('e non si lancia con un Isola', !canCast(colSbagliato, bolt));
  check('provare a lanciarla lo stesso non cambia niente',
    castCard(colSbagliato, bolt.uid) === colSbagliato);

  const dopo = castCard(colGiusto, bolt.uid);
  check('lanciandola la fonte resta TAPpata', dopo.board[0].tapped);
  check('e il mana disponibile e finito', availableMana(dopo) === 0);
  check('la mano si svuota', dopo.hand.length === 0);

  const senzaNiente = situation([bolt]);
  check('senza fonti non si lancia niente', !canCast(senzaNiente, bolt));
}

// =============================================================================
// 6) Il comandante e la sua tassa
// =============================================================================
section('6. comandante e tassa');
{
  const quattro = ['R', 'R', 'R', 'R'].map((c, i) => basic(c, `Mountain ${i}`));
  const s = situation([], quattro);
  check('il comandante parte in zona di comando', !commanderOnBoard(s));
  check('la prima volta costa quel che c e scritto',
    commanderCost(s).generic === parseCost(commander.m).generic);

  const sceso = castCommander(s);
  check('con quattro Montagne Krenko scende', commanderOnBoard(sceso));
  check('e si segna il turno in cui e sceso', sceso.commanderTurn === 1);

  const rimandato = returnCommander(sceso);
  check('rimandarlo in zona di comando lo toglie dal campo', !commanderOnBoard(rimandato));
  check('e la seconda volta costa due in piu',
    commanderCost(rimandato).generic === parseCost(commander.m).generic + 2,
    `${commanderCost(rimandato).generic}`);

  const scarso = situation([], [basic('R', 'Mountain')]);
  check('con una terra sola il comandante non si lancia',
    castCommander(scarso) === scarso);

  // La tassa deve mordere davvero: con le stesse quattro Montagne, che la
  // prima volta bastavano, la seconda non basta piu'.
  const dopoTassa = { ...rimandato, board: quattro.map((c) => ({ card: c, tapped: false, sick: false })) };
  check('con la tassa le stesse quattro Montagne non bastano piu',
    castCommander(dopoTassa) === dopoTassa);
}

// =============================================================================
// 7) La curva della mano
// =============================================================================
section('7. curva e forma della mano');
{
  const mano = [
    basic('R', 'Mountain'),
    copyOf(card('Lightning Bolt')),      // 1
    copyOf(card('Sol Ring')),            // 1
    copyOf(card('Krenko, Mob Boss')),    // 4
  ];
  const s = situation(mano);
  const curva = handCurve(s);
  check('la curva della mano conta solo le magie',
    curva.reduce((a, b) => a + b, 0) === 3, curva.join(' '));
  check('e le mette nella casella del loro costo',
    curva[1] === 2 && curva[4] === 1, curva.join(' '));
  check('la curva ha le stesse otto caselle di quella del mazzo',
    curva.length === deck.curve.length);

  const forma = handShape(s);
  check('la forma della mano separa terre e magie',
    forma.lands === 1 && forma.spells === 3);

  const caro = cards.find((c) => !isLandCard(c) && c.v >= 9 && c.m !== '')!;
  check('le magie sopra il sette finiscono nell ultima casella',
    handCurve(situation([copyOf(caro)]))[7] === 1, `${caro.n} costa ${caro.v}`);
}

// =============================================================================
// 8) Robustezza: i gesti fuori tempo non fanno danni
// =============================================================================
section('8. gesti fuori tempo');
{
  const inMulligan = newPlaytest(deck, tagIndex, { seed: 3 });
  const terra = inMulligan.hand.find((c) => c.sim.land);
  check('durante il mulligan non si posano terre',
    terra ? playLand(inMulligan, terra.uid) === inMulligan : true);
  check('durante il mulligan non si passa turno', nextTurn(inMulligan) === inMulligan);
  check('durante il mulligan il comandante non scende',
    castCommander(inMulligan) === inMulligan);

  const giocando = keepHand(inMulligan, []);
  check('a partita cominciata non si rimescola col mulligan',
    mulligan(giocando) === giocando);
  check('e non si tiene una mano gia tenuta', keepHand(giocando, []) === giocando);

  check('una carta che non e in mano non si lancia',
    castCard(giocando, -1) === giocando && playLand(giocando, -1) === giocando);

  const senzaMazzo = { ...situation([]), library: [] };
  check('un mazzo finito non impedisce di passare turno',
    nextTurn(senzaMazzo).turn === 2);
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
