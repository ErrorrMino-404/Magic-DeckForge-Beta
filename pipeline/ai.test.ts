import assert from 'node:assert/strict';
import type { Card } from '../app/src/types.ts';
import { TagIndex } from '../app/src/engine/tagindex.ts';
import { hasPreparedSpell, synergy, synergyCtx } from '../app/src/engine/score.ts';
import { buildCommanderDeck, deckTotal } from '../app/src/engine/build.ts';
import {
  commandersForCard, playableUnder, type OwnedCard,
} from '../app/src/engine/commander.ts';
import {
  bracketBlock, buildPrompt, commanderBlock, parseCore, poolBlock, selectPool, combosInDeck,
} from '../app/src/ai/prompt.ts';
import { buildDeckWithAi } from '../app/src/ai/index.ts';
import {
  addCard, alternativesFor, removeCard, replaceCard, restat,
} from '../app/src/deck-edit.ts';

/**
 * L'assistente AI provato senza rete e senza chiave.
 *
 * Le due meta' che contano sono qui: cosa mandiamo al modello e cosa
 * accettiamo di ritorno. La chiamata HTTP non si prova - non c'e' niente da
 * provare in un fetch - ma una risposta inventata non deve poter mettere nel
 * mazzo una carta che il giocatore non possiede, e quello si prova eccome.
 */

const tags = new TagIndex([], {});

function card(overrides: Partial<Card> = {}): Card {
  return {
    o: 'card', n: 'Card', s: 'aaaaa', m: '{1}', v: 1, t: 'Sorcery', x: '',
    c: 0, i: 0, l: 1, r: 0, ...overrides,
  };
}

const commander = card({
  o: 'commander', n: 'Goblin Chief', m: '{2}{R}', v: 3,
  t: 'Legendary Creature - Goblin', x: 'Other Goblins you control get +1/+0.',
  c: 8, i: 8,
});

const goblin = card({ o: 'gob', n: 'Goblin Fodder', t: 'Creature — Goblin', i: 8, c: 8, e: 400 });
const bomb = card({ o: 'bomb', n: 'Expensive Bomb', m: '{7}{R}', v: 8, i: 8, c: 8, e: 200 });
const plains = card({ o: 'plains', n: 'Plains', m: '', v: 0, t: 'Basic Land - Plains', i: 1, p: 1 });
const mountain = card({ o: 'mountain', n: 'Mountain', m: '', v: 0, t: 'Basic Land - Mountain', i: 8, p: 8 });
const utilityLand = card({ o: 'cave', n: 'Goblin Cave', m: '', v: 0, t: 'Land', i: 8, p: 8 });

// Vraska crea pedine creatura artefatto; un effetto che le sostituisce con
// Draghi non condivide alcun tag con lei. Senza il ponte, il Visitatore restava
// fuori dal pool inviato all'assistente anche se era posseduto e giocabile.
{
  const vraska = card({
    o: 'vraska-stone', n: 'Vraska, Soul of Stone', i: 11, c: 11,
    t: 'Legendary Creature — Gorgon',
    x: 'Artifact creatures you control have vigilance. Whenever you cast a noncreature spell, create a 1/1 colorless Sculpture Treasure artifact creature token.',
  });
  const dragon = card({
    o: 'visitor', n: 'Draconic Visitor', i: 8, c: 8, e: 39000,
    t: 'Creature — Dragon',
    x: 'Flying. If one or more artifact tokens would be created under your control, that many 5/5 red Dragon creature tokens with flying are created instead.',
  });
  const thopter = card({
    o: 'thopters', n: 'Thopter Engine', i: 2, c: 2, e: 39000,
    t: 'Legendary Creature — Artificer',
    x: 'Whenever you scry, create a 1/1 colorless Thopter artifact creature token with flying.',
  });
  const unrelated = card({ o: 'unrelated', n: 'Generic Dragon', i: 8, c: 8, e: 39000, t: 'Creature — Dragon' });
  const artifactTags = new TagIndex([{ s: 'repeatable-artifact-tokens', d: '' }], { thopters: [0] });
  const ctx = synergyCtx(artifactTags, vraska);
  assert.ok(synergy(ctx, dragon) > 0.6);
  assert.ok(synergy(ctx, thopter) > 0.3);
  assert.equal(synergy(ctx, unrelated), 0);
  const decoys = Array.from({ length: 120 }, (_, i) => card({
    o: `decoy-${i}`, n: `Decoy ${i}`, i: 8, c: 8, e: 200 + i,
  }));
  const entries = selectPool([...decoys, dragon, thopter], vraska, artifactTags, 100);
  assert.ok(entries.some(e => e.card.o === dragon.o), 'il Visitatore deve arrivare al modello');
  assert.ok(entries.some(e => e.card.o === thopter.o), 'il generatore di Totteri deve arrivare al modello');
}

