// Suite di test per i bracket di Commander.
// Uso: node --experimental-strip-types pipeline/bracket.test.ts   (dalla radice del progetto)
//
// Le domande a cui risponde: un mazzo costruito per un bracket rispetta i suoi
// limiti? La classificazione di una lista gia' fatta dice il vero? E il filtro
// del pool tiene le carte migliori, non le prime che capitano?

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { Card } from '../app/src/types.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import { isCommander, type OwnedCard } from '../app/src/engine/commander.ts';
import { buildCommanderDeck } from '../app/src/engine/build.ts';
import { addCard, removeCard } from '../app/src/deck-edit.ts';
import { rehydrate, toSaved } from '../app/src/decks-store.ts';
import {
  BRACKETS, BRACKET_RULES, classifyBracket, countRestricted, filterForBracket,
  isExtraTurn, isGameChanger, isMassLandDenial, isTutor,
  type Bracket, type BracketCategory,
} from '../app/src/engine/bracket.ts';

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

const COMMANDER_BIT = 1;
const legal = cards.filter((c) => (c.l & COMMANDER_BIT) !== 0);

// =============================================================================
// 1) I riconoscitori di categoria
// =============================================================================
section('1. riconoscimento delle categorie');
{
  const gc = cards.filter(isGameChanger);
  check('la lista Game Changer non e vuota', gc.length > 20, `trovate ${gc.length}`);
  check('Thassa\'s Oracle e un Game Changer',
    gc.some((c) => c.n === "Thassa's Oracle"));

  const mld = cards.filter((c) => isMassLandDenial(tagIndex, c));
  check('Armageddon rade le terre', mld.some((c) => c.n === 'Armageddon'),
    `mld riconosciute: ${mld.length}`);
  check('Sol Ring non rade le terre',
    !mld.some((c) => c.n === 'Sol Ring'));
  // Una rimozione mirata di terre non e' distruzione di massa: nei bracket
  // bassi resta ammessa, e confonderle svuoterebbe il pool senza motivo.
  check('Stone Rain non e distruzione di massa',
    !mld.some((c) => c.n === 'Stone Rain'));

  const extra = cards.filter((c) => isExtraTurn(tagIndex, c));
  check('Time Warp da un turno extra', extra.some((c) => c.n === 'Time Warp'),
    `turni extra riconosciuti: ${extra.length}`);
  // Il testo nomina il turno extra proprio per negarlo.
  const denier = cards.find((c) => /prevent.*extra turn|can't take extra turns/i.test(c.x));
  check('una carta che vieta i turni extra non conta come turno extra',
    denier === undefined || !isExtraTurn(tagIndex, denier),
    denier?.n);

  check('Demonic Tutor cerca nel mazzo',
    cards.some((c) => c.n === 'Demonic Tutor' && isTutor(tagIndex, c)));
}

// =============================================================================
// 2) classifyBracket() su liste costruite a mano
// =============================================================================
section('2. classificazione di una lista');
{
  const plain = cards.filter((c) =>
    (c.l & COMMANDER_BIT) !== 0
    && !isGameChanger(c) && !isMassLandDenial(tagIndex, c)
    && !isExtraTurn(tagIndex, c) && !isTutor(tagIndex, c)).slice(0, 99);

  const clean = classifyBracket(plain, tagIndex);
  check('una lista senza carte vincolate sta nel bracket 1', clean.bracket === 1,
    `bracket=${clean.bracket}`);
  check('e non ha ragioni da dare', clean.reasons.length === 0, clean.reasons.join('; '));

  const oneGc = cards.find(isGameChanger)!;
  const withGc = classifyBracket([...plain.slice(0, 98), oneGc], tagIndex);
  check('un Game Changer porta al bracket 3', withGc.bracket === 3, `bracket=${withGc.bracket}`);
  check('e lo spiega', withGc.reasons.some((r) => /Game Changer/.test(r)), withGc.reasons.join('; '));

  const fourGc = cards.filter(isGameChanger).slice(0, 4);
  const heavy = classifyBracket([...plain.slice(0, 95), ...fourGc], tagIndex);
  check('quattro Game Changer superano il bracket 3', heavy.bracket === 4, `bracket=${heavy.bracket}`);

  const mld = cards.find((c) => isMassLandDenial(tagIndex, c) && !isGameChanger(c))!;
  const denial = classifyBracket([...plain.slice(0, 98), mld], tagIndex);
  check('la distruzione di massa delle terre esce dai bracket 1-3', denial.bracket === 4,
    `${mld.n} -> bracket=${denial.bracket}`);

  const target = classifyBracket([...plain.slice(0, 98), oneGc], tagIndex, 2);
  check('chiedere il bracket 2 con un Game Changer produce una violazione',
    target.violations.length === 1, target.violations.join('; '));
  check('la violazione nomina la categoria giusta',
    /Game Changer/.test(target.violations[0] ?? ''), target.violations[0]);
}

// =============================================================================
// 3) filterForBracket() - quote e priorita'
// =============================================================================
section('3. filtro del pool');
{
  const gcs = cards.filter(isGameChanger).slice(0, 10);
  const rank = new Map(gcs.map((c, i) => [c.o, gcs.length - i]));
  const pool = gcs.slice().reverse();   // ordine di pool opposto a quello di merito

  const kept3 = filterForBracket(pool, tagIndex, 3, (c) => rank.get(c.o) ?? 0);
  check('il bracket 3 tiene esattamente 3 Game Changer', kept3.kept.length === 3,
    `tenute ${kept3.kept.length}`);
  check('tiene i tre migliori, non i primi del pool',
    kept3.kept.every((c) => (rank.get(c.o) ?? 0) >= 8),
    kept3.kept.map((c) => `${c.n}=${rank.get(c.o)}`).join(', '));
  check('le scartate sono contate con la loro categoria',
    kept3.dropped.length === 7 && kept3.dropped.every((d) => d.category === 'gameChangers'));

  const kept1 = filterForBracket(pool, tagIndex, 1, (c) => rank.get(c.o) ?? 0);
  check('il bracket 1 non ne tiene nessuno', kept1.kept.length === 0);

  // Il comandante consuma quota come qualsiasi altra carta.
  const reserved = filterForBracket(pool, tagIndex, 3, (c) => rank.get(c.o) ?? 0, [gcs[0]]);
  check('un comandante Game Changer riduce la quota a 2', reserved.kept.length === 2,
    `tenute ${reserved.kept.length}`);

  const kept4 = filterForBracket(pool, tagIndex, 4, (c) => rank.get(c.o) ?? 0);
  check('il bracket 4 non tocca i Game Changer', kept4.kept.length === pool.length);
}

// =============================================================================
// 4) Mazzi costruiti davvero: i limiti valgono sulla lista finita
// =============================================================================
section('4. costruzione per bracket');
{
  const rng = mulberry32(7);
  // Una collezione grande e "sporca": deve contenere abbastanza carte vincolate
  // perche' il filtro abbia qualcosa da togliere, altrimenti il test passerebbe
  // per assenza di occasioni.
  const collection = [
    ...cards.filter(isGameChanger),
    ...cards.filter((c) => isMassLandDenial(tagIndex, c) && (c.l & COMMANDER_BIT)).slice(0, 40),
    ...cards.filter((c) => isExtraTurn(tagIndex, c) && (c.l & COMMANDER_BIT)).slice(0, 30),
    ...sample(legal, 2500, rng),
  ];
  const byId = new Map(collection.map((c) => [c.o, c]));
  const owned = toOwned([...byId.values()]);

  const commander = [...byId.values()]
    .filter(isCommander)
    .filter((c) => !isGameChanger(c))
    .sort((a, b) => (a.e ?? 1e9) - (b.e ?? 1e9))[0];
  console.log(`comandante di prova: ${commander?.n}, collezione ${owned.length} carte`);

  for (const bracket of BRACKETS) {
    const deck = buildCommanderDeck(owned, commander, tagIndex, { bracket, assumeBasics: true });
    const counts = countRestricted([deck.commander, ...deck.spells, ...deck.lands], tagIndex);
    const rule = BRACKET_RULES[bracket];

    for (const cat of ['gameChangers', 'massLandDenial', 'extraTurns', 'tutors'] as BracketCategory[]) {
      check(`bracket ${bracket}: ${cat} entro il limite`,
        counts[cat].length <= rule[cat],
        `${counts[cat].length} > ${rule[cat]}: ${counts[cat].map((c) => c.n).join(', ')}`);
    }

    const total = 1 + deck.spells.length + deck.lands.length
      + deck.basics.reduce((a, b) => a + b.count, 0);
    check(`bracket ${bracket}: il mazzo resta di 100 carte`, total === 100, `totale=${total}`);
    check(`bracket ${bracket}: il referto dichiara il bracket richiesto`,
      deck.bracket.target === bracket && deck.bracket.bracket <= Math.min(4, bracket),
      `dichiarato ${deck.bracket.bracket}, chiesto ${deck.bracket.target}`);
    check(`bracket ${bracket}: nessuna violazione del bracket chiesto`,
      deck.bracket.violations.length === 0, deck.bracket.violations.join('; '));
  }

  // Senza bracket si costruisce come prima, e il referto resta informativo.
  const free = buildCommanderDeck(owned, commander, tagIndex, { assumeBasics: true });
  check('senza bracket non c e un bracket richiesto', free.bracket.target === undefined);
  check('senza bracket il referto classifica lo stesso',
    ([1, 2, 3, 4] as Bracket[]).includes(free.bracket.bracket),
    `bracket=${free.bracket.bracket}`);
}

// =============================================================================
// 5) Un comandante che e' lui stesso un Game Changer
// =============================================================================
section('5. comandante fuori bracket');
{
  const gcCommander = cards.find((c) => isGameChanger(c) && isCommander(c));
  if (!gcCommander) {
    console.log('  (nessun comandante nella lista Game Changer: sezione saltata)');
  } else {
    const rng = mulberry32(11);
    const owned = toOwned([gcCommander, ...sample(legal, 2000, rng)]);
    const deck = buildCommanderDeck(owned, gcCommander, tagIndex, { bracket: 2, assumeBasics: true });
    const counts = countRestricted([deck.commander, ...deck.spells, ...deck.lands], tagIndex);

    check('il comandante resta l unico Game Changer', counts.gameChangers.length === 1,
      counts.gameChangers.map((c) => c.n).join(', '));
    // Il bracket 2 e' irraggiungibile e va detto, non nascosto.
    check('la violazione viene dichiarata', deck.bracket.violations.length > 0,
      `bracket=${deck.bracket.bracket}`);
    check('e finisce fra le note del mazzo',
      deck.notes.some((n) => /bracket 2/.test(n)), deck.notes.join(' | '));
  }
}

// =============================================================================
// 6) Modifiche a mano: il bracket si ricalcola sulle carte
// =============================================================================
section('6. modifiche a mano');
{
  const rng = mulberry32(3);
  const gcs = cards.filter(isGameChanger);
  const owned = toOwned([...gcs, ...sample(legal, 2000, rng)]);
  const commander = [...new Map(owned.map((o) => [o.card.o, o.card])).values()]
    .filter(isCommander)
    .filter((c) => !isGameChanger(c))
    .sort((a, b) => (a.e ?? 1e9) - (b.e ?? 1e9))[0];

  const deck = buildCommanderDeck(owned, commander, tagIndex, { bracket: 2, assumeBasics: true });
  check('il mazzo di partenza sta nel bracket chiesto', deck.bracket.violations.length === 0,
    deck.bracket.violations.join('; '));

  // Una carta rimessa a mano puo' sfondare il bracket: la schermata deve dirlo
  // subito, altrimenti mostrerebbe l'etichetta di un mazzo che non esiste piu'.
  const intruder = gcs.find((c) =>
    (c.i & ~commander.i) === 0 && !/Land/.test(c.t.split(' // ')[0]))!;
  const worse = addCard(deck, intruder, tagIndex);
  check('aggiungere un Game Changer alza il bracket calcolato', worse.bracket.bracket === 3,
    `${intruder.n} -> bracket=${worse.bracket.bracket}`);
  check('il bracket chiesto resta quello di partenza', worse.bracket.target === 2,
    `target=${worse.bracket.target}`);
  check('e la violazione viene dichiarata', worse.bracket.violations.length === 1,
    worse.bracket.violations.join('; '));
  check('la violazione finisce fra le note', worse.notes.some((n) => /Game Changer/.test(n)),
    worse.notes.join(' | '));

  const back = removeCard(worse, intruder, tagIndex);
  check('toglierlo riporta il mazzo dentro il bracket', back.bracket.violations.length === 0,
    back.bracket.violations.join('; '));
  check('e il bracket calcolato riscende', back.bracket.bracket <= 2,
    `bracket=${back.bracket.bracket}`);
}

// =============================================================================
// 7) Salvataggio: si conserva la richiesta, non il referto
// =============================================================================
section('7. mazzo salvato');
{
  const rng = mulberry32(5);
  const owned = toOwned(sample(legal, 1500, rng));
  const commander = [...new Map(owned.map((o) => [o.card.o, o.card])).values()]
    .filter(isCommander)
    .sort((a, b) => (a.e ?? 1e9) - (b.e ?? 1e9))[0];
  const deck = buildCommanderDeck(owned, commander, tagIndex, { bracket: 3, assumeBasics: true });

  const saved = toSaved(deck, 'prova', 1000, 'deck-bracket');
  check('il bracket richiesto viene salvato', saved.bracket === 3, `salvato ${saved.bracket}`);

  const byId = new Map(cards.map((c) => [c.o, c]));
  const reopened = rehydrate(saved, byId);
  const report = classifyBracket(
    [reopened.commander!, ...reopened.spells, ...reopened.lands], tagIndex, saved.bracket,
  );
  check('riaprendolo il referto combacia con quello di costruzione',
    report.bracket === deck.bracket.bracket,
    `${report.bracket} != ${deck.bracket.bracket}`);
  check('e non ha violazioni', report.violations.length === 0, report.violations.join('; '));

  // Un mazzo salvato prima dei bracket non ne ha uno: inventarglielo sarebbe
  // una dichiarazione che nessuno ha mai fatto.
  const old = buildCommanderDeck(owned, commander, tagIndex, { assumeBasics: true });
  check('senza bracket il mazzo salvato non ne dichiara uno',
    toSaved(old, 'vecchio', 1000, 'deck-vecchio').bracket === undefined);
}

console.log('\n' + '='.repeat(70));
console.log('RIEPILOGO');
console.log('='.repeat(70));
console.log(`totale: ${pass + fail}   passati: ${pass}   falliti: ${fail}`);
if (failures.length) {
  console.log('\nTest falliti:');
  for (const f of failures) console.log(`  - ${f}`);
}
process.exit(fail > 0 ? 1 : 0);