// Codie copia solo le magie preparate: chi rende una creatura "prepared"
// senza avere un lato magia non basta ad accendere la sua abilita'.
{
  const codie = card({
    o: 'ravenous-codie', n: 'Codie, Ravenous Codex', i: 31, c: 0,
    t: 'Legendary Artifact Creature — Book Construct',
    x: 'Whenever you cast a prepared spell, copy it. {W}{U}{B}{R}{G}, {T}: Each creature you control becomes prepared.',
  });
  const prepared = (i: number) => card({
    o: `prepared-${i}`, n: `Prepared ${i} // Spell ${i}`, i: 8, c: 8,
    e: 39000, t: 'Creature — Wizard // Sorcery',
    x: 'This creature enters prepared. // Draw a card.',
  });
  const tomekeeper = card({
    o: 'tomekeeper', n: 'Tomekeeper', i: 0, e: 39000,
    t: 'Artifact Creature — Construct', x: 'When this creature enters, target creature becomes prepared.',
  });
  const adventure = card({
    o: 'adventure', n: 'Wizard // Spell', i: 8, e: 39000,
    t: 'Creature — Wizard // Sorcery', x: 'Flying // Draw a card.',
  });
  const codieTags = new TagIndex([], {});
  const ctx = synergyCtx(codieTags, codie);
  assert.ok(ctx.preparedSpellPayoff);
  assert.ok(hasPreparedSpell(prepared(0)));
  assert.ok(!hasPreparedSpell(tomekeeper));
  assert.ok(!hasPreparedSpell(adventure));
  assert.ok(synergy(ctx, prepared(0)) > synergy(ctx, tomekeeper));
  assert.equal(synergy(synergyCtx(codieTags, commander), prepared(0)), 0,
    'il bonus non deve cambiare gli altri comandanti');
  const filler = Array.from({ length: 90 }, (_, i) => card({
    o: `filler-${i}`, n: `Filler ${i}`, i: 8, c: 8, e: 4000 + i,
  }));
  const preparedCards = Array.from({ length: 12 }, (_, i) => prepared(i));
  const pool = [...filler, ...preparedCards, tomekeeper, adventure];
  const entries = selectPool(pool, codie, codieTags, 30);
  assert.ok(entries.some(e => hasPreparedSpell(e.card)), 'le magie preparate devono arrivare all assistente');
  const owned = [codie, ...pool].map(c => ({ card: c, qty: 1 }));
  const deck = buildCommanderDeck(owned, codie, codieTags, { assumeBasics: true });
  assert.equal(deckTotal(deck), 100);
  assert.ok(deck.spells.filter(hasPreparedSpell).length >= 3, 'Codie deve avere magie preparate da copiare');
}

// Lo sconto di Éowyn rende gli Equipment piu' utili anche se i tag non
// condividono parole con quelli della comandante. Il bonus non vale altrove.
{
  const eowyn = card({
    o: 'eowyn-equipment', n: 'Eowyn', i: 1, c: 1,
    t: 'Legendary Creature — Human Knight',
    x: 'If that creature is equipped, it gains first strike. Equip abilities you activate cost {1} less to activate.',
  });
  const equipment = Array.from({ length: 12 }, (_, i) => card({
    o: `equipment-${i}`, n: `Equipment ${i}`, i: 0, e: 39000,
    t: 'Artifact — Equipment', x: 'Equipped creature gets +1/+1. Equip {2}.',
  }));
  const equipmentTags = new TagIndex([], {});
  assert.ok(synergy(synergyCtx(equipmentTags, eowyn), equipment[0]) > 0);
  assert.equal(synergy(synergyCtx(equipmentTags, commander), equipment[0]), 0);
  const filler = Array.from({ length: 80 }, (_, i) => card({
    o: `equip-filler-${i}`, n: `Filler ${i}`, i: 1, c: 1, e: 30000 + i,
  }));
  const pool = [...filler, ...equipment];
  assert.ok(selectPool(pool, eowyn, equipmentTags, 20)
    .some(e => e.card.o === equipment[0].o));
  const deck = buildCommanderDeck([eowyn, ...pool].map(c => ({ card: c, qty: 1 })),
    eowyn, equipmentTags, { assumeBasics: true });
  assert.ok(deck.spells.some(c => c.o === equipment[0].o));
  assert.equal(deckTotal(deck), 100);
}

function spells(prefix: string, count: number): OwnedCard[] {
  return Array.from({ length: count }, (_, i) => ({
    card: card({ o: `${prefix}-${i}`, n: `${prefix} ${i}`, m: '{1}{R}', v: 2, i: 8, c: 8, e: 5000 + i }),
    qty: 1,
  }));
}

// --- il prompt --------------------------------------------------------------

// Il pool va inviato dal migliore al peggiore e troncato: l'ordine e' l'unica
// cosa che decide quali carte il modello vede.
{
  const pool = [card({ o: 'weak', n: 'Weak', i: 8, e: 30000 }), goblin, bomb];
  const entries = selectPool(pool, commander, tags, 2);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.i), [0, 1]);
  // Davanti il Goblin, che con questo comandante vale piu' della bomba pur
  // avendo un rank peggiore: e' la sinergia a decidere, non la popolarita'.
  assert.equal(entries[0].card.o, 'gob');
  assert.ok(!entries.some((e) => e.card.o === 'weak'));
}

// Il testo inviato deve contenere indici e nomi, e il comandante per esteso.
{
  const entries = selectPool([goblin, bomb], commander, tags, 10);
  const { system, user } = buildPrompt(commander, entries, 30);
  assert.match(system, /massimo 30 carte/);
  assert.match(user, /COMANDANTE: Goblin Chief/);
  assert.match(user, /Other Goblins you control/);
  assert.match(user, /^0\. /m);
  assert.match(commanderBlock(commander), /Tribu suggerita dal testo: Goblin/);
  assert.match(poolBlock(entries), /Goblin Fodder/);
}

// Il testo oracle lungo resta completo, incluse le abilita finali.
{
  const verbose = card({ o: 'long', n: 'Long', i: 8, x: 'Frase molto lunga. '.repeat(60) });
  const block = poolBlock(selectPool([verbose], commander, tags, 1));
  assert.ok(block.includes(verbose.x.trim()), 'il testo completo deve arrivare al modello');
}

// --- la risposta ------------------------------------------------------------

// Indici inesistenti, duplicati e carte oltre il tetto vengono scartati.
{
  const entries = selectPool([goblin, bomb], commander, tags, 10);
  const core = parseCore({
    strategia: 'Goblin veloci.',
    nucleo: [
      { indice: 0, motivo: 'sinergia tribale' },
      { indice: 0, motivo: 'doppione' },
      { indice: 999, motivo: 'carta inventata' },
      { indice: 1, motivo: 'finisce la partita' },
    ],
  }, entries, 10);

  assert.equal(core.ids.length, 2);
  assert.equal(new Set(core.ids).size, 2);
  assert.equal(core.discarded, 1);
  assert.equal(core.strategy, 'Goblin veloci.');
  assert.equal(core.why.get(entries[0].card.o), 'sinergia tribale');
}

// Il tetto di carte richiesto e' un tetto, anche se il modello ne manda di piu'.
{
  const pool = spells('mass', 20).map((o) => o.card);
  const entries = selectPool(pool, commander, tags, 20);
  const core = parseCore({
    nucleo: entries.map((e) => ({ indice: e.i, motivo: 'x' })),
  }, entries, 5);
  assert.equal(core.ids.length, 5);
}

// Lo stesso indice due volte non e' una carta "fuori dalla collezione": la
// carta c'e', il modello ha solo sprecato uno slot del nucleo. I due conteggi
// restano separati perche' alimentano note diverse.
{
  const entries = selectPool([goblin, bomb], commander, tags, 10);
  const core = parseCore({
    nucleo: [
      { indice: entries[0].i, motivo: 'sinergia' },
      { indice: entries[0].i, motivo: 'la stessa carta' },
      { indice: 9999, motivo: 'indice inventato' },
    ],
  }, entries, 10);
  assert.equal(core.ids.length, 1, 'la carta ripetuta entra una volta sola');
  assert.equal(core.duplicates, 1, 'il duplicato si conta fra i duplicati');
  assert.equal(core.discarded, 1, 'e non gonfia le carte inesistenti');
}

// Una combo puo' nominare solo carte davvero entrate nel nucleo: spiegare
// un'interazione fra carte assenti dal mazzo e' peggio che non spiegarla.
{
  const entries = selectPool([goblin, bomb], commander, tags, 10);
  const core = parseCore({
    nucleo: [{ indice: 0, motivo: 'sinergia' }],
    combo: [
      { indici: [0, 1], effetto: 'mana infinito' },
      { indici: [1], effetto: 'da sola non e una combo' },
    ],
  }, entries, 10);
  assert.equal(core.combos.length, 0, 'una combo con una sola carta del nucleo non regge');
}

// Una risposta vuota o malformata non deve buttare eccezioni: degrada e basta.
{
  const entries = selectPool([goblin], commander, tags, 10);
  for (const raw of [null, {}, { nucleo: 'non una lista' }, { nucleo: [null, 3] }]) {
    const core = parseCore(raw, entries, 10);
    assert.deepEqual(core.ids, []);
    assert.equal(core.strategy, '');
  }
}

// --- carte fissate nel motore ----------------------------------------------

// Le carte scelte dall'assistente restano nel mazzo, anche quando il punteggio
// preferirebbe altro: e' tutto il senso del nucleo sinergico.
{
  // Due carte che il punteggio scarterebbe di sicuro: stesso costo del
  // riempimento -- cosi' la curva e' indifferente e decide la sola qualita' --
  // ma rank pessimo e nessun tema in comune. Se restano nel mazzo e' perche'
  // erano fissate.
  const junk = [
    card({ o: 'junk-a', n: 'Junk A', m: '{1}{R}', v: 2, i: 8, c: 8, e: 39000 }),
    card({ o: 'junk-b', n: 'Junk B', m: '{1}{R}', v: 2, i: 8, c: 8, e: 39500 }),
  ];
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 }, ...junk.map((c) => ({ card: c, qty: 1 })),
    ...spells('filler', 80), { card: mountain, qty: 40 },
  ];
  const plain = buildCommanderDeck(owned, commander, tags, { assumeBasics: true });
  for (const c of junk) {
    assert.ok(!plain.spells.some((s) => s.o === c.o), `${c.o} non doveva entrare da sola`);
  }
  const pinned = junk.map((c) => c.o);
  const deck = buildCommanderDeck(owned, commander, tags, { assumeBasics: true, pinned });
  const ids = new Set(deck.spells.map((c) => c.o));
  for (const id of pinned) assert.ok(ids.has(id), `${id} doveva restare nel mazzo`);
  assert.equal(deckTotal(deck), 100);
}

// Le carte fissate che non sono nel pool si ignorano: un id inventato, una
// carta non posseduta o fuori colore non puo' entrare da questa porta.
{
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 }, ...spells('filler', 70), { card: mountain, qty: 40 },
  ];
  const deck = buildCommanderDeck(owned, commander, tags, {
    assumeBasics: true,
    pinned: ['inesistente', plains.o, mountain.o, commander.o],
  });
  const ids = new Set(deck.spells.map((c) => c.o));
  assert.ok(!ids.has('inesistente'));
  assert.ok(!ids.has(plains.o), 'una terra base non e una magia');
  assert.ok(!ids.has(commander.o), 'il comandante non sta anche fra le magie');
  assert.equal(deckTotal(deck), 100);
}

// --- partire da una carta ---------------------------------------------------

// Chi puo' giocare la carta scelta: legalita' e identita' di colore, le stesse
// due regole del pool applicate a una carta sola.
{
  const bluecmd = card({ o: 'blue', n: 'Blue Boss', t: 'Legendary Creature — Merfolk', i: 2, c: 2 });
  assert.ok(playableUnder(goblin, commander), 'un goblin rosso sotto un comandante rosso');
  assert.ok(!playableUnder(goblin, bluecmd), 'una carta rossa non entra in un mazzo blu');
  assert.ok(!playableUnder(commander, commander), 'il comandante non e una carta del proprio pool');
  const illegal = card({ o: 'banned', n: 'Banned', i: 8, l: 0 });
  assert.ok(!playableUnder(illegal, commander), 'una carta non legale in Commander non entra');
}

// La ricerca inversa propone solo comandanti che la carta la possono giocare, e
// mette davanti chi la sfrutta davvero, non chi ha il punteggio piu' alto.
{
  const tribal = card({
    o: 'tribal-cmd', n: 'Goblin Warchief', m: '{1}{R}{R}', v: 3,
    // Il trattino lungo e' quello che usa Scryfall: creatureTypes() cerca
    // quello, e con il trattino corto la sinergia tribale non scatterebbe.
    t: 'Legendary Creature — Goblin', x: 'Other Goblins you control get +1/+1.',
    i: 8, c: 8, e: 9000,
  });
  const generic = card({
    o: 'generic-cmd', n: 'Generic Boss', m: '{2}{R}', v: 3,
    t: 'Legendary Creature — Human', x: 'Draw a card.', i: 8, c: 8, e: 50,
  });
  const blue = card({ o: 'blue-cmd', n: 'Blue Boss', t: 'Legendary Creature — Merfolk', i: 2, c: 2, e: 60 });
  const owned: OwnedCard[] = [
    { card: tribal, qty: 1 }, { card: generic, qty: 1 }, { card: blue, qty: 1 },
    { card: goblin, qty: 1 }, ...spells('filler', 80), { card: mountain, qty: 40 },
  ];

  const starts = commandersForCard(owned, goblin, tags, { assumeBasics: true });
  const ids = starts.map((s) => s.option.commander.o);
  assert.ok(!ids.includes('blue-cmd'), 'un comandante blu non puo giocare una carta rossa');
  assert.equal(ids[0], 'tribal-cmd', 'davanti chi la sfrutta, non chi ha il rank migliore');
  assert.ok(starts[0].fit > starts[ids.indexOf('generic-cmd')].fit);
}

// La carta scelta finisce nel mazzo anche senza AI: chi la sceglie vuole quella
// carta, non un consiglio su di essa.
{
  const weak = card({ o: 'weak-seed', n: 'Weak Seed', m: '{1}{R}', v: 2, i: 8, c: 8, e: 39900 });
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 }, { card: weak, qty: 1 },
    ...spells('filler', 80), { card: mountain, qty: 40 },
  ];
  const plain = buildCommanderDeck(owned, commander, tags, { assumeBasics: true });
  assert.ok(!plain.spells.some((c) => c.o === weak.o), 'da sola non entrerebbe');

  const around = buildCommanderDeck(owned, commander, tags, { assumeBasics: true, pinned: [weak.o] });
  assert.ok(around.spells.some((c) => c.o === weak.o), 'scelta come partenza deve entrare');
  assert.equal(deckTotal(around), 100);
}

// Anche una terra scelta come partenza deve restare: le terre si tagliano per
// qualita' e una terra mediocre sparirebbe in silenzio.
{
  const poorLand = card({ o: 'poor-land', n: 'Poor Land', m: '', v: 0, t: 'Land', i: 8, p: 8, e: 39000 });
  const goodLands = Array.from({ length: 40 }, (_, i) => ({
    card: card({ o: `land-${i}`, n: `Land ${i}`, m: '', v: 0, t: 'Land', i: 8, p: 8, e: 100 + i }),
    qty: 1,
  }));
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 }, { card: poorLand, qty: 1 }, ...goodLands,
    ...spells('filler', 80), { card: mountain, qty: 40 },
  ];
  const plain = buildCommanderDeck(owned, commander, tags, { assumeBasics: true });
  assert.ok(!plain.lands.some((c) => c.o === poorLand.o), 'da sola resterebbe fuori');

  const around = buildCommanderDeck(owned, commander, tags, { assumeBasics: true, pinned: [poorLand.o] });
  assert.ok(around.lands.some((c) => c.o === poorLand.o), 'la terra scelta deve restare');
  assert.equal(deckTotal(around), 100);
}

// Il prompt deve dire al modello qual e' la carta di partenza, e mandarla anche
// se il punteggio non la avrebbe mai selezionata.
{
  const weak = card({ o: 'weak-seed', n: 'Weak Seed', m: '{1}{R}', v: 2, i: 8, c: 8, e: 39900 });
  const pool = [weak, ...spells('filler', 40).map((o) => o.card)];
  const without = selectPool(pool, commander, tags, 10);
  assert.ok(!without.some((e) => e.card.o === weak.o), 'senza seed non entrerebbe nel prompt');

  const entries = selectPool(pool, commander, tags, 10, weak);
  const entry = entries.find((e) => e.card.o === weak.o);
  assert.ok(entry, 'la carta di partenza deve essere nel pool inviato');
  const { user } = buildPrompt(commander, entries, 20, weak);
  assert.match(user, /CARTA DI PARTENZA: indice \d+, Weak Seed/);
  assert.match(user, /costruire attorno a questa carta/);
  // Senza seed il blocco non deve comparire: un prompt che parla di una carta
  // di partenza inesistente e' peggio di uno che tace.
  assert.ok(!buildPrompt(commander, entries, 20).user.includes('CARTA DI PARTENZA'));
}

// --- modifica a mano --------------------------------------------------------

const baseDeck = (() => {
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 }, { card: goblin, qty: 1 }, { card: utilityLand, qty: 1 },
    ...spells('filler', 80), { card: mountain, qty: 40 },
  ];
  return {
    deck: buildCommanderDeck(owned, commander, tags, { assumeBasics: true }),
    pool: [goblin, bomb, utilityLand, ...spells('filler', 80).map((o) => o.card)],
  };
})();

// Togliere una carta lascia lo slot vuoto e lo dichiara: riempirlo e' una
// scelta dell'utente, non una sorpresa del motore.
{
  const { deck } = baseDeck;
  const victim = deck.spells[0];
  const next = removeCard(deck, victim, tags);
  assert.equal(deckTotal(next), 99);
  assert.ok(!next.spells.some((c) => c.o === victim.o));
  assert.ok(next.notes.includes('mazzo incompleto: 99/100, manca 1 carta'));
  // La curva segue le carte, non resta quella di prima.
  assert.equal(next.curve.reduce((a, n) => a + n, 0), next.spells.length);
}

// La sostituzione tiene il posto in lista e non puo' creare doppioni.
{
  const { deck } = baseDeck;
  const out = deck.spells[3];
  const next = replaceCard(deck, out, bomb, tags);
  assert.equal(next.spells[3].o, bomb.o);
  assert.equal(deckTotal(next), 100);
  const dup = replaceCard(next, next.spells[0], bomb, tags);
  assert.equal(dup, next, 'una carta gia nel mazzo non puo rientrare');
}

// Aggiungere mette la carta nella sezione giusta: le terre fra le terre.
{
  const { deck } = baseDeck;
  const shrunk = removeCard(deck, deck.spells[0], tags);
  const land = card({ o: 'altra-terra', n: 'Altra Terra', m: '', v: 0, t: 'Land', i: 8, p: 8 });
  const next = addCard(shrunk, land, tags);
  assert.equal(deckTotal(next), 100);
  assert.ok(next.lands.some((c) => c.o === land.o));
  assert.ok(!next.spells.some((c) => c.o === land.o));
}

// Le alternative sono solo carte fuori dal mazzo, della stessa sezione, mai
// terre base: non si propone di sostituire una magia con una Montagna.
{
  const { deck, pool } = baseDeck;
  const alts = alternativesFor(deck.spells[0], deck, [...pool, mountain], tags, 20);
  const inDeck = new Set(deck.spells.map((c) => c.o));
  for (const a of alts) {
    assert.ok(!inDeck.has(a.card.o));
    assert.ok(!/Basic/.test(a.card.t));
    assert.ok(!/Land/.test(a.card.t.split(' // ')[0]));
  }
}

// Le note passate a mano sopravvivono al ricalcolo: sono quelle che le carte
// non sanno raccontare (indice incompleto, avvisi dell'assistente).
{
  const { deck } = baseDeck;
  const next = restat({ ...deck, keep: ['nota da conservare'] }, tags);
  assert.ok(next.notes.includes('nota da conservare'));
}



// Commander combos survive, malformed or partially missing combos do not.
{
  const entries = selectPool([goblin, bomb, utilityLand, mountain], commander, tags, 10);
  assert.equal(entries.length, 2);
  const core = parseCore({
    nucleo: [{ indice: 0 }, { indice: 1 }, { indice: null }, { indice: '0' }],
    combo: [
      { indici: [-1, 0], effetto: 'Commander interaction' },
      { indici: [0, 1, 999], effetto: 'Missing third component' },
      { indici: [0, null], effetto: 'Invalid index' },
    ],
  }, entries, 10, commander);
  assert.equal(core.discarded, 2);
  assert.equal(core.combos.length, 1);
  assert.deepEqual(core.combos[0].ids, [commander.o, entries[0].card.o]);
  assert.equal(combosInDeck(core, [commander, entries[0].card]).length, 1);
  assert.equal(combosInDeck(core, [commander, entries[1].card]).length, 0);
}
// A low-popularity tribal card gets a reserved synergy slot.
{
  const thematic = card({ o: 'theme', t: 'Creature — Goblin', e: 40000 });
  const popular = Array.from({ length: 5 }, (_, i) => card({ o: `popular-${i}`, e: i + 1 }));
  const entries = selectPool([...popular, thematic], commander, tags, 2);
  assert.ok(entries.some((e) => e.card.o === thematic.o));
}

// --- bracket ----------------------------------------------------------------

/**
 * Il bracket deve arrivare al modello due volte: come vincolo scritto nel
 * prompt e come pool gia' ripulito. La seconda e' quella che conta davvero --
 * un modello puo' ignorare un'istruzione, non puo' scegliere una carta che non
 * gli e' stata mandata -- ma senza la prima chiederebbe combo da bracket 5 a un
 * tavolo da bracket 2, e il nucleo tornerebbe inutilizzabile.
 */

// Il blocco del bracket compare nel prompt, con nome, limiti e politica combo.
{
  const entries = selectPool([goblin, bomb], commander, tags, 10);
  const { user } = buildPrompt(commander, entries, 30, undefined, 2);
  assert.match(user, /BRACKET RICHIESTO: 2 - Base/);
  assert.match(user, /Non proporre combo infinite da due carte/);
  assert.match(user, /gia state tolte dalla lista/);
}

// Senza bracket il prompt resta quello di prima: nessuna riga inventata.
{
  const entries = selectPool([goblin, bomb], commander, tags, 10);
  const { user } = buildPrompt(commander, entries, 30);
  assert.ok(!/BRACKET/.test(user), 'senza bracket non si annuncia nessun bracket');
}

// La politica sulle combo cambia col bracket: e' l'unica parte del vincolo che
// un filtro sul pool non sa applicare, e deve dire cose diverse ai due estremi.
{
  assert.match(bracketBlock(1), /Non proporre combo infinite/);
  assert.match(bracketBlock(3), /solo come chiusura tardiva/);
  assert.match(bracketBlock(5), /quello e il piano del mazzo/);
  assert.match(bracketBlock(5), /Punta a vincere il prima possibile/);
  assert.match(bracketBlock(2), /partita lunga/);
}

// Le carte fuori bracket non entrano nel mazzo nemmeno dalla porta di servizio:
// `pinned` e' come il nucleo del modello arriva al motore, e un id fissato che
// il bracket vieta va ignorato come un id inventato.
{
  const gc = card({ o: 'gc', n: 'Carta Proibita', m: '{1}{R}', v: 2, i: 8, c: 8, e: 1, g: 1 });
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 }, { card: gc, qty: 1 },
    ...spells('filler', 80), { card: mountain, qty: 40 },
  ];
  const free = buildCommanderDeck(owned, commander, tags, { assumeBasics: true, pinned: [gc.o] });
  assert.ok(free.spells.some((c) => c.o === gc.o), 'senza bracket la carta entra eccome');

  const limited = buildCommanderDeck(owned, commander, tags, {
    assumeBasics: true, pinned: [gc.o], bracket: 2,
  });
  assert.ok(!limited.spells.some((c) => c.o === gc.o), 'il bracket 2 non ammette Game Changer');
  assert.equal(limited.bracket.violations.length, 0);
  assert.equal(deckTotal(limited), 100);
}

// Il giro completo, con la rete finta: quello che parte davvero verso il
// modello e quello che torna indietro come mazzo.
{
  const gc = card({ o: 'gc', n: 'Carta Proibita', m: '{1}{R}', v: 2, i: 8, c: 8, e: 1, g: 1 });
  const mld = card({
    o: 'mld', n: 'Fine delle Terre', m: '{3}{R}', v: 4, i: 8, c: 8, e: 2,
    x: 'Destroy all lands.',
  });
  // Due turni extra: il bracket 2 ne ammette uno, e la quota va al migliore.
  const extra = card({
    o: 'extra', n: 'Ancora un Turno', m: '{3}{R}{R}', v: 5, i: 8, c: 8, e: 3,
    x: 'Take an extra turn after this one.',
  });
  const extraBis = card({
    o: 'extra-bis', n: 'Turno di Troppo', m: '{4}{R}{R}', v: 6, i: 8, c: 8, e: 900,
    x: 'Take an extra turn after this one.',
  });
  const owned: OwnedCard[] = [
    { card: commander, qty: 1 },
    { card: gc, qty: 1 }, { card: mld, qty: 1 },
    { card: extra, qty: 1 }, { card: extraBis, qty: 1 },
    ...spells('filler', 80), { card: mountain, qty: 40 },
  ];
  const settings = { key: 'chiave-finta', model: 'modello-finto', poolSize: 60, coreSize: 10 };

  const sent: { url: string; body: any }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, init: any) => {
    sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
    const answer = {
      strategia: 'Goblin, ma educati.',
      nucleo: [{ indice: 0, motivo: 'prima scelta' }, { indice: 1, motivo: 'seconda scelta' }],
    };
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const { deck, plan } = await buildDeckWithAi(owned, commander, tags, settings, {
      assumeBasics: true, bracket: 2, themeId: 'tokens',
    });

    assert.equal(sent.length, 1, 'una sola chiamata al modello');
    const prompt: string = sent[0].body.contents[0].parts[0].text;
      assert.match(prompt, /Tema scelto: Pedine/);
      assert.equal(deck.themeId, 'tokens');
    assert.match(prompt, /BRACKET RICHIESTO: 2 - Base/);
    // Il pool inviato e' gia' quello del bracket: le carte proibite non
    // compaiono nemmeno nell'elenco, quindi il modello non puo' sceglierle.
    assert.ok(!prompt.includes('Carta Proibita'), 'il Game Changer non doveva partire');
    assert.ok(!prompt.includes('Fine delle Terre'), 'la distruzione di massa non doveva partire');
    assert.ok(prompt.includes('Ancora un Turno'), 'un turno extra il bracket 2 lo ammette');
    assert.ok(!prompt.includes('Turno di Troppo'), 'il secondo turno extra sfora la quota');
    assert.ok(prompt.includes('filler 0'), 'il resto del pool deve partire come sempre');

    const inDeck = [deck.commander, ...deck.spells, ...deck.lands];
    assert.ok(!inDeck.some((c) => c.g === 1), 'nessun Game Changer nel mazzo');
    assert.ok(!inDeck.some((c) => c.o === mld.o), 'niente distruzione di massa delle terre');
    assert.ok(!inDeck.some((c) => c.o === extraBis.o), 'un solo turno extra al massimo');
    assert.equal(deck.bracket.target, 2);
    assert.equal(deck.bracket.violations.length, 0);
    assert.equal(deckTotal(deck), 100);
    assert.equal(plan.kept, 2, 'il nucleo scelto dal modello resta nel mazzo');
    assert.ok(deck.notes.some((n) => /bracket 2/.test(n)), 'il mazzo dichiara il bracket');

    // Senza bracket la stessa collezione produce il mazzo di prima: e' il
    // filtro a togliere quelle carte, non il punteggio.
    sent.length = 0;
    const libero = await buildDeckWithAi(owned, commander, tags, settings, { assumeBasics: true });
    const promptLibero: string = sent[0].body.contents[0].parts[0].text;
    assert.ok(promptLibero.includes('Carta Proibita'));
    assert.ok(!/BRACKET RICHIESTO/.test(promptLibero));
    assert.ok(libero.deck.spells.some((c) => c.o === gc.o));
    assert.equal(libero.deck.bracket.target, undefined);
  } finally {
    globalThis.fetch = realFetch;
  }
}

console.log('ai.test.ts: ok');
